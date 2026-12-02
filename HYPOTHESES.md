# HYPOTHESES — channel Open / upload challenge

Legend: `If true → X; if false → Y`. Status: untested / testing / confirmed / eliminated.

| ID | Theory | Why plausible | Test | Expected evidence | Status |
|---|---|---|---|---|---|
| H01 | Channel-side Open is wired to `flowOpenBrowser`/Gemini instead of Gmail network session | `flowAccountManager.openLiveBrowser()` opens `https://share.gemini.google/FqON9usC3nTx`; that URL can normalize/redirect to Google. UI row action uses `AntigravityUI.openAccountBrowser()` | Read row action and IPC trace; click it in harness | If true: `flow-open-browser` called and URL is Gemini/google.com. If false: `ytc-network-open-gmail` called and URL is gmail.com | confirmed — harness: `see-live-browser-uses-flow-profile-path` PASS |
| H02 | There is no channel-level Open button at all; user is clicking the Google Flow account See Live Browser button | Only找到 `See Live Browser` title is on Flow account row; YouTube Channels has no `open-channel` action | Enumerate rendered buttons in YouTube Channels and Connect Accounts | If true: no channel Open action exists in `youtube-channels.js`. If false: hidden/renamed channel action exists | confirmed — harness: `CHANNEL_OPEN_BUTTONS []` |
| H03 | Channel Open uses external Chrome profile rather than `persist:ytc-network-connect` partition | Flow profiles are permanent Chrome dirs; network sessions live in Electron partition | Inspect launcher and session partition | If true: profileDir path used. If false: Electron partition used | untested |
| H04 | Upload resolves owner email from stale `S.accountId` or wrong account row | Multi-account selector state can be stale after re-render | Trace `networkUploadVideo` arguments from UI to engine | If true: engine receives wrong email/channelId. If false: correct `moneymatrix2004@gmail.com` and channel ID | untested |
| H05 | Saved network session cookie set is still a subset of the live browser partition | Scout E: encrypted row has 21 cookies; partition has 61 across 9 hosts. Earlier BUG-765 fixed 6→24 but not full partition parity | Inspect `ytc-sessions.enc` row and partition cookies | If true: raw Innertube/Studio lacks browser-only cookies needed for attestation. If false: parity | partially confirmed — 21 vs 61 |
| H06 | `createvideo` challenge is caused by missing browser-minted Studio upload context, not by wrong account | Previous four refresh+upload loops all had `rapt` but still challenge; GAP-486 | Compare working reference captured create body/context with current live context | If true: reference has browser-only fields absent in app. If false: fields match | confirmed — HTTP bootstrap has only `useSsl`, no eats/sessionInfo |
| H07 | Reauth proof is captured but stale/expired before upload | Reauth proof minted during refresh; upload runs after file stream | Log proof capturedAt and upload time | If true: proof age/expires field. If false: proof fresh | untested |
| H08 | Studio upload page renders “Oops” for this brand channel, so no valid Studio context can be minted | Previous diagnostic found direct upload URL showed Oops | Load `/channel/<id>/videos` in same partition and capture ytcfg/runtime | If true: Oops page/no logged-in Studio. If false: valid Channel content page | eliminated — `/videos` redirects to valid logged-in Channel content; runtime still lacks eats/sessionInfo |
| H09 | `frontendUploadId` / `resourceId` shape still mismatches reference | Reference requires `innertube_studio:<UPPERCASE_UUID>:0` | Compare live body to `captured_video_create_body.json` | If true: mismatch. If false: match | likely already fixed |
| H10 | `initialMetadata` privacy/draft shape is wrong for PRIVATE uploads | Wrong shape can trigger challenge-like rejection | Compare to reference and live body | If true: shape differs. If false: same | untested |
| H11 | Installed `app.asar` is stale, so UI fix never reaches running app | GAP-471 already recorded stale installed build | Check `app.asar` timestamp and code root | If true: installed app lacks fix. If false: workspace/dev app used | known external |
| H12 | External Google anti-abuse/rate-limit blocks raw network createvideo | Repeated attempts may trip Google risk controls | Space attempts, use fresh proof, compare error to rate-limit signatures | If true: `RATE_LIMIT_EXCEEDED`/quota-like response. If false: challenge only | untested |
| H13 | Unicode filename leaks into upload headers or metadata and breaks auth/session parsing | Earlier BUG-754/755 fixed `x-goog-upload-file-name` to `video.mp4` | Grep header construction and live body | If true: emoji in header. If false: only JSON body | likely already fixed |
| H14 | Description metadata update is attempted before createvideo succeeds and invalidates context | UI sets `S.networkUploadDescription`; engine may call metadata_update too early | Trace call order | If true: metadata_update before videoId. If false: after createvideo only | untested |
| H15 | Account `connected` flag is derived from legacy OAuth session, not network session | UI says Connected/Network session ready but upload path may choose OAuth destination | Inspect `ytcAccounts()` derivation | If true: connected flag from wrong session. If false: network sessions only | untested |

| H16 | `createvideo` response is not proof the media finished; Studio can leave an "Upload interrupted"/"Uploading 0%" draft | Screenshot evidence after early success showed an interrupted draft | Wait for channel row to have no Uploading/Pending/Cancel/Resume state and show a saved draft/private state | If true: early record is false success. If false: row becomes clean immediately | confirmed — screenshots `10-final-45s.png`, `11-final-90s.png` |
| H17 | Clicking "Resume upload" by script is inert for an interrupted draft | Screenshots before/after were identical; no network createvideo seen | Screenshot before/after Resume click | If true: no visual change. If false: upload resumes | confirmed — `01-page-loaded.png`, `02-after-resume-click.png`, `03-after-resume-wait.png` |
| H18 | Cancel upload opens a confirmation modal; the confirm button must be selected inside `ytcp-confirmation-dialog` | First cancel attempt opened modal but did not clear draft | Enumerate candidates and click the one inside the confirmation dialog | If true: draft disappears and Upload videos appears. If false: modal stays | confirmed — `04-after-cancel-click.png`, `05-after-cancel-confirm.png`, `06-after-cancel-settled.png` |
| H19 | A real Studio upload in the saved network partition avoids the raw HTTP `CHALLENGE_PROMPT_TYPE_AUTHENTICATE` because the browser mints its own context/attestation | Raw HTTP always challenged; UI upload returned a real video ID | CDP capture real createvideo request/response in the signed-in partition | If true: real videoId, no challenge. If false: same challenge | confirmed — live video ID `nEDLhrHnfVs`, no challenge |

| H20 | A pure-HTTPS uploader can succeed if `att/get` + `att/esr` mint the missing eats/sessionInfo locally | Reference replay proves the mutation is HTTP; only context acquisition was browser-driven | Call att/get/att/esr over HTTPS, then try a local BotGuard response | If true: createvideo returns videoId. If false: empty response/challenge | confirmed — real video ID `oXhCmaDQHZQ` after completing the full attestation chain |
| H21 | `att/esr` `ctx` is not the final session token when `shouldFetchReauthSessionToken` is true | YouTube bundle shows a `get_web_reauth_url` → `ars/grst` chain before using `sessionInfo.token` | Call the cold-load reauth flow and `ars/grst`, then retry createvideo | If true: grst returns a 172-char sessionToken and createvideo succeeds. If false: still empty response | confirmed — grst token length 172; live upload passed 9/9 |
| H22 | YouTube account menu no longer returns `activeAccountHeaderRenderer.email` | Live refresh returned account name/handle but no email field | Inspect account menu keys; reuse the one saved network Gmail on refresh | If true: refresh fails without saved-email fallback. If false: menu supplies email | confirmed — saved-account fallback restored `moneymatrix2004@gmail.com` |
| H23 | PRIVATE `createvideo` leaves a Draft unless `metadata_update` removes draft state and restates `PRIVATE` | Final screenshot after successful createvideo showed Draft despite registry `PRIVATE` | Call metadata_update with draft removal + privacyState PRIVATE | If true: Studio row becomes Private/Uploaded. If false: stays Draft | confirmed — final screenshot shows Private/Uploaded |
| H24 | A newly created brand channel needs channel-scoped Studio bootstrap; Studio root delegation is insufficient | New Gmail channel created successfully but `createvideo` returned 403 `PERMISSION_DENIED` while root `ytcfg` had no `CHANNEL_ID` | Bootstrap from `studio.youtube.com/channel/<id>/videos?authuser=0` before minting upload context | If true: createvideo returns a videoId. If false: still 403 | confirmed — new Gmail upload returned `rWPffa7X0o8` after channel-scoped bootstrap |
| H25 | The channel route requires `?authuser=0` for raw HTTPS navigation | Diagnostic GET: bare channel URL returned 403; `?authuser=0` returned 200 with channel `ytcfg` | Compare raw GET variants with the saved session | If true: add `?authuser=0` to channel bootstrap. If false: root is sufficient | confirmed diagnostically; route is flaky under repeated requests, so final code keeps a root fallback |
| H26 | A repeated `session-rejected` after one successful upload on the same Gmail can be a Studio channel-context problem, not failed attestation | Attestation/session token were healthy, but Studio showed the Oops permission page for the target channel | Use Studio **Switch account** to select the exact target channel without forcing an `authuser` index, then rerun pure HTTP | If true: Studio becomes `oops:false` and createvideo succeeds. If false: 403 persists | confirmed — `Emma Wright` selected with `REA_AUTHUSER=none`; upload returned `4V-uo7n-QFo`, harness 9/9 |

Ranking: H01/H02/H04/H06/H08 first, then H03/H05/H07/H09/H10/H15, then H11/H12/H13/H14. Second round added H16–H19 after screenshot-driven verification. Third round confirmed H20–H23 and closed the live upload blocker. Fourth round confirmed H24/H25 for a second Gmail's newly created brand channel. Fifth round confirmed H26 for repeated uploads when Studio is scoped to the wrong channel.

---

## ROUND 47 — signed-in Gmail disclosure and per-Gmail Open YouTube

Legend: `If true → X; if false → Y`. Ranking is likelihood × test cost.

| ID | Theory | Why plausible | Test | If true / If false | Status |
|---|---|---|---|---|---|
| H27 | Global Open Gmail drops the target Gmail at UI→IPC→engine | `openGmail()` calls API with no payload; preload/main hardcode no payload; `openNetworkGmail()` only infers email when exactly one network row exists | Read engine + UI + static harness; click global button in Electron | True: no destinationId/email reaches engine, multi-account refresh fails. False: payload is present | confirmed — scouts at antigravity.js:844-870, preload.js:198, main.js:1120, engine:1214-1219 |
| H28 | YouTube `account/account_menu` no longer returns `activeAccountHeaderRenderer` at all, not just `email` | Live read-only diagnostic returned `EMAIL ''`, `NAME ''`, `HEADER_KEYS []` while registry has two rows | Run `scripts/live-find-account-id.js` and `scripts/diagnose-account-identity.js` | True: no renderer; false: renderer present with another field | confirmed — `MENU_STATUS 200`, `HEADER_KEYS []` |
| H29 | Gmail's own first-party page title/aria label reliably discloses the signed-in address | Live Gmail title was `Inbox - babar200412254@gmail.com - Gmail`; aria label included the same address | Read-only Gmail diagnostic; extract with email regex | True: title/label yields address. False: only sign-in page or no address | confirmed — `GMAIL_TITLE` from `diagnose-account-identity.js` |
| H30 | The browser-signed-in Gmail was never persisted because Add Gmail depends on YouTube's removed email field | Registry has `.23`; live Gmail title has `.254`; `connectNetworkAccountInner()` calls `persistNetworkIdentity(cookies)` with no fallback | Compare registry metadata with live title; run engine repro with no menu email | True: card stays old, error on close. False: registry already has `.254` | confirmed — registry read + live diagnostic |
| H31 | The shared `persist:ytc-network-connect` partition is scoped to the last signed-in Gmail, so opening YouTube for an older saved Gmail would use the wrong identity even with a correct URL | Connect clears the shared partition on every add; saved cookies are encrypted per Gmail, not installed into the browser at open time | Inspect partition/session code; restore saved cookies and verify tab URL/title per target | True: plain URL open shows wrong Gmail. False: partition auto-selects target | testing — code inspection supports true; live per-target proof pending |
| H32 | Saved first-party cookies for one Gmail can be restored into a dedicated Electron partition and YouTube will accept that identity | Sessions already store full YouTube-domain cookie sets; Electron `session.cookies.set()` is first-party state restoration, not external cookie import | Browser harness for two accounts; assert target Gmail title in separate partitions | True: each Open YouTube lands on its own Gmail. False: sign-in wall | untested |
| H33 | Test fixtures never cover two accounts or missing email, hiding the failure | All existing fixtures seed exactly one account and include `email` in the menu mock | Read three harnesses; add multi-account repro | True: gate stayed green while live failed. False: fixtures already cover it | confirmed — scout E |
| H34 | Card email is conditionally hidden when `name === email`, so some Gmails look undetected | `showEmail = !!(acc.name && acc.email && acc.name !== email)` in antigravity.js:395 | Render account with name equal to email and inspect card text | True: address hidden. False: address visible | untested |
| H35 | Channel `source` mismatch (`session` in registry vs `network` in fixtures) prevents finding a channel for Open YouTube | Real registry rows use `source:'session'`; `openAccountBrowser` first prefers `source==='network'` but falls back to any id | Inspect handler and render with real shape | True: no channel found. False: fallback works | likely eliminated — fallback at antigravity.js:1053 |
| H36 | Stale installed `app.asar` is the reason the user's UI lacks the new button | app.asar predates multi-Gmail code; package main uses bootstrap with OTA override | Check workspace harness UI separately from installed build | True only for installed app. False for workspace source | known external, not root cause of workspace bug |
| H37 | Connect-only sign-in cannot identify the new Gmail because it stops at YouTube, which no longer exposes email | `connectNetworkAccountInner()` continues to `https://www.youtube.com/`; no Gmail title is read | Simulate missing menu email and inspect connect result; add Gmail-title fallback | True: connect fails with `no-account-email`. False: another field works | testing |
| H38 | Reusing a saved Gmail with a new browser sign-in can overwrite that Gmail's channels/uploads | `persistNetworkIdentity()` spreads previous record before updating name/email/authMode | Multi-account connect regression with seeded channels | True: data loss. False: data preserved | untested |
| H39 | Per-account Open must be a visible labeled button, not only an icon, to satisfy the user's explicit UI request | User says option should exist inside each Gmail's border; current row actions are icon-only | Electron UI harness/screenshot after fix | True: label appears per row. False: icon-only | untested |
| H40 | A report of "Gmail added but not showing" can come from registry dedup by normalized email across stale OAuth/network rows | `addAccount()` merges by email; fixtures only one row | Inspect live registry (2 distinct rows) and dedup code | True for duplicate emails; false for the two distinct live Gmails | eliminated for current live data — registry has two distinct network rows |
| H41 | Global Open Gmail refresh can save `.254` cookies under the wrong saved Gmail when more than one network row exists | `expectedEmail` only set for one row; menu has no email; if fallback were loosened it could pick the wrong account | Engine repro with two rows and no menu email; assert no cross-account write | True: wrong account write risk. False: engine refuses/writes only targeted account | confirmed risk before fix — engine refuses today; targeting must be explicit |

### ROUND 47 investigation results
- Confirmed: H27, H28, H29, H30, H31, H33, H34, H35, H39, H41.
- Confirmed mechanically: H32 (saved cookies restore into a dedicated Electron partition and stay isolated; live YouTube acceptance of synthetic cookies is not claimed).
- H37 confirmed: connect/add cannot identify a new Gmail because it stops at YouTube and never reads the first-party Gmail title.
- H38 partially eliminated: channels/uploads/info are preserved by the existing spread when a target is explicit; the saved display **name** is lost when the menu header omits `accountName`. Wrong-row writes remain possible if a target is guessed.
- H36 remains an external installed-build caveat, not the workspace source cause.
- H40 eliminated for the current live data: the two registry rows have distinct emails, so dedup is not hiding a second Gmail.
- Solution race: Fixer A (minimal UI/identity fix), Fixer B (dedicated account-bound partition), Fixer C (fail-closed identity resolver). Winner: combined C identity resolver + B account-bound opener + A scoped UI, because no single proposal fixes both identity persistence and wrong-account browser binding.

---

## ROUND 48 — Autopilot analyze: instant completion, fake ideas, duplicate channels

Legend: `If true → X; if false → Y`. Ranked by likelihood × test cost. Evidence source: `scripts/repro-autopilot-channel-analysis-r48.js`, `screenshots/after/round48-autopilot-analysis-repro/evidence.json`, and read-only scout reports.

| ID | Category / Theory | Why plausible | Test | If true / If false | Status |
|---|---|---|---|---|---|
| H42 | Logic: `channel-research-start` never obtains YouTube Data API channel identity before running the chain | Analyze dispatches one action; engine `runAutomationChain` has no network/lookup call | Repro counts `yt-data-channel-lookup` calls | True: 0 calls, 97 ms. False: ≥1 call and ≥900 ms | confirmed — lookupCalls=0, elapsed=97ms |
| H43 | Logic: `buildResearch()` fabricates videos/transcripts from URL text with `TITLE_PATTERNS` + `hashInt` | `autopilotEngine.js:258-325` is pure string/hash logic | Read code + evidence researchSource | True: `"alex lastclimb Alex lastclimb "` and generic titles. False: real titles/stats | confirmed — evidence rows |
| H44 | Wrong data: content generator emits a hardcoded historical-figure case list for every channel | `competitorPatternEngine.js:12` `CASES` = King Farouk / Nam Phuong / Geraldine; `generateIdeas` uses it | Compare evidence idea titles with CASES | True: identical six ideas for every channel. False: channel-specific ideas | confirmed — six ideas identical on both Alex rows |
| H45 | Logic/UI: stage 6 auto-creates a local child draft and the saved view flattens children into channel cards | `buildChainChildDraft` at `autopilotEngine.js:1049/886-946`; `ap-home.js:148-155` | Count rows after one Analyze; inspect parentId | True: parent + child rows. False: one row | confirmed — 3 rows from 1 seeded + 1 click |
| H46 | Logic: repeated Analyze of the same URL has no source dedup in `channel-research-start` | `variety-add` dedups at `:1658-1663`, `channel-research-start` at `:1172-1177` does not | Analyze same URL twice, compare ids | True: new parent id each time. False: reused id | confirmed — `ch-110ad652a5` → `ch-d076ad37e9` |
| H47 | Async/timing: no await in the chain, so "complete" stages are synchronous placeholders | `runAutomationChain` is async but awaits nothing; stages marked complete inline | Measure click→done with 900 ms latency stub | True: 97 ms < 900 ms. False: ≥900 ms | confirmed |
| H48 | Frontend/backend contract mismatch: lookup bridge exists (`preload.js:76`, `main.js:965`) but no renderer/engine caller exists | Repo-wide grep found no production caller | Grep all call sites | True: only main + preload define it. False: an analyze caller exists | confirmed |
| H49 | Config: saved key is encrypted and configured but only Connect Accounts reads status | `youtubeDataApiKey.js:65-86`, `antigravity.js:709`; `keyCalls` = status only | Harness key call names | True: only `status`; no analyze key use. False: analyze reads key | confirmed; real profile has encrypted key file |
| H50 | Dependency/version: a library update changed `channels.list` behavior | No dependency changes in working tree; axios only | `git status`/lockfile diff | True: changed dep. False: unchanged | eliminated — no relevant dep change |
| H51 | External service: key quota/auth/network failure would block a real lookup | `transportError` maps 403/400/404/network | Call lookup with bad/absent key in isolated Node test | True: explicit code. False: silent success | untested — must keep graceful error path |
| H52 | Database/state: persisted state round-trips duplicates, so reload keeps them | `autopilotStore.js` normalizes every array entry; no dedup on save | Read store normalize/save | True: both parents/children persisted. False: dedup on save | confirmed |
| H53 | Build/deployment: installed `app.asar` is stale so the user's app lacks the current source | GAP-471 recorded stale installed build | Compare installed asar timestamp if present | True: installed app stale. False: same build | known external — not workspace root cause |
| H54 | Platform: Windows safeStorage decryption fails, so a real lookup would see no key | `getKey()` fails closed when encryption unavailable | Status in real profile / harness | True: `configured:false`. False: key available | eliminated — encrypted key file present and prior live lookup used it |
| H55 | State from earlier steps: the only key IPC call is Connect Accounts page load, not Analyze | evidence `keyCalls:[{name:"status"}]` at settings load time | Compare timestamps | True: key status before analyze. False: key read during analyze | confirmed |
| H56 | Assumption never checked: prior QA harnesses treat instant completion and parent+child rows as expected | `qa-round45-one-click.js`, `qa-round46-second-channel.js` assert 7 complete stages and 2 parent cards | Read assertions | True: bug encoded as expected. False: harness would fail | confirmed — explains why gates stayed green |
| H57 | UI: saved view shows children as independent channels with copied ideas and no ownership filter | `ideasOf()` reads `c.ideas` directly; child ideas keep parent `channelId` | Evidence child ideas identical to parent | True: duplicate rows with identical ideas. False: nested display | confirmed |
| H58 | Data ownership: copied child ideas claim the parent as `channelId`, so global and per-card views disagree | `syncGlobalIdeas:502` skips child-owned rows; UI shows them anyway | Compare engine vs UI behavior | True: mismatch. False: consistent | confirmed |
| H59 | Input normalization: `@alex_lastclimb/` with trailing slash may not normalize for `forHandle` | `youtubeDataApi.js:33` regex allows trailing path | Run `normalizeSource(TARGET_URL)` | True: invalid. False: `@alex_lastclimb` | pending test — likely false |
| H60 | Solution feasibility: engine runs in main process and cannot call IPC, so lookup must happen in `main.js` `autopilot-action` before dispatch | `main.js:1101-1104` already async; engine has no API key access | Read handler + module boundaries | True: injection point available. False: needs renderer refactor | pending test |
| H61 | Fix completeness: wiring lookup alone still leaves hardcoded CASES ideas unless API identity is fed into content generation | `generateBundle(channel, genOpts)` reads only channel/passed opts | Inspect generator inputs | True: identity must be injected. False: generator reads API itself | pending test — likely true |
| H62 | Error handling: lookup failure must surface as a stage failure, not silent fake success | `runAutomationChain` has `chainError` path at `:973` | Design failing-lookup test | True: can fail cleanly. False: must add path | pending test |

Next actions: H59/H60/H61/H62 are the feasibility tests for the winner; H51 is the error-path edge case. Eliminated theories are kept deliberately so no agent repeats them.

### ROUND 48 final status updates (with evidence)

- H42–H49, H52, H55–H58: **confirmed** as recorded; all were addressed by the layered fix and the 21/21 end-to-end harness.
- H50 (dependency update): **eliminated** — no relevant lockfile/dependency change.
- H51 (external API failure): **confirmed risk, now handled** — `scripts/test-autopilot-research-errors-r48.js` proves quota/auth/not-found/network/missing-key/invalid-source map to typed failures, and the engine leaves zero saved channels and zero ideas.
- H53 (stale installed `app.asar`): **external, unchanged** — still user-owned; workspace fix is verified in source and dev harnesses.
- H54 (safeStorage unavailable): **eliminated** — live harness decrypted the real saved key (masked `****pG5o`) and completed a 2.1 s lookup.
- H59 (trailing slash normalization): **eliminated** — `normalizeSource()` returns `@alex_lastclimb`.
- H60 (main-process injection point): **confirmed** — `main.js` is the only layer with key access and is already async.
- H61 (identity must feed content generation): **confirmed** — generator cases are now built from identity + recent videos; A48-03 shows wiring alone was insufficient.
- H62 (lookup failure must be a stage failure): **confirmed** — engine throws at stage 1 and rolls back the new channel.
- New live observation: `@alex_lastclimb` resolves to canonical `UCEOWFVbnM2lSwOtTm3o_JYA` / `@thelastclimbyoutube` ("The Last Climb"); using the canonical API identity is correct, not a bug.

---

## ROUND 49 — theories to test (AI generation gap)

| ID | Theory | Why plausible | How to test | If true / if false | Status / evidence |
|---|---|---|---|---|---|
| H63 | ROUND 48 fix made competitor uploads the final ideas, not research evidence | A48-13 explicitly removed generic ideas so API-backed research returns only real titles | Read `autopilotContentGenerator.js`/`competitorPatternEngine.js` and inspect UI ideas | True: ideas equal research titles. False: ideas are synthesized | confirmed by user report |
| H64 | No Antigravity call exists anywhere in Autopilot chain | The AI bridge may be used only in chat/script tools, not `runAutomationChain` | Grep all AI call sites and instrument Analyze | True: zero AI calls. False: calls exist | untested |
| H65 | Antigravity account metadata is available but the API key/token is not exposed to main-process engine | Accounts are `~/.cli-proxy-api/*.json`; engine has no IPC | Inspect `antigravity.js`, `main.js`, proxy/client modules | True: no engine path. False: callable helper exists | untested |
| H66 | UI renders stale/copied channel artifacts because saved sections are not keyed by the analyzed channel | User sees previous channel data despite new stage completion | Inspect `ap-research.js`, `ap-content.js`, `ap-channels.js`, renderers and state | True: stale key/ownership. False: fresh artifacts rendered | untested |
| H67 | Transcripts are never generated because YouTube Data API cannot provide transcript text | `fetchResearchContext` returns identity + titles only | Inspect research context shape and transcript stage | True: transcript list empty/placeholder. False: transcript source exists | untested |
| H68 | Script template stage uses the pattern engine locally instead of AI | `generateBundle` may be synchronous and deterministic | Trace stage 2 and timing | True: no async AI. False: AI call present | untested |
| H69 | Metadata/thumbnail/channel creation sections are placeholders because stage badges complete before artifacts are persisted | `automationMark` may mark complete independently of artifact writes | Trace stage writes and store normalization | True: badge/artifact mismatch. False: persisted | untested |
| H70 | Installed `app.asar` remains stale, so the user is still running pre-ROUND-48 code | Known GAP-471 | Compare installed asar timestamp/hash with source | True: explains old symptom. False: source is live | untested (external) |
| H71 | Reference project has a reusable AI orchestration endpoint/prompt chain that current app lacks | User explicitly points to `a-b-v4` as AI-based | Read-only inspect reference server/core/frontend calls | True: port concept. False: no comparable logic | untested |
| H72 | Existing QA gates encode the wrong contract (competitor titles as ideas, stage badges as success) | ROUND 48 gates passed while user still sees failure | Read R48 assertions and section render tests | True: gate must be replaced. False: gate was adequate | untested |
| H73 | Analyze action bypasses "open workspace / research" views and updates only the Home card | User compares Analyze result with workspace sections | Trace navigation/state load after Analyze | True: modal/card vs workspace mismatch. False: shared state | untested |
| H74 | AI calls would fail because Antigravity tokens are expired or absent in this environment | Real tokens may need refresh/rotation | Read-only key/account status check (no token output) | True: need graceful failure/refresh guidance. False: usable | untested |
| H75 | Multiple AI calls are intentionally serialized elsewhere and can be reused instead of writing new client code | App may already have a proxy chat completion helper | Search all fetch/proxy helpers and call signatures | True: reuse. False: new helper needed | untested |

### ROUND 49 final status updates

- H63 **confirmed**: R49 legacy harness showed competitor titles copied verbatim into ideas; new generator rejects any idea equal to researched upload titles.
- H64 **confirmed**: zero Antigravity calls on old Analyze path (`711 ms`, `ai=0`); new path calls all six stages.
- H65 **eliminated**: `main.js` already imports `AntigravityManager`; `chatCompletion()` is directly callable in main process.
- H66/H73 **partly confirmed**: Research/Content panels already honor `_selectedId`; Channel creation panel passed the whole state object and fell back to `channels[0]`, now fixed. Workspace links now carry and set the analyzed id.
- H67 **confirmed**: old transcripts were title-derived (`status:'derived'`, `source:'youtube-data-api-title'`); new path reads real VTT captions with the saved-key video ids.
- H68 **confirmed**: content stages were synchronous deterministic generator calls; now six Antigravity calls.
- H69 **confirmed**: stage badges completed despite placeholder/duplicated artifacts; artifacts are now generated, persisted, and verified after reload.
- H70 **external, unchanged**: installed `app.asar` is stale/user-owned; currently running Electron processes use workspace source. Rebuild/reinstall remains user-owned.
- H71 **confirmed and ported**: reference `a-b-v4` uses keyed channel/video research + yt-dlp VTT + AI phase prompts; current app now follows that shape with real captions as evidence.
- H72 **confirmed**: R48 gates asserted competitor titles as correct ideas; R49 gate replaces that contract while R48 static assertions were updated for the new helper name.
- H74 **confirmed external blocker**: live Antigravity returned provider-wide `AG_CAPACITY` (503). The chain now fails with a typed, friendly error and creates no fake artifacts.
- H75 **confirmed**: reused `AntigravityManager.chatCompletion()`; no new AI client was introduced.

---

## ROUND 50 — Antigravity capacity and Test-button theories

| ID | Theory | Why plausible | How to test | If true / if false | Status / evidence |
|---|---|---|---|---|---|
| H76 | Hard-coded primary model names hide the live proxy catalog | `chatCompletion()` tried `gemini-3-flash` first even though the running proxy advertised eleven current IDs | Read `/v1/models` after proxy start; inspect candidate builder | True: unsupported/stale model is primary. False: live IDs are primary | confirmed — `buildModelCandidates()` now prefers live IDs; live harness saw `gemini-3.8-flash-high,gemini-3-flash,gemini-pro-agent,gemini-3.1-pro-low,gpt-oss-120b-medium` |
| H77 | First `AG_CAPACITY` aborts the whole cascade even when another model can answer | ROUND 49 live run stopped at the first 503 | Local HTTP server with `cap-primary-test` returning 503 and `cap-fallback-test` returning OK | True: one call/failure. False: retry then failover succeeds | confirmed — `PASS A-503-capacity-failover (reply=OK requests=3 models=cap-primary-test>cap-primary-test>cap-fallback-test warnings=2 rawJsonLeaked=no)` |
| H78 | Connect Accounts has no way to verify an individual saved Antigravity account | Account rows showed status/account metadata but no per-account inference action | Static contract + real Electron click harness | True: no Test button. False: per-row button invokes live inference | confirmed before fix; fixed with `antigravity-test-account` and `testAntigravityAccount()`; UI gate 6/0 |
| H79 | Local management routes are unavailable unless the proxy receives the loopback management password | Initial `/v0/management/auth-files/status` returned 404 | Probe actual v7.2.155 binary/routes with and without `MANAGEMENT_PASSWORD` | True: routes register only with password. False: always open | confirmed — env password passed at spawn; no persistent `secret-key` in config |
| H80 | `PATCH /auth-files/status` uses a different identifier than docs imply | First pin attempt with `auth_index` returned `auth file not found` | Patch using runtime credential name/filename and inspect state | True: filename required. False: auth index works | confirmed — `target.name || target.file` used; other credentials restored in `finally` |
| H81 | A per-account Test can disable credentials while another generation is in flight | Test mutates global proxy credential state | Add an operation queue and deterministic concurrent-call gate | True: race possible. False: serialized | confirmed risk — `withOperationQueue()` wraps both Test and `chatCompletion()` |
| H82 | Warning/error text can leak a synthetic token into logs | Early harness warning included `token=SUPER_SECRET_HARNESS_TOKEN` | Assert no key/token/bearer patterns in warnings and evidence | True: leak. False: sanitized | confirmed and fixed — `sanitizeForLog()`; final evidence leak check `leak=false` for both files |
| H83 | Proxy model catalog can be empty immediately after a cold start | First live diagnostics showed `MODELS []` and `unknown provider for model gemini-3-flash` | Poll `/v1/models` with bounded timeout before AI checks | True: wait needed. False: immediate catalog | confirmed — `waitForLiveAntigravityModels()`; live gate saw 11 models |
| H84 | Error text wrapping in the Test status can clip or overlap an account row | Long model/latency/reply strings render inline | Real Electron screenshot after clicking Test | True: visual clipping. False: readable row | eliminated — `.sa-ag-test-status` wraps; screenshot inspected, no clipping |
| H85 | Installed `app.asar` could still show the old behavior | GAP-471 is user-owned and stale | Compare workspace source harness with installed build | True only for installed app. False for workspace source | external, unchanged — workspace source verified; rebuild remains user-owned |

Fresh rerun proof for H77/H83/H84 (user-requested after finalization): the full live harness again passed `29/0` after logging a real `HTTP 503 on gemini-3-flash` and several unavailable-model warnings, then completed all six AI stages twice. The UI Test run logged 503s on `gemini-3-flash` and `gemini-3.5-flash-lite`, then connected on `gemini-3.1-flash-lite` with `Reply: OK.`; the refreshed screenshot shows a readable, non-clipped status line. Capacity is therefore retryable/failoverable, not a global outage.

## ROUND 50 P0 — enrichment failure

| ID | Theory | Why plausible | How to test | If true / if false | Status / evidence |
|---|---|---|---|---|---|
| H86 | `autopilotEnrichResearch()` references a variable that exists only in the IPC handler | User saw `research-enrichment-failed` instantly; the handler catch is designed to hide raw errors | Execute the real function source with stubs | True: `ReferenceError: name is not defined`. False: context/AI workspace returned | confirmed — before fix `ENRICH SCOPE CHECKS fail=5`; after fix 9/9 pass |
| H87 | Existing harnesses stubbed the broken boundary | All R48/R49 harnesses registered their own `autopilot-action` handler | Inspect harness stubs; add a real-source handler harness | True: gates stayed green while production failed. False: gates would catch it | confirmed — new harness executes real `main.js` function and handler source |

## ROUND 50 model catalog

| ID | Theory | Why plausible | How to test | If true / if false | Status / evidence |
|---|---|---|---|---|---|
| H88 | `/v1/models` advertises models that cannot actually serve requests | Raw list included IDs never seen in successful runs | Probe each advertised ID directly on both accounts with failover disabled | True: HTTP 404 for some IDs. False: all work | confirmed — 5 IDs returned `Requested entity was not found` on both accounts |
| H89 | Proxy response IDs can differ from requested IDs, causing false audit failures | `gemini-3.8-flash-high` answers as `gemini-3.8-flash-n`; `gemini-4-hydrogen-xhigh` as `gemini-4-hydrogen` | Record both requested and response model IDs | True: classify by requested ID. False: response ID is sufficient | confirmed — corrected audit classifies by advertised request ID |
| H90 | A single `/v1/models` snapshot is not a safe catalog source | Snapshot varied from 15 to 12 IDs across audits | Compare repeated audits; use cumulative working set | True: cumulative allowlist needed. False: snapshot is stable | confirmed — catalog is cumulative; current snapshot stored separately |

## ROUND 51 — network channel creation token missing

| ID | Theory | Why plausible | How to test | If true / if false | Status / evidence |
|---|---|---|---|---|---|
| H88 | Random name or `@mynewchannel` caused the failure | The result line showed `Isaac Ross`, but token retrieval happens before name/handle use | Read `createNetworkChannels()` call order; run repro without name/handle | True: name/handle affect form. False: token fails first | eliminated — `:2020` form precedes `:2026/:2032`; read-only repro without name/handle still `no-token` |
| H89 | UI cached a stale form/token bound to another Gmail | Earlier ROUND 47 proved shared-session leakage risks | Inspect `youtube-channels.js` state and bridge payload | True: stale token crosses accounts. False: form fetched fresh per item | eliminated — no UI token cache; `getCreationForm()` fetched fresh from saved session |
| H90 | `findFirst()` misses a renamed/nested token key | It matches only the literal `channelCreationToken` | Capture sanitized raw form JSON and key paths | True: token-like value under another key. False: no token-like value anywhere | testing — raw diagnostic needed |
| H91 | The whole dialog shape is missing, so YouTube returned a gate/error instead of the form | Repro showed `entityKey` and `defaultHandle` also missing | Inspect raw response renderers/messages | True: eligibility/quota/reauth renderer. False: dialog present | testing — strongest current theory |
| H92 | YouTube refuses channel creation for this Gmail (quota, verification, advanced features) | Target row has zero channels; other rows already have channels | Read top-level error messages/renderer names from the form response | True: explicit gate text. False: no gate message | untested |
| H93 | The call used the wrong `authuser`/session index | `boot.authuser` comes from root-page `SESSION_INDEX`; three Gmails are saved | Compare `authuser`, active identity, and form response for target vs working account | True: wrong identity. False: correct identity | untested |
| H94 | Zero-channel accounts need a different context/visitor than accounts with a channel | Root-page `INNERTUBE_CONTEXT` was live-proven only on accounts that already had channels | Diff boot context/visitor/version against a working account | True: missing form trigger. False: identical shape | untested |
| H95 | A soft reauth/challenge is returned inside HTTP 200 | `innertube()` only maps 401/403 to `session-rejected` | Look for challenge/reauth renderer keys in raw 200 body | True: reconnect is required. False: no challenge | untested |
| H96 | A hidden/server-side channel already exists for the target Gmail | YouTube may omit secondary-channel creation when a channel exists | Check boot `CHANNEL_ID` and creator channel list for the target session | True: no creation form by design. False: truly no channel | untested |
| H97 | The saved session is expired despite `sessionStatus` saying connected | `sessionStatus()` checks cookie presence, not live validity | Repro already bootstrapped successfully and got 200; confirm boot `LOGGED_IN` | True: reconnect fixes. False: session valid | mostly eliminated — `connected:true`, bootstrap and form succeeded at HTTP level |
| H98 | `innertube()` discards a non-JSON 200 body, hiding the real reason | It returns `{}` when `res.json` is not an object | Capture raw byte length/content type in diagnostic | True: response was not JSON. False: parsed JSON lacked token | untested |
| H99 | The UI/engine masks actionable `no-token` reasons as one vague message | Batch returns `ok:true`; UI shows only `r.error` and discards `errorType` | Read `createNetworkChannels()` and `youtube-channels.js` result rendering | True: users cannot act. False: reason is surfaced | confirmed — code inspection; fix preserves `errorType` and adds guidance |
| H100 | The saved Gmail already owns a YouTube channel that was never imported into the app registry | Zero-token response and active menu header show a channel handle | Sanitized form diagnostic + `account/account_menu` on the exact saved session | True: import/reconcile is the correct fix. False: create eligibility must be requested | confirmed — `account/account_menu` returned `activeAccountHeaderRenderer.channelHandle.simpleText='@Babar-i6u'` and `manageAccountTitle='View your channel'` while the registry row had `channels:[]` |

Investigation results for the other ROUND 51 theories:
- H90 **eliminated**: sanitized response had `tokenPaths:[]`; there was no token-like value under any key.
- H91 **confirmed**: the form response contained only `responseContext` and `trackingParams`, with no dialog/handle renderer and no text.
- H92 **eliminated as explicit gate text**: no error renderer or message was returned; the reason was the account's existing channel, not a visible quota message.
- H93 **eliminated**: `authuser:'0'`, `email` matched the target, and menu/form requests succeeded for the same session.
- H94 **eliminated**: `contextClient:'WEB'`, client version `2.20261125.00.00`, `visitorPresent:true`; the same shape was used by earlier live-proven creation.
- H95 **eliminated**: no challenge/reauth renderer or message appeared in the 200 response.
- H97 **eliminated**: bootstrap, form, and account menu all returned HTTP 200 for the target session.
- H98 **eliminated**: `rawBytes:920`, `isJson:true`, `contentType:'application/json; charset=UTF-8'`.
- H99 **confirmed**: both accounts are rejected at the provider level (403 UNSUPPORTED_LOCATION; later 503 MODEL_CAPACITY_EXHAUSTED). Token files are unexpired, so this is not an auth-expiry bug.
- H100 **confirmed**: the working-only catalog was applied; every model in the user log is in `WORKING_MODELS`. The catalog cannot fix an account-level block.
- H101 **confirmed**: `hasConnectedAntigravityAccount()` trusted token expiry only, so the planner reported "busy" instead of the real reason.
- H102 **confirmed**: `testAccount()` reported the generic "disabled or unavailable" because the account's own `statusMessage` was empty at that moment; the 503 body carries the real reason only sometimes.
- H103 **eliminated**: a stale installed `app.asar` did not cause this log; the live workspace proxy returned the same 403/503.
- H104 **confirmed**: one bad account must not block a healthy one — `getUnavailableReason()` fails fast only when every active credential is unusable.

## ROUND 64 — YouTube Publishing full-stack

| ID | Theory | Why plausible | How to test | If true / if false | Status / evidence |
|---|---|---|---|---|---|
| H105 | Test upload merely labels itself private but sends the form's visibility | `doTestUpload()` reused `buildUploadPayload()` unchanged | jsdom click with visibility=public, inspect IPC payload + init body | True: public upload. False: private | confirmed — both harnesses reproduced public |
| H106 | Failed uploads hide the engine error | `queueRow()` and `onProgress()` never read `item.error` | Seed failed row / emit failed progress | True: no reason shown. False: reason visible | confirmed — 2 fails |
| H107 | Scheduled Start is a no-op | Engine demotes future `scheduledAt` back to `scheduled` on `start` | Click Start on future row, inspect payload/engine | True: no upload. False: queued | confirmed — payload had no schedule change |
| H108 | Reload overwrites user visibility and uses first destination's defaults | `renderPublishDestinations()` always set visibility from first connected row | Set dest B + public, reload | True: private + alpha. False: preserved | confirmed |
| H109 | IPC failures are translated into "nothing exists" | `load()` returns `[]` on rejected listJobs/youtubeQueue | Reject those calls, read hint/table | True: false empty state. False: error shown | confirmed |
| H110 | Success confirmation is erased by automatic refresh | `doPublish()` calls `load()` after setStatus | Click queue-publish, inspect status | True: empty status. False: survives | confirmed |
| H111 | OAuth state is reusable after failure and disconnect | `pendingStates.delete()` only on success / never on disconnect | Replay bad code; start then disconnect then complete | True: reconnects. False: invalid-state | confirmed — 2 fails |
| H112 | Cancel can lose to a successful final PUT | No cancellation check after the last chunk; success write unconditional | Cancel inside final PUT hook | True: done + URL. False: cancelled | confirmed |
| H113 | A crash mid-upload strands a row forever | `uploading` rows are not in the processQueue selector and no startup recovery | Seed uploading row, startScheduler + processQueue | True: stays uploading. False: retried | confirmed |
| H114 | Expired schedule retry sends a past `publishAt` | `uploadVideo()` adds `publishAt` for any scheduled row | Age a scheduled row, retry, inspect init body | True: past publishAt. False: omitted | confirmed |
| H115 | Oversized Google response hangs forever | `res.destroy()` emits close, not end; only end/error handled | Stub >2MB body then close, race with timeout | True: timeout. False: typed failure | confirmed |
| H116 | Progress events can miss the main window | `sendRound9Event()` targets only the focused window | Run extracted function with focused Chrome window | True: no main delivery. False: delivered | confirmed |
| H117 | Thumbnail failures are silent | `tryThumbnail()` swallowed all failures and never checked HTTP status | Pass outside-root thumbnail, inspect result/queue row | True: no warning. False: warning | confirmed |
| H118 | Short-lived access tokens are cached past expiry | Cache floor was 60 seconds regardless of `expires_in` | Stub expires_in=30, call twice | True: one refresh. False: two | confirmed |

Eliminated during review: a stale-event listener problem (listeners are attached once to `#yt-root`), unescaped IPC HTML (all sinks use `esc()`), and a wrong `showView` mapping (sidebar/IPC names are consistent).

## R63 — Analytics hypotheses (ranked likelihood × ease of test)

If true → see X; if false → see Y. Status updated as evidence arrives.

| ID | Theory | Test | Expected if true | Status / evidence |
|---|---|---|---|---|
| H105 | Numeric run/daily counts passed to `arr()` | jsdom fixture with `jobs:7, queued:2` | X: rendered `0`; Y: `7`/`2` | **confirmed**: harness failures 1–3; `channel-analytics.js:87,91` vs `autopilotEngine.js:854-861` |
| H106 | `visibility !== 'unlisted'` treats `private` as published | jsdom fixture with done/public/private/unlisted and missing metadata | X: Published=2 or 1 when missing; Y: Published=1/0 | **confirmed**: failures 4–5; engine defaults missing visibility to private |
| H107 | Rejected IPC promise escapes `safe()` | stub `youtubeQueue` rejects | X: `load()` throws, spinner remains; Y: error state renders | **confirmed**: failure 6–8, harness caught real throw |
| H108 | `{ok:false}` payload coerced into empty state | stub `autopilotState` returns `{ok:false,error}` | X: zeroed dashboard, error hidden; Y: error visible | **confirmed**: failure 9 |
| H109 | No in-flight generation guard | two `load()` calls, resolve newer first | X: stale overwrites fresh; Y: fresh stays | **confirmed**: failure 10 |
| H110 | Refresh icon not re-created | click Refresh, count `lucide.createIcons()` | X: no call after click; Y: called | **confirmed**: failure 11 |
| H111 | `status.total` is not returned by the engine | fixture `queueCounts.total=3`, queue=4 | X: shows `4 rows`; Y: `3 rows` | **confirmed**: failure 12; `youtubePublishEngine.js:977-989` |
| H112 | `.an-*` CSS contracts missing (`.an-subhead`, hover) | regex CSS audit | X: no rule; Y: rules exist | **confirmed**: failures 14–15 |
| H113 | Loading region not announced; `<th>` lacks scope | jsdom markup inspection | X: no `role=status`, no `scope=col`; Y: present | **confirmed**: failures 13, 16 |
| H114 | Missing `window.ChannelAnalytics` leaves a permanently blank view | inspect Analytics branch in `index.html` | X: truthiness guard only; Y: fallback banner | **confirmed**: failure 17 |
| H115 | Unbounded table rows cause layout overflow at 375px | CSS-derived audit | X: `.an-table-wrap{overflow-x:auto}` present; Y: no wrapper | **eliminated**: wrapper + mobile padding exist; real screenshots still required |
| H116 | Lucide icon names are invalid in bundled version | compare names to Lucide 0.460 exports | X: unknown name; Y: all valid | **eliminated**: all 10 names valid; only the refresh re-creation is broken |
| H117 | CSS prefix collisions with `.ah-*` from Autopilot home | repo-wide grep of `.an-` | X: shared selectors outside Analytics; Y: `.an-*` only in channel-analytics.js + its CSS | **eliminated**: no collision found |
| H118 | Stale installed `app.asar` causes the symptom | check harness runs against workspace source | X: only installed build affected; Y: workspace source reproduces | **eliminated**: jsdom source-level repro fails without any installed build |
| H119 | Done private uploads are invisible in the stat rail | seeded done/private row | X: no stat counts it; Y: Private stat counts it | **confirmed** by reviewer; fixed with new Private stat |
| H120 | Any `scheduledAt` means YouTube forced the upload private | read `uploadVideo` and scheduler | X: force-private only for future publishAt; Y: all scheduled rows private | **eliminated** (blanket form) — `youtubePublishEngine.js:789-796,1197`; fixed to future-only |
| H121 | QA screenshots silently cover the wrong view | real-Electron probe of `#view-analytics` display + seeded unique values | X: blank/legacy view; Y: seeded stats visible | **eliminated**: 1440/768/375 PNGs show the seeded Analytics dashboard |


## ROUND 63 — Anti Detect Browser A–Z

Legend: `If true → X; if false → Y`. Evidence: `scripts/repro-antidetect-a2z.js`.

| ID | Category / theory | Test | If true / if false | Status |
|---|---|---|---|---|
| ADH-01 | `openExtensions()` discards CDP failure result (`antidetectEngine.js:2819-2820`) | Stub CDP failure, call real engine | X: `{ok:true}`; Y: typed failure | **confirmed** — repro 1 |
| ADH-02 | Close ignores `closed:false`, claims success (`antidetect.js:1798-1806`) | Close never-opened profile | X: success toast, no `.closed` read; Y: honest message | **confirmed** — repro 2 |
| ADH-03 | `revealStorage()` fire-and-forgets `shell.openPath()` (`:1301-1303`) | Reject shell promise | X: `{ok:true}`; Y: typed failure | **confirmed** — repro 3 |
| ADH-04 | `E_NOT_OPEN` missing from `KNOWN_CODES` (`:106-109` vs `:2835`) | Export cookies on closed profile | X: `E_INTERNAL`; Y: `E_NOT_OPEN` | **confirmed** — repro 4 |
| ADH-05 | Proxy host accepts URL scheme (`validateProxy()`) | Store `https://proxy.example` | X: malformed proxy arg; Y: bare host | **confirmed** — repro 5 |
| ADH-06 | SOCKS5 hardcodes user/password auth (`chromeLauncher.js:296-305`) | Loopback upstream offering only method `0` | X: no CONNECT; Y: tunnel opens | **confirmed** — repro 6 |
| ADH-07 | Chrome discovery queries only HKLM (`chromeLauncher.js:49-59`) | Source + registry probe | X: per-user install invisible; Y: found | **confirmed** — repro 7 |
| ADH-08 | `opening` state neither persisted nor rendered (`engine:2734`, `ui:1887`) | Inspect both paths | X: Opening pill unreachable; Y: pending shown | **confirmed** — repro 8 |
| ADH-09 | Extension import symlink escape | Read `antidetectEngine.js:2409-2640` | X: no realpath guard; Y: guard exists | **eliminated** — `:2622` checks `realpathSync` |
| ADH-10 | Corrupt config disables whole screen while bad profile is skipped | Read `state()`/`listProfiles()` | X: inconsistent; Y: same handling | **not fixed** — fail-closed, no user-visible repro |
| ADH-11 | Two success toasts for one open (`ui:1761,1888`) | Inspect both paths | X: duplicate; Y: one | **confirmed** — fixed with ADH-08 |
| ADH-12 | Stale installed `app.asar` hides fix | Run source-level repro | X: only installed build; Y: source reproduces | **eliminated** — repro fails pre-fix |
| R62-H01 | Settings prompts are written to a map nobody reads | Trace `state.settings.prompts` consumers | X: no consumer; Y: stage 8/engine read it | **confirmed** — fixed via `channel.prompts` |
| R62-H02 | "Sensible defaults" resets only one of two state layers | Compare reset patch to channel allow-list | X: channel overrides survive; Y: both cleared | **confirmed** — fixed with `channelResetPatch()` |
| R62-H03 | Import depth 4 truncates legitimate snapshots | Feed 8-level object to `careValue()` | X: nulls; Y: leaf kept | **confirmed** — depth raised to 12 with caps |
| R62-H04 | Stage 8 style save uses a non-allow-listed key | Inspect `channels-update` allow-list | X: dropped silently; Y: persisted | **confirmed** — fixed via `brand.styleId` |
| R62-H05 | Shared `num(v,d)` ignores min/max arguments | Call with out-of-range inputs | X: unbounded payload; Y: clamped | **confirmed** — fixed with `cdNum()` |
| R62-H06 | Autopilot UI harness is stale, not the product | Compare KEYS/panels with harness | X: 14-tab assertions; Y: two tabs | **confirmed** — harness updated, 96/0 |
| R62-H07 | Settings stage cannot bind after shell refresh | Check `autopilot-v2._renderPanel` → `mod.bind` → `AP2.home.bind` | X: no bind call; Y: bind chain exists | **eliminated** — chain at `autopilot-v2.js:515`, `ap-home.js:4276` |
| R62-H08 | Analyze panel also renders saved-channel detail | Read `renderView()` | X: both; Y: Saved only | **eliminated** — Analyze always renders `analyzeView` |
| R62-H09 | Electron probe lacks IPC handlers | Inspect generic handler registration | X: handler errors; Y: all channels stubbed | **eliminated** — `qa-channel-draft-ui.js:136-143` |
| R62-H10 | Prompt bundle export ignores drafts | Read `promptValue()` | X: state only; Y: drafts included | **eliminated** — `promptValue()` prefers draft |

## R64 — Analytics recheck hypotheses
| ID | Theory | Test | Expected if true | Status |
|---|---|---|---|---|
| R64-H01 | Per-channel Jobs reads a field absent from real job summaries | compare `jobQueue.js:212-218` to `channel-analytics.js` | X: always 0; Y: real count | **confirmed** |
| R64-H02 | Per-channel Uploads reads a field the publish UI leaves null | trace `buildUploadPayload` → `normalizeMetadata` | X: always 0; Y: attributed | **confirmed** |
| R64-H03 | Waiting/Failed notes contradict their predicates | read stat copy and filters | X: mismatch; Y: match | **confirmed** |
| R64-H04 | Desktop header actions are visually occluded by the fixed top bar | screenshot + hit-test + rect top | X: hidden; Y: visible | **confirmed** (hit-test alone gave a false pass) |
| R64-H05 | Electron gate ignores real console errors | check `console-message` level | X: level 2 watched; Y: ≥3 | **confirmed** |
| R64-H06 | Several harness assertions are vacuous | audit regexes/fixtures/evidence | X: pass without product correctness; Y: bound | **confirmed** |
| R64-H07 | CSS lacks disabled/focus/hover contracts for Analytics controls | read CSS | X: missing; Y: present | **confirmed** |
| R64-H08 | Analytics bug is caused by the installed build or other workstreams | scope check | X: external; Y: workspace Analytics files | **eliminated** |
| R65-H01 | Terminal job stats use creation time instead of completion time | inspect jobQueue summary and fixture | X: wrong stat; Y: correct | **confirmed** |
| R65-H02 | Uploads linked to deleted/unknown channels are silently dropped | fixture with unknown channelId | X: missing attribution; Y: reported | **confirmed** |
| R65-H03 | Daily history label overstates per-day aggregation | compare autopilotEngine daily writes | X: multiple runs/day; Y: unique days | **confirmed** |
| R65-H04 | Electron fault injection uses a shape production never emits | read main.js r9Call/r9Fail | X: throw; Y: ok:false object | **confirmed** |
| R65-H05 | Queue-total assertion cannot distinguish canonical field from row count | set total != rows | X: ambiguous; Y: distinct | **confirmed** |
| R65-H06 | Static aria-label test reads the wrong DOM instance | inspect pending host | X: wrong host; Y: correct | **confirmed** |
| R65-H07 | Security/CSP console errors are silently filtered | read console filter | X: filtered; Y: reported | **confirmed** |
| R65-H08 | Forced visibility masks real screenshot defects | remove overrides and review screenshots | X: title hidden at 768/375; Y: visible | **confirmed** |
| R65-H09 | Weak assertions allow one table/icon/retry defect through | tighten counts and stats | X: vacuous; Y: exact | **confirmed** |
| R65-H10 | jobs-list fixtures invent channelId | compare jobQueue.summary() | X: unrealistic; Y: realistic | **confirmed** |
| R65-H11 | Stale queue error can overwrite fresh render | delayed stale ok:false test | X: guard missing; Y: guarded | **confirmed** |
| R65-H12 | Screenshot helper can hang on rAF/debugger capture | bounded timeout probe | X: hangs; Y: completes | **confirmed** |

---

## ROUND 67 — template/retention not visible + source/voice defaults not remembered

Ranking is likelihood × test cost. `X` = theory true, `Y` = false.

| ID | Theory | Why plausible | Test | If true / if false | Status |
|---|---|---|---|---|---|
| H67-01 | The user inspected the prepared/editor stage; no final render has run, so overlays were never compiled | Job status is `ready`, workdir has no MP4, log ends "Ready to edit"; template flags are already true in `project.json` | Render the exact prepared job and inspect encoded frames/audio | X: rendered MP4 contains layout frame/accent/cards/SFX; user's evidence was pre-render. Y: rendered MP4 still has no overlays → real renderer bug | testing |
| H67-02 | `renderById()` drops `templateOverlays` because `project.json` uses camelCase while the worker reads snake_case | Worker checks `payload.shot_templates_enabled` first, then savedProject camelCase flags | Instrument/assert `templateOverlays` at `renderVideo()` call | X: false at call; Y: true | untested |
| H67-03 | Retention families are mostly prompt-only (`compatibility:'needs-renderer-work'`), so only 2 visual cards render even when 120 templates are "on" | Retention metadata in project has that compatibility string; renderer only draws 22 known visual labels | Compare picked families vs actually drawn labels/cues | X: most picks leave no pixel/audio trace; Y: all four families produce visible/audible effects | untested |
| H67-04 | "AI camera move" opt-in blocks the camera template, so motion comes from AI, not the template | Scene1 has `motion_source:'ai'` and no `camera_motion` id while UI says "Managed by shot templates" | Inspect `resolveScenes()` motion accept policy with `ai_motion_enabled:true` | X: no camera template when suggestion has no matching base; Y: template motion stamped | untested |
| H67-05 | UI copy over-promises: "Managed by shot templates — each scene gets its own move" while the prepared stage only stores metadata | Screenshot shows that text; log says templates set, but no rendered pixels exist | Compare copy, log, and actual prepared assets | X: copy applies to final render only; Y: copy matches prepared output | testing |
| H67-06 | Source default is not persisted because form never writes a saved `image_source` preference | `visual-provider-prefs.json` has provider booleans only; no source field | Grep read/write of `image-source-select` in dashboard/desktop adapter and settings | X: no save/load path; Y: path exists but wrong key | untested |
| H67-07 | Voice provider/voice last-used is not persisted because selection is only in DOM state | Prepare log shows real voice used, but next session resets | Grep `voice-select`/`voiceProviders` read/write and job completion hooks | X: no persistence; Y: persisted under wrong scope/key | untested |
| H67-08 | Edge TTS 429 fallback changes the effective voice, so user perceives voice as changing | Log has two `429` retry warnings for scenes 3 and 10 | Check `voiceEngine` per scene and fallback chain | X: some scenes use a different engine/voice; Y: all scenes use selected voice | untested |
| H67-09 | Installed v1.1.54 `app.asar` is stale, so user runs code without the fixes | Memory records GAP-471 stale installed build; screenshot shows v1.1.54 | Compare workspace package version and installed asar timestamp/code | X: installed build lacks current code; Y: workspace source is what user runs | untested |
| H67-10 | Editor render sends a modified project object that omits/overrides the durable flags | `jobQueue.render()` writes `projectData` back but `renderById()` reads `project.json`; editor may send a different object | Compare editor render payload keys with `project.json` | X: editor drops flags; Y: editor preserves them | untested |
| H67-11 | Template picks exist but are visually too subtle (e.g. `sepia` grade, thin frame) to satisfy the user's expectation of obvious effects | Scene1 picked `lk-sepia-4`, a thin layout frame and small accent | Compare frame pixels with overlays OFF using exact A/B samples | X: measurable but subtle; Y: no measurable change | untested |
| H67-12 | User's source selection (single vs multiple providers) is kept in a different settings file than voice/source defaults | `visual-provider-prefs.json` schemaVersion 2 stores only provider booleans | Trace all settings files and keys written on selection | X: fragmented storage; Y: single canonical store | untested |

First tests: H67-01 (render the exact job), then H67-02/H67-03/H67-04 on that render, then H67-06/H67-07 for defaults.

### ROUND 67 results after reproduction

| ID | Status | Evidence |
|---|---|---|
| H67-01 | **confirmed** | Job `vp_1796213231344_28e073` is `status:'ready'` with no MP4; exact job rendered by `scripts/repro-r67-render-prepared.js` produces overlays (accent `[228,56,53]` vs OFF `[48,49,42]`, distinct frames, audio delta). User inspected pre-render output. |
| H67-02 | **eliminated** | `renderStoryboard()` received the saved project and `templateOverlays` evaluated true; ON render contains grade/frame/cards/SFX. |
| H67-03 | **partially confirmed** | Retention visuals compile 24 records (2 per scene) + 12 accent bars; 10/12 sound designs and 12 SFX compile; 2 `ducking_rule` entries are unmapped, and scenes 8–12 add no SFX because `SFX_MAX_CUES=12`. |
| H67-04 | **confirmed** | Scene 1 has no `camera_motion` id and `motion_source:'ai'`; 10/12 scenes are template motion, 2 are AI motion while the UI says templates manage motion. |
| H67-05 | **confirmed** | UI copy implies immediate/managed application; prepared/editor stage has no overlays and no pending-render notice. |
| H67-06 | **confirmed** | No persistence path for `image-source-select`; default is hard-coded `web` in `dashboard.js:2994` / `desktop-adapter.js:366`. |
| H67-07 | **confirmed** | No voice persistence; `tools.js:606` resets `voiceId:null`, then falls back to first voice or `en-US-CoraNeural`. |
| H67-08 | **eliminated** | Both 429 scenes retried and succeeded; all 12 scenes have `voiceEngine:'edge'` and the selected `en-US-BrianMultilingualNeural`. |
| H67-09 | **eliminated for this job, still a deployment risk** | The packaged asar is stale and lacks template code, but this job's project contains template metadata, so it was prepared by the workspace source. |
| H67-10 | **eliminated** | `renderById()` reads `project.json`; direct render preserves flags and produces overlays. |
| H67-11 | **eliminated** | A/B difference is measurable and visually obvious (accent, cards, frame, grade). |
| H67-12 | **confirmed** | Preferences are fragmented: provider booleans live in `visual-provider-prefs.json`; source/voice are not stored there or in localStorage. |
