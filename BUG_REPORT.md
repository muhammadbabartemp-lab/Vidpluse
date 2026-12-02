# BUG_REPORT — pure-HTTP private upload

## 1. The bug in one line
Network-only `createvideo` accepted the signed-in session but returned HTTP 200 with only `responseContext` because the synthesized request lacked YouTube's request-bound BotGuard proof and reauth-bound session token; PRIVATE uploads also ended as Draft unless finalized.

## 2. Root cause (what, where, why), in plain language
1. `src/engine/youtubeChannelManager.js` built `createvideo` from a raw HTTP `ytcfg` context. Evidence showed `requestKeys:["useSsl"]`, no `eats`, no `sessionInfo`, no `attestationResponseData`.
2. The first attestation attempt used `att/get` + `att/esr`, but YouTube's own bundle shows that when `att/esr` returns `shouldFetchReauthSessionToken:true`, the client must call `security/get_web_reauth_url` with `REAUTH_FLOW_YT_STUDIO_COLD_LOAD` and then `ars/grst` to obtain the real `sessionToken`. Using `att/esr.ctx` directly produced an empty `createvideo` response.
3. The upload action needs its own `context.request.attestationResponseData` from the `ENGAGEMENT_TYPE_UNBOUND` challenge (a2=10), while `att/esr` uses the channel-action challenge (a2=3).
4. `createvideo` with `draftState.isDraft:true` leaves a Draft row; a final `metadata_update` with draft removal and `privacyState:PRIVATE` is required to show a real Private video.
5. Refresh failed after YouTube removed `activeAccountHeaderRenderer.email` from `account/account_menu`; the saved network Gmail must be reused during Open Gmail refresh.
6. A newly created brand channel on a second Gmail could not be uploaded from the Studio root bootstrap: the root `ytcfg` had no `CHANNEL_ID` or channel-scoped delegation, so `createvideo` returned HTTP 403 `PERMISSION_DENIED`. The uploader must bootstrap from the target channel's Studio page with `?authuser=0`, then fall back to the root path for channels where that route is rejected.

## 3. The fix (what changed and why this approach won)
- `pureHttpUpload()` now mints a complete request-bound context over first-party HTTPS: `att/get` variants → BotGuard computation → `att/esr` → `security/get_web_reauth_url` → `ars/grst`. It sends `eats`, `consistencyTokenJars`, `sessionInfo.token`, and `attestationResponseData`.
- `studioUploadContext()` now builds the slim WEB_CREATOR context captured from a real Studio upload, copies page `consistencyTokenJars`, and uses `DELEGATED_SESSION_ID` as `onBehalfOfUser`.
- The upload context uses Chromium's HTTPS stack with the saved network partition, while keeping a Node fallback for deterministic tests. No Selenium, Playwright, CDP-driven upload, DOM/file-input, or click automation is used in production.
- The resumable upload token is read from the finalize JSON body (`scottyResourceId`/`encryptedBlobId`), matching the reference uploader.
- `metadata_update` always runs after createvideo to remove Draft and restate privacy. `finalizeNetworkDraft()` was added for already-created draft rows.
- `persistNetworkIdentity()` accepts the saved network Gmail as a fallback when YouTube's account menu no longer exposes email.
- Per-channel Open remains on `ytc-network-open-channel` in `persist:ytc-network-connect`; no Flow/Gemini fallback.

## 4. Theories tested
23 hypotheses were recorded. Confirmed: H01, H02, H06, H16–H23. Eliminated: H08. H20–H23 closed the remaining upload blocker. Key eliminations: body shape alone, token shape alone, retry loops, forced client identity alone, and UI/CDP as a compliant path.

## 5. Fix attempts
A01–A24 remain in `ATTEMPTS.md`. New attempts A25–A30: A25 upload-action attestation, A26 reference-shaped body/token source, A27 Chromium transport, A28 `ars/grst` session token (worked), A29 draft finalization (worked), A30 Node fallback promise fix (worked). Failed attempts were not repeated.

## 6. Team used
Lead coordination with read-only scouts for code path, reference network capture, botguard bundle logic, and evidence reconciliation; engine fixer for the uploader/context/attestation chain; QA reviewer for regression gates and screenshot verification; REA MCP used only for passive inspection. No UI automation was used in the production upload path.

## 7. Proof it works
- Final live private upload: `scripts/live-upload-network-video.js` **PASS 9 / FAIL 0**.
- First pure-HTTP video ID: `oXhCmaDQHZQ`; URL: `https://www.youtube.com/watch?v=oXhCmaDQHZQ`; privacy: `PRIVATE`; `uploadSource:'http-network'`.
- Re-run of the same supplied video after the interrupted CLI turn: **PASS 9 / FAIL 0**; video ID `RIoKx7fOUjM`; URL `https://www.youtube.com/watch?v=RIoKx7fOUjM`; privacy `PRIVATE`; `uploadSource:'http-network'`.
- Registry row: `state:'done'`, `privacy:'PRIVATE'`, `uploadSource:'http-network'`.
- Final screenshot: `screenshots/after/rea-passive-context/01-after.png` shows the newest row as `Private`, `Uploaded Nov 30, 2026`, with no Pending/Processing/Draft/Interrupted state.
- Re-run screenshot: `screenshots/after/re-upload-private-RIoKx7fOUjM/01-after.png` shows three copies of the same supplied video, all `Private`/`Uploaded`, with no Pending/Processing/Draft/Interrupted state.
- Second-Gmail upload: `rWPffa7X0o8` / `https://www.youtube.com/watch?v=rWPffa7X0o8`, account `babar2004122523@gmail.com`, channel `UCQBxsV__MXDKE_eomp0dbtQ`, `PRIVATE`, `http-network`, harness 9/9.
- Second-Gmail screenshot: `screenshots/after/new-gmail-private-upload-rWPffa7X0o8/01-after.png` shows one Private/Uploaded row and no Draft/Pending/Interrupted.
- Second private video on the same brand channel after Studio **Switch account** context repair: `4V-uo7n-QFo` / `https://www.youtube.com/watch?v=4V-uo7n-QFo`, account `babar2004122523@gmail.com`, channel `UCQBxsV__MXDKE_eomp0dbtQ`, `PRIVATE`, `http-network`, harness 9/9.
- Second-video screenshot: `screenshots/after/second-video-4V-uo7n-QFo/01-after.png` shows two Private/Uploaded rows and no Draft/Pending/Interrupted; registry confirms both `rWPffa7X0o8` and `4V-uo7n-QFo`.
- Three-video live check after the user's manual app upload: registry has `rWPffa7X0o8`, `4V-uo7n-QFo`, `S5E_R1qGiEY`, all `PRIVATE` / `done` / `http-network` on `UCQBxsV__MXDKE_eomp0dbtQ`. Gmail proof `screenshots/after/gmail-proof-babar-3videos/01-gmail.png` shows `babar2004122523@gmail.com`. Studio proof `screenshots/after/studio-verify-babar-3videos/01-after.png` shows `1–3 of 3`, every row `Private` / `Uploaded Nov 30, 2026`, no Draft/Pending/Processing/Interrupted.
- Session screenshots: `screenshots/after/refresh-gmail-session/00-gmail-before-close.png` and `02-studio.png`.
- Deterministic gates: actions 12/0, connect 18/0, channels 57/0, visibility 16/0, channel Open repro 8/0.
- No fake success: earlier empty-response and interrupted states are documented in `REPRO.md` and `ATTEMPTS.md`.

## 8. Files changed
- `src/engine/youtubeChannelManager.js` — pure HTTPS uploader, full attestation/reauth chain, slim reference context, Chromium transport with Node fallback, draft finalization, Open Gmail saved-email fallback.
- `scripts/live-open-gmail-refresh.js` — automatic Open Gmail refresh with screenshots.
- `scripts/rea-passive-studio-context.js` — passive final-state inspection/screenshot.
- `scripts/probe-http-attestation.js` — HTTPS attestation probe.
- `scripts/finalize-network-draft.js` — one-shot finalization for existing draft rows.
- `scripts/live-upload-network-video.js` — optional title override for diagnostics.
- `scripts/test-youtube-network-actions.js` — deterministic pure-HTTP assertions and clean exit.
- Ledgers: `REPRO.md`, `HYPOTHESES.md`, `ATTEMPTS.md`, `BUG_REPORT.md`, project memory.

## 9. How to prevent it in the future
- Keep regression tests forbidding debugger/DOM/file-input/click code in the production uploader.
- Keep exact top-level 11-character `videoId` validation and explicit challenge reporting.
- Keep the attestation-chain assertions: `attestationResponseData`, `ars/grst` session token, and `consistencyTokenJars`.
- Keep `metadata_update` draft removal for PRIVATE uploads.
- Keep screenshot-driven final-state verification before claiming upload success.
- Do not rebuild or replace the user's installed `.exe`; the user builds/runs manually. Reference workspaces remain read-only.

---

# ROUND 47 — multi-Gmail identity disclosure and per-Gmail Open YouTube

## 1. The bug in one line
With several network Gmails saved, Connect Accounts either hid the exact address or showed no address at all because the only **Open Gmail** control was global and targetless; YouTube no longer disclosed the active account email, so a targeted refresh failed with `no-account-email`, and the shared browser partition could open YouTube with the wrong Gmail.

## 2. Root cause (what, where, why), in plain language
1. `src/app/assets/js/antigravity.js` rendered one global **Open Gmail** button in the card header/empty state. It carried no `destinationId` and no email, so even a correct engine could not know which Gmail the user meant.
2. `preload.js` exposed `ytcNetworkOpenGmail: () => ipcRenderer.invoke('ytc-network-open-gmail', {})` and `main.js` invoked the engine with `{}`. The renderer's intended target was therefore discarded at the bridge/IPC boundary.
3. `openNetworkGmail()` in `src/engine/youtubeChannelManager.js` guessed an expected identity only when exactly one network row existed. With multiple rows and no `activeAccountHeaderRenderer.email` from `account/account_menu`, it returned `YouTube did not disclose the signed-in Gmail address.` (`code:'no-account-email'`). A newly signed-in Gmail could remain only as a browser session with no registry row, which is why "added but not showing" occurred.
4. The user's live diagnostic proved the schema change: two saved network rows existed, `account/account_menu` returned no identity fields, while Gmail's own page still disclosed the exact address in `document.title` and the `Google Account:` `aria-label` (`scripts/diagnose-account-identity.js`).
5. All network windows shared `persist:ytc-network-connect`. That partition is last-signed-in-wins, so restoring/opening one Gmail could inherit another Gmail's cookies. A button that merely named the right Gmail would still open the wrong account.
6. Guessing identity from row count or from a non-anchored address would risk writing one Gmail's cookies into another Gmail's registry/session key. The safe fix needed conflict detection and fail-closed storage, not a precedence rule.
7. The UI also reused the account name as the visible label when `name === email`, so an address could be visually absent even when the registry contained it.

## 3. The fix (what changed and why this approach won)
- **Identity layer:** `src/engine/youtubeChannelManager.js` now parses Gmail first-party evidence with `gmailIdentityFromTexts()`, `readGmailIdentity()`, and `readSignedInGmailFromPartition()`. Only a title anchored with `- Gmail` and an `aria-label` beginning `Google Account:` are accepted; sender-address decoys are rejected. A title/aria disagreement returns `identity-conflict`.
- **Fail-closed persistence:** `persistNetworkIdentity(youtubeCookies, { expectedEmail, discovered })` keeps legacy string callers, but accepts only consistent identities from the YouTube menu, Gmail's page, and an explicit target. No source is ranked; row-count guessing was removed. Conflicting sources write nothing:
  ```js
  if (opts.discovered && opts.discovered.ok === false && opts.discovered.code === 'identity-conflict') {
      return fail('Gmail reported conflicting signed-in addresses. Nothing was saved.', 'identity-conflict');
  }
  const candidates = Array.from(new Set([menuEmail, discovered, expected].filter(Boolean)));
  if (candidates.length > 1) { /* identity-conflict, no write */ }
  ```
  Registry updates preserve `channels`, `info`, `uploads`, `forgottenChannelIds`, and the existing display name.
- **Target validation:** `resolveNetworkTarget(payload)` resolves by `destinationId` first, then by normalized caller email only when no ID was supplied, refuses non-network rows, and refuses when caller email disagrees with the stored row.
- **Account-bound browser:** `openPartitionFor(email)` plus `restoreCookiesIntoPartition()` restores only that Gmail's saved YouTube-domain cookies into a dedicated Electron partition and verifies `SID` before opening. `openNetworkYouTube(payload)` and `openNetworkChannel(payload)` fail closed with `no-saved-session` when SID/SAPISID are absent; there is no fallback to another Gmail's session or the Flow/Gemini profile.
- **UI layer:** The global **Open Gmail** control was removed from both the card header and the empty state. Every network card now always renders the exact address in `.sa-row-email` and one labeled per-card button sending its own ID and address:
  ```js
  AntigravityUI.openYouTube(${this.jsArg(acc.id)}, ${this.jsArg(emailText)})
  ```
  Legacy `openGmail()` remains only for old callers and is target-aware; `openAccountBrowser()` no longer falls through to a targetless opener for saved accounts.
- **Bridge/IPC:** `preload.js` and `main.js` now forward `{ destinationId, email }` for `ytc-network-open-gmail` and expose/register `ytc-network-open-youtube`.
- **Scoped presentation:** `settings-accounts.css` keeps the styled button under `#view-antigravity .ca-account-grid`; `.sa-youtube-row` wraps the action row below the account identity so a long Gmail address never collapses to one character per line.
- This combined approach won because it fixes both independent root causes — identity persistence and browser binding — without OAuth client JSON, Data API keys, external cookie files, CDP/Selenium/Playwright automation, or production Studio UI upload automation.

## 4. Theories tested
ROUND 47 recorded H27–H41 in `HYPOTHESES.md`. Decisive confirmed findings were H27 (global button drops the target), H28 (YouTube menu no longer exposes the active email/renderer), H29 (Gmail title/aria disclose the signed-in address), H30 (browser sign-in was not persisted), H31 (shared partition is last-signed-in-wins), H32 (saved cookies can be restored into a dedicated partition), H33 (fixtures missed two accounts/missing email), H34 (name hiding the address), H35/H39 (missing per-card labeled button), and H41 (guessing creates wrong-row write risk). Eliminated as solutions: row-count guessing, a targetless opener, shared-partition opening, and ranking conflicting identity sources. The combined fail-closed resolver + dedicated opener + scoped UI was selected after the partial solution race.

## 5. Fix attempts
A36, A37, and A38 were partial and were not merged; they are retained in `ATTEMPTS.md` with their failure lessons. A39 is the merged implementation and now has final proof. Follow-up reviewer findings were fixed inside A39: the first-party identity conflict is fatal even with an explicit target (`youtubeChannelManager.js:1250-1252`), `readGmailIdentity()` no longer downgrades a real conflict to `pending` (`:431-437`), `openNetworkChannel()` returns `no-saved-session` before opening a window (`:1521-1524`), and rename/disconnect use raw `acc.id` for `jsArg` (`antigravity.js:409-410`). A fresh read-only review confirmed all four items and reported **no new blocker**.

## 6. Team used
Lead incident commander; three parallel fixers (minimal identity/UI, dedicated partition opener, fail-closed resolver); read-only investigators for YouTube menu schema, Gmail identity sources, Electron session/cookie isolation, and registry preservation; a first reviewer that found the conflict/blocker issues; and a follow-up reviewer that confirmed the fixes. Real Electron harnesses were used for UI evidence; no production upload or account mutation was performed by this round.

## 7. Proof it works
- **Before fix, engine:** `node scripts/repro-multi-gmail-open-youtube.js` → `PASS 5 / FAIL 0`, `REPRODUCED true`, `OPEN_RESULT {"ok":false,"error":"YouTube did not disclose the signed-in Gmail address.","code":"no-account-email"}`.
- **Before fix, real Electron UI:** `electron scripts/repro-multi-gmail-ui-r47.js` → `8/0`; showed the global **Open Gmail**, no per-account **Open YouTube**, an empty target payload, and the identity error toast.
- **After fix, deterministic engine gate:** `node scripts/test-multi-gmail-open-youtube.js` → **PASS 13 / FAIL 0**. It covers anchored Gmail identity extraction, title/aria conflict detection, registry/data preservation, no write to Account A during Account B refresh, target mismatch, first-party conflict with explicit target, cookie isolation for Open YouTube A/B, untouched shared refresh partition, spoofed-email rejection, channel-open no-session fail-closed, and bridge/UI/IPC wiring.
- **After fix, real Electron UI gate:** `electron scripts/qa-multi-gmail-open-youtube-r47.js` → **PASS 11 / FAIL 0** on three consecutive runs. It proves two cards, zero global **Open Gmail**, two labeled per-account **Open YouTube** buttons, exact visible addresses, correct `{destinationId,email}` payloads, no global call, and success toasts naming each Gmail.
- **Screenshot:** `screenshots/after/account-open-after-r47/01-connect-accounts-after-fix.png` shows two Gmail cards, exact addresses, no global **Open Gmail**, and one readable **Open YouTube** button per card. The earlier one-character-per-line wrap was fixed and did not recur.
- **Existing gates after the change set:** syntax `275/0`; deterministic connect `18/0`, actions `12/0`, visibility `16/0`, channels `57/0`; Electron connect `16/0`, actions `29/0`, visibility `23/0`, channel Open repro `8/0`, settings accounts UI `41/0`.
- **No fake success:** the pre-fix failures, partial attempts, reviewer findings, and final verification are preserved in `REPRO.md`, `HYPOTHESES.md`, and `ATTEMPTS.md`.

## 8. Files changed
- `src/engine/youtubeChannelManager.js` — Gmail identity discovery, fail-closed resolver, target validation, dedicated per-Gmail partitions and cookie restoration, account-bound YouTube/channel openers, fail-closed channel open, cookie attribute preservation.
- `preload.js` and `main.js` — payload-capable Gmail opener and new `ytc-network-open-youtube` bridge/IPC.
- `src/app/assets/js/antigravity.js` — exact address rendering, per-card labeled **Open YouTube**, removal of global **Open Gmail**, target-aware legacy opener, exact `acc.id` escaping, corrected `openAccountBrowser()` fallback.
- `src/app/assets/css/settings-accounts.css` — scoped button and row layout fixes.
- `scripts/diagnose-account-identity.js`, `scripts/repro-multi-gmail-open-youtube.js`, `scripts/repro-multi-gmail-ui-r47.js`, `scripts/test-multi-gmail-open-youtube.js`, `scripts/qa-multi-gmail-open-youtube-r47.js` — diagnostic, before-fix reproductions, and after-fix gates.
- Updated regression harnesses: `scripts/test-youtube-network-connect.js`, `scripts/qa-youtube-account-visibility.js`, `scripts/repro-channel-open.js`.
- Ledgers: `BUG_BRIEF.md`, `REPRO.md`, `HYPOTHESES.md`, `ATTEMPTS.md`, this report, and workspace memory.

## 9. How to prevent it in the future
- Keep regression assertions that no global **Open Gmail** exists and that every saved Gmail card has exactly one labeled **Open YouTube** button carrying `destinationId` and `email`.
- Keep the exact-address assertion (`.sa-row-email`) so a display name can never hide the signed-in Gmail.
- Keep fail-closed tests for menu/Gmail/target conflicts and for target mismatch; never add source ranking or row-count guessing.
- Keep per-account partition/cookie isolation tests and assert that one Gmail's opener never restores another Gmail's cookies or writes another registry row.
- Keep the `no-saved-session` gate before any YouTube/channel window opens.
- Keep screenshot-driven final UI verification, including long-address layout, before claiming the Connect Accounts fix.
- The installed `app.asar` remains stale and user-owned; this fix is in workspace source. The user builds/runs the app manually.

# ROUND 48 — Autopilot Control Room: instant fake analysis and duplicate channels

## 1. The bug in one line
Analyze Channel completed in ~97 ms with all seven stages "complete", showing generic/previous-channel ideas and adding two channel rows per click, because the Autopilot chain never called the saved YouTube Data API and created a local child draft that the UI rendered as a second channel.

## 2. Root cause (what, where, why), in plain language
1. `src/app/assets/js/ap-home.js:636` dispatches `channel-research-start`. The engine's `runAutomationChain` (`src/engine/autopilotEngine.js:949+`) called `buildResearch()`, which fabricates videos/transcripts from the URL text with `TITLE_PATTERNS` and `hashInt` (`autopilotEngine.js:258-325`). It awaited nothing, so all stages completed synchronously.
2. The saved YouTube Data API key was only reachable through `main.js:931-977` / `preload.js:73-76`. No production caller existed: `ytDataChannelLookup` was defined but never invoked by the renderer or the engine. `keyCalls` in evidence was only the Connect Accounts status read.
3. `src/engine/competitorPatternEngine.js:12` keeps six fixed historical-figure cases (King Farouk, Empress Nam Phuong, Queen Geraldine …). `generateIdeas()` sliced that list regardless of channel, so every channel received the same six ideas the user recognised from the earlier competitor workflow.
4. Stage 6 called `buildChainChildDraft()` and pushed the child into `channel.children` (`autopilotEngine.js:886-946`). `ap-home.js:148-155` flattens parents and children into one Saved list, so one Analyze produced two cards. `channel-research-start` had no source dedup (unlike `variety-add`), so re-adding the same URL created another parent/child pair.
5. It was not caught earlier because `qa-round45-one-click.js` and `qa-round46-second-channel.js` asserted instant seven-stage completion and counted only parent cards, encoding the broken behavior as expected.

## 3. The fix (what changed and why this approach won)
- `src/engine/youtubeDataApi.js`: added `fetchResearchContext()` (channels.list identity + search.list recent titles, reusing the identity to avoid a duplicate call), and HTML-entity decoding so real titles display correctly.
- `main.js`: `autopilot-action` awaits that helper for `channel-research-start`/`research-start`/`channels-research`, passing only sanitized identity/videos into the engine. Cached research is left readable when `force` is absent; unexpected errors become a sanitized stage failure. The raw key never crosses the IPC boundary into the engine/renderer.
- `src/engine/autopilotEngine.js`: research now consumes the API context, marks `sourceType:'youtube-data-api'`, never invents view counts, and fails stage 1 on `lookupFailure` with rollback of the new channel. `channel-research-start` reuses an existing channel via host-aware `analyzeSourceKey`; stage 6 no longer persists the child draft. Idea provenance survives save/load.
- `src/engine/autopilotContentGenerator.js` and `competitorPatternEngine.js`: ideas, scripts, metadata and thumbnail copy are derived from the real channel identity and its recent video titles; `dataBacked` scoring and `refine` guards preserve verbatim titles; the fixed CASES list remains only as an offline fallback.
- The fix was chosen because it addresses the missing data source at the only layer with key access, while leaving legacy/offline actions and the installed app untouched.

## 4. Theories tested
62 hypotheses are recorded. ROUND 48 added H42–H62. Confirmed: H42–H49, H51, H52, H55–H58, H60–H62 (and live.H). Eliminated: H50 (dependency change), H54 (safeStorage), H59 (URL normalization). H53 (stale installed `app.asar`) remains an external, user-owned condition. Cheap static checks ran before live checks.

## 5. Fix attempts
A48-01…A48-16 are logged in `ATTEMPTS.md`. Worked: main-process enrichment, API-backed research, metadata scoring correction, dedup/no-child fix, entity decoding, and all reviewer follow-ups. Failed attempts that were superseded: initial metadata scoring (70/100), harness safeStorage before app-ready, exact-handle live assertion, unconditional API preflight on cached research, duplicate `channels.list`, unguarded IPC await, `refine` title rewrite, formula padding for short real channels, handle-only dedup, wrong live profile, and vacuous assertions. None was repeated.

## 6. Team used
Lead incident commander plus 5 read-only scouts (code path, timing/IPC, git history, config/key wiring, data/state), 4 parallel investigators (lookup injection, generator identity use, duplicate-row options, error paths), and 3 fresh reviewers (async/IPC, content/dedup, harness quality). All reviewer findings were reproduced and fixed before the final gate.

## 7. Proof it works
- Before fix: 97 ms, 0 lookups, 3 rows after one click (parent + child), 5 after the second; ideas were the fixed royal cases. `REPRO.md` retains the original output.
- After fix: `scripts/repro-autopilot-channel-analysis-r48.js` **22/0**, first run ~1075 ms with 4 API calls and 2 rows total, repeat still 2 rows; real video titles in research and ideas; `BUG_PRESENT false`.
- Live read-only verification on the user's URL with the real saved key: `scripts/live-autopilot-channel-lookup-r48.js` **6/0**, 1893 ms, canonical `UCEOWFVbnM2lSwOtTm3o_JYA` / `@thelastclimbyoutube` ("The Last Climb"), 9 real video titles, no raw key in output.
- Error paths: `scripts/test-autopilot-research-errors-r48.js` **11/0** (quota/auth/not-found/network/missing/bad source, zero fake rows or ideas).
- Regression gate: `scripts/test-autopilot-channel-analysis-r48.js` **20/0**. Reload check: API-backed ideas and `dataBacked` survive a fresh process.
- Existing gates: syntax 275/0, one-click 26/0, autopilot 91/0, variety 91/0, Data API key 32/0, network actions 12/0, connect 18/0, channels 57/0, visibility 16/0, ROUND45 60/0, ROUND46 83/0, channel E2E 28/0.
- Screenshots: `screenshots/after/round48-autopilot-analysis-repro/after-first-analysis.png`, `after-second-analysis.png`; evidence JSON in that folder and `screenshots/after/round48-live-http-alex-lastclimb/evidence.json`.

## 8. Files changed
- `src/engine/youtubeDataApi.js` — `fetchResearchContext`, identity reuse, HTML entity decoding.
- `main.js` — research enrichment before dispatch, cached-research guard, sanitized failure handling.
- `src/engine/autopilotEngine.js` — API-backed research, failure/rollback, source dedup, no persisted child, idea provenance.
- `src/engine/autopilotContentGenerator.js`, `src/engine/competitorPatternEngine.js` — data-backed cases, scoring, refine and thumbnail copy.
- New harnesses: `scripts/repro-autopilot-channel-analysis-r48.js`, `scripts/test-autopilot-channel-analysis-r48.js`, `scripts/test-autopilot-research-errors-r48.js`, `scripts/live-autopilot-channel-lookup-r48.js`.
- Ledgers: `BUG_BRIEF.md`, `REPRO.md`, `HYPOTHESES.md`, `ATTEMPTS.md`, `BUG_REPORT.md`, workspace memory.

## 9. How to prevent it in the future
- Keep the R48 regression gate in CI: it enforces real API calls, one row per URL, verbatim real titles and cached/error behavior.
- Keep the rule that research stages must fail loudly when the lookup fails; never substitute fabricated channel data and report success.
- Keep source dedup host-aware and keep child drafts out of the Saved-channel list.
- Keep the saved key strictly in main process; assert no key in renderer payloads, logs or evidence.
- The user builds/runs manually; this fix is in workspace source, not the installed `app.asar`. Rebuild/reinstall is still required to see it in the installed app.

### Live UI addendum (final end-to-end proof)
`R48_LIVE=1 env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-channel-analysis-r48.js` passed **23/0** using the real saved key and `https://www.youtube.com/@alex_lastclimb/`: 1229 ms first Analyze, canonical `UCEOWFVbnM2lSwOtTm3o_JYA` / `@thelastclimbyoutube` ("The Last Climb"), 9 real videos, six real-video-backed ideas, all stages complete, one saved row, repeat Analyze kept two rows total (one seeded prior + one target), no duplicate child. Screenshots and evidence are in `screenshots/after/round48-live-ui-alex-lastclimb/`. A48-17/A48-18 record the two live-only failures that were corrected before this run.

---

# ROUND 49 — FINAL REPORT

## 1. The bug in one line
Analyze Channel completed in seconds with copied competitor uploads as “video ideas” and placeholder/missing research, transcripts, script template, metadata, thumbnail template and channel creation, instead of generating a complete AI workspace.

## 2. Root cause
The ROUND 48 fix used the saved YouTube Data API only for channel/video identity, then put the returned video titles directly into `channel.ideas` and used a deterministic generator for the other stages. No Autopilot path called `AntigravityManager.chatCompletion()`; transcripts were synthetic text derived from titles; the Channel creation panel passed the whole state object into `currentChannel()` and fell back to `channels[0]`; workspace links did not carry the analyzed channel id. The saved key was therefore research evidence, not the driver of a full AI pipeline, and the visible workspace was incomplete or stale.

## 3. The fix
- `youtubeDataApi.js`: `fetchResearchContextWithTranscripts()` uses the saved key for `channels.list` + `search.list`, then reads real public VTT captions through the app’s existing verified yt-dlp helper. Key and tokens never leave main process.
- `autopilotAiWorkspace.js`: six strict Antigravity stages (research, script template, ideas, metadata, thumbnail template, channel creation), JSON validation, original-title enforcement, retry-on-truncation/malformed output, typed sanitized failures.
- `main.js`: awaits keyed research/transcripts and AI generation before engine dispatch; cached reads remain read-only; Research Refresh stays research-only and uses no AI calls; full Analyze uses all six AI stages.
- `autopilotEngine.js`: consumes AI artifacts, keeps real transcripts as `status:'ready'`, rejects copied competitor ideas, persists an AI channel plan on the parent row, dedups by canonical channel id, and creates no child/live channel.
- `autopilotStore.js`: preserves `channelPlan`, `workspaceSource`, and generated brand fields across reload.
- UI: workspace links carry the analyzed channel id; `selectedId()` is exposed; Channel creation selection bug fixed; success message now lists all generated artifacts.
- `videoDubber.js`: prefers an already-installed yt-dlp before downloading a bundled copy.

## 4. Theories tested
13 new theories (H63–H75). Confirmed: H63, H64, H66/H73 (partial), H67, H68, H69, H71, H72, H74, H75. Eliminated: H65. External: H70 (stale installed `app.asar`). All eliminated theories remain recorded so no agent repeats them.

## 5. Fix attempts
15 logged (A49-00…A49-15). A49-00 (ROUND 48 deterministic fix) was rejected by the user. Failures corrected rather than repeated: wrong `video_ideas` shape, missing `selectedId()`, live capacity, Research Analyze cached bypass, prompt truncation, hardcoded retry text, main state-shape bug, refresh making unnecessary AI calls, bare-handle duplicate rows, stale R48 harness assertions.

## 6. Team
Lead + 5 read-only scouts (code path, evidence/timing, git/config, data/state, reference project), 3 parallel investigators (AI absence, selection fallback, transcript/reference), 3 fresh reviewers. Every reviewer P0/P1 finding was reproduced and fixed before finalization.

## 7. Proof it works
- Legacy reproduction: `711 ms`, 0 AI calls, competitor titles as ideas, derived transcripts, no channel plan (16/0 legacy harness).
- Fixed local Electron harness: **25/0**, six AI stages, 3 ready transcripts, six original AI ideas, all artifacts, one row, dedup on repeat, correct workspace selection.
- Fast regression gate: **19/0**, including typed `AG_CAPACITY`, copied-title rejection, AI persistence, reload persistence, main state shape, refresh gating, canonical-id dedup.
- Live keyed research on the user URL: **5/0**, 32.7 s, canonical `UCEOWFVbnM2lSwOtTm3o_JYA` / `@thelastclimbyoutube`, 9 videos, 3 real VTT transcripts (24,000 chars each).
- Live AI execution was blocked by external provider capacity (`AG_CAPACITY` 503); the chain failed cleanly with no fake artifacts. This is deliberately not hidden by a deterministic fallback.
- Existing gates: syntax 279/0, R48 20/0 and 11/0, ROUND45 60/0, ROUND46 83/0, channel E2E 28/0, plus all network/key gates green.
- Evidence: `screenshots/after/round49-ai-workspace/`, `screenshots/after/round49-live-research-alex-lastclimb/`, `screenshots/after/round49-live-ai-alex-lastclimb/`.

## 8. Files changed
`main.js`, `src/engine/autopilotAiWorkspace.js` (new), `src/engine/youtubeDataApi.js`, `src/engine/autopilotEngine.js`, `src/engine/autopilotStore.js`, `src/engine/videoDubber.js`, `src/app/assets/js/ap-home.js`, `ap-research.js`, `ap-channels.js`, `autopilot-v2.js`; harnesses `scripts/repro-autopilot-ai-workspace-r49.js`, `scripts/test-autopilot-ai-workspace-r49.js`, `scripts/live-autopilot-transcripts-r49.js`; plus `BUG_BRIEF.md`, `REPRO.md`, `HYPOTHESES.md`, `ATTEMPTS.md`, `BUG_REPORT.md` and workspace memory.

## 9. How to prevent it in the future
- Keep the R49 gate in CI: it proves six AI calls, real transcripts, original ideas, persisted AI artifacts, one row, dedup, typed AI failure, and workspace selection.
- Never let a failed AI stage fall back to deterministic generation in production Analyze; a missing/failed artifact must fail the chain.
- Keep competitor uploads strictly as evidence; reject any AI idea whose title matches a researched upload.
- Keep YouTube key in main process and Antigravity tokens in `~/.cli-proxy-api`; assert no key/token in renderer payloads, logs or evidence.
- The fix is in workspace source. The installed `app.asar` remains stale/user-owned; rebuild/reinstall is required to see it in the installed app.

---

# ROUND 50 — FINAL REPORT: Antigravity A-to-Z and live AI proof

## 1. The bug in one line
A first hard-coded Antigravity model returning capacity/no-capacity aborted the entire AI workspace chain, and Connect Accounts offered no way to prove that an individual saved Antigravity account was actually connected.

## 2. Root cause
`src/engine/antigravityManager.js` used configured/hard-coded model names instead of the running proxy's live catalog, treated the first 503 capacity response as a global failure, and had no credential-pinning Test path. The CLIProxyAPI v7.2.155 management routes also required a loopback management password and a credential filename (not `auth_index`) for per-account disable/restore. Without serialization, a Test could disable credentials while another generation was in flight. No raw secret leaked from application errors after sanitization was added.

## 3. The fix
- `buildModelCandidates()` prefers live `/v1/models` IDs, then configured fallbacks; capacity 429/503/529 retries once and continues to the next live model. Only `AG_OFFLINE` / `AG_PROXY_KEY` hard-stop.
- `withOperationQueue()` serializes `chatCompletion()` and `testAccount()` so account pinning cannot race generation.
- Management helpers use a loopback-only password supplied via `MANAGEMENT_PASSWORD` at proxy spawn; the generated config has no persisted `remote-management` or `secret-key`.
- `testAccount()` pins the chosen credential by `name || file`, sends `Reply with exactly: OK`, records model/latency/reply, and restores all disabled credentials in `finally`.
- `main.js` / `preload.js` expose `antigravity-test-account`; `antigravity.js` renders a per-row **Test** button and sanitized status; `settings-accounts.css` allows long status text to wrap.
- `sanitizeForLog()` removes token/key/bearer patterns from warnings and errors.
- Live harnesses wait for the cold proxy's model catalog before checking accounts or generating artifacts.

## 4. Theories tested
H76–H85 were added. Confirmed: H76, H77, H78 (before fix), H79, H80, H81, H82, H83. Eliminated: H84. External: H85. Earlier H63–H75 remain in the ledger; H74's `AG_CAPACITY` conclusion is superseded by H76/H77 — capacity was real but not unavoidable.

## 5. Fix attempts
A50-01…A50-12 are logged. Rejected/repaired attempts: treating capacity as global, persisting a management secret, patching by `auth_index`, hard-coded model ordering, breaking on first 503, concurrent Test/generation, unsanitized errors, immediate cold-start AI checks, missing UI IPC stubs, writing `NativeImage` directly, harness filename-only tracking, and the final leak-check command typo. None was repeated as a production fix.

## 6. Team
Lead incident commander; read-only investigators inspected the actual CLIProxyAPI binary, supplied proxy repositories, model/account status, and evidence hygiene; implementation covered proxy routing, management pinning, IPC/UI, and harnesses; independent regression gates and a real-Electron UI reviewer confirmed the result.

## 7. Proof it works
- Final full live harness on `https://www.youtube.com/@alex_lastclimb/` after the P0 and catalog fixes: `REPRO CHECKS pass=29 fail=0`, 63,772 ms first Analyze, 72,902 ms second Analyze, six AI stages twice, three ready `yt-dlp-vtt` transcripts (23,999/24,000/24,000 chars), original AI ideas, one analyzed channel row, dedup on repeat.
- Live Antigravity accounts: `babarchannar12252004@gmail.com` connected on `gemini-3-flash` in 1,205 ms; `moneymatrix2004@gmail.com` connected on `gemini-3.5-flash-lite` in 2,526 ms; both replied `OK`.
- Failover was observed live, not just asserted: the full run logged 503s on `gemini-3-flash`, `gemini-3.5-flash-lite`, and `gemini-3.1-flash-lite`, then completed all six stages using the working-only catalog.
- Model audit: 15 observed request IDs; 10 working and 5 permanently unavailable (HTTP 404 on both accounts). The real UI dropdown has all 10 working IDs and zero unavailable IDs: `AG TEST BUTTON pass=8 fail=0`; screenshot `screenshots/after/antigravity-test-button-r50/01-connected.png` shows green `Connected — gemini-3-flash answered in 1204 ms. Reply: OK.` with no clipping.
- Deterministic gates: syntax 290/0, R48 static 20/0, R48 error 11/0, Connect Accounts UI 43/0, R49 regression 19/0, enrichment scope 9/0, capacity failover PASS, per-account Test PASS, model catalog PASS.
- Secret hygiene: final evidence files and all ledgers `leak=false`; proxy config has no persisted management key.
- No deterministic fallback was used: the live workspace was generated by real Antigravity calls, and failed AI cannot silently produce fake artifacts.

## 8. Files changed
`src/engine/antigravityManager.js`, `src/engine/antigravityModelCatalog.js` (new), `main.js`, `preload.js`, `src/app/assets/js/antigravity.js`, `src/app/assets/js/antigravity-models.data.js` (new), `src/app/index.html`, `src/app/assets/css/settings-accounts.css`; harnesses `scripts/audit-antigravity-models-r50.js` (new), `scripts/test-antigravity-model-catalog-r50.js` (new), `scripts/test-autopilot-enrich-scope-r50.js` (new), `scripts/test-antigravity-fallback.js`, `scripts/test-antigravity-account-test-r50.js`, `scripts/qa-antigravity-test-button-r50.js`, `scripts/repro-autopilot-ai-workspace-r49.js`; report `ANTIGRAVITY_MODEL_CATALOG.md` (new); ledgers `BUG_BRIEF.md`, `REPRO.md`, `HYPOTHESES.md`, `ATTEMPTS.md`, `BUG_REPORT.md`, and workspace memory.

## 9. How to prevent it in the future
- Keep live model catalogs authoritative; never treat one capacity response as a global outage.
- Keep the capacity-failover and per-account Test gates in CI, including credential restore and operation serialization assertions.
- Keep Test results sanitized and assert no key/token patterns in UI text, logs, evidence, or proxy config.
- Keep full Analyze fail-closed: no deterministic artifact may substitute for a failed AI stage.
- The fix is in workspace source. The installed `app.asar` remains stale/user-owned; rebuild/reinstall is required to see it in the installed app.

---

# ROUND 50 P0 ADDENDUM — `research-enrichment-failed`

## 1. Bug
The user clicked **Analyze channel** on `https://www.youtube.com/@alex_lastclimb/` and got `Action failed (research-enrichment-failed).` / `Unable to read YouTube channel research.`

## 2. Root cause
`autopilotEnrichResearch(action, payload)` in `main.js` used `name !== 'channels-research'` for the AI gate. `name` is declared only in the outer `ipcMain.handle('autopilot-action', ...)` callback, so every real call threw `ReferenceError: name is not defined`. The handler catch mapped it to the generic sanitized failure. Earlier Electron harnesses stubbed `autopilot-action`, so they never executed this function.

## 3. Fix
Changed the gate to `action !== 'channels-research' || !!(payload && payload.full === true)`. Added `scripts/test-autopilot-enrich-scope-r50.js`, which evaluates the real function and real IPC handler source from `main.js` with stubbed dependencies, then asserts full Analyze gets an AI workspace and Refresh stays research-only.

## 4. Proof
- Before fix: `ENRICH SCOPE CHECKS fail=5`, explicitly `name is not defined`.
- After fix: `ENRICH SCOPE CHECKS pass` — 9/9 including real handler dispatch with `channelIdentity` + `aiWorkspace` and no `research-enrichment-failed`.
- Gates: syntax 284/0, R48 static 20/0, R49 regression 19/0.
- R49 static gate was corrected to assert `action !== 'channels-research'` and reject the old `name !==` expression.

## 5. Prevention
Keep a gate that executes real main-process source for any bug reported from the packaged UI. Stubbed IPC harnesses are useful for downstream behavior but cannot prove the IPC boundary itself works. The installed `app.asar` remains stale/user-owned; rebuild/reinstall is required to see this fix in the installed app.

---

# ROUND 50 MODEL CATALOG — working-only cleanup

## 1. Task
The user asked to inspect the shared repos, enumerate the model versions actually provided by the running Antigravity proxy, remove unavailable IDs, and add only working models.

## 2. Evidence
`node scripts/audit-antigravity-models-r50.js` probed every advertised ID directly against `/v1/chat/completions` on both saved Antigravity accounts with app-side failover disabled. Fifteen request IDs were observed cumulatively. Ten answered `OK`; five returned HTTP 404 `Requested entity was not found` on both accounts. Proxy aliases were normalized (`gemini-3.8-flash-high → gemini-3.8-flash-n`, `gemini-4-hydrogen-xhigh → gemini-4-hydrogen`). Full table: `ANTIGRAVITY_MODEL_CATALOG.md`; raw evidence: `screenshots/after/antigravity-model-audit-r50/evidence.json`.

## 3. Fix
- `src/engine/antigravityModelCatalog.js` holds the working allowlist and unavailable denylist.
- `antigravityManager.js` uses `filterWorking()` for `fetchModelIds()` and `isWorking()` in `buildModelCandidates()`; raw `/v1/models` remains available only through `fetchAdvertisedModelIds()` for audits.
- Saved settings with unavailable model IDs are sanitized back to working defaults.
- `src/app/assets/js/antigravity-models.data.js` is loaded before `antigravity.js`; the dropdown renders only working IDs and filters the live list through the same allowlist.

## 4. Proof
- Catalog gate: `AG MODEL CATALOG CHECKS pass` (10/10).
- Real Electron UI: `AG TEST BUTTON pass=8 fail=0`, including `model-dropdown-has-all-working-models — options=10` and `model-dropdown-has-no-unavailable-models — unavailable=`.
- Final full live AI run after the catalog change: `REPRO CHECKS pass=29 fail=0`.
- The deterministic capacity gate was updated to use working IDs and still passes capacity failover.

## 5. Prevention
Never add a model merely because `/v1/models` lists it. Re-run the audit, regenerate evidence, and update both catalog files together. The catalog is cumulative because the proxy's advertised list fluctuated between 12 and 15 IDs; a model is removed only if no account has ever answered `OK`.

---

# ROUND 51 — network channel creation token missing

## 1. The bug in one line
**Create channel — network only** reported `YouTube did not return a channel creation token.` for `babar200412254@gmail.com` even though the saved network session was ready; the real reason was that the Gmail already owned a YouTube channel that the app registry had never imported.

## 2. Root cause (what, where, why), in plain language
1. `createNetworkChannels()` in `src/engine/youtubeChannelManager.js` fetched `channel/get_channel_creation_form` and treated any missing `channelCreationToken` as an unexplained `no-token` failure.
2. A sanitized live diagnostic showed the target request was healthy: HTTP 200, valid JSON, 920 bytes, `authuser:'0'`, WEB client context, no challenge renderer, no error renderer, and only `responseContext`/`trackingParams`. There was no token under any key, not a parser alias problem.
3. The same session's `account/account_menu` returned `activeAccountHeaderRenderer.channelHandle = '@Babar-i6u'` and `manageAccountTitle = 'View your channel'`. YouTube already had an active channel for this Gmail.
4. The saved registry row `gmail-51a8b6f59ecf32427743` had `channels:[]`. The app interpreted stale local state as "eligible to create", while YouTube correctly omitted the creation form.
5. The UI showed only `r.error` and discarded `errorType`, so users saw a vague token message even when they clicked **Check**. No browser, Data API, OAuth client, or imported cookie file was involved.

## 3. The fix (what changed and why this approach won)
- Added `discoverExistingNetworkChannel(email, boot)` to read the active channel handle from `account/account_menu` using the same saved network session, resolve the public handle page (`https://www.youtube.com/@<handle>`), and extract the real `CHANNEL_ID` and title. It fails closed with `no-existing-channel` when no channel can be proven.
- Added `rememberDiscoveredChannel(destinationId, email, channel)` to save the discovered channel once into the exact saved Gmail row, preserving `name`, `uploads`, `info`, and `forgottenChannelIds`, refusing email/destination mismatch and deduplicating by channel ID.
- Changed `createNetworkChannels()`: when the form returns `no-token`, it reconciles the existing channel instead of calling `create_channel` or reporting failure. The response now includes `created`, `imported`, and `failed` counters; per-item results include `imported` and `alreadyExists`.
- Updated `youtube-channels.js` results to say **Imported existing channel**, show the imported handle/name, include an imported count in the banner, and turn both **Check** and legacy form-open `no-token` into an actionable "this Gmail already has a channel; click Create to import" message.
- Added a read-only `diagnoseCreationForm()` support probe that reports response shape, identity context, and sanitized renderer texts; it never returns cookies, SAPISID hashes, API keys, or token values.
- This approach wins because it does not fake creation, does not introduce a forbidden API/OAuth/browser path, and reconciles YouTube's authoritative account state with the app's stale local registry.

## 4. Theories tested
ROUND 51 recorded H88–H100 in `HYPOTHESES.md`. Confirmed: H91 (dialog shape absent), H96/H100 (Gmail already owns channel), H99 (UI masked the reason). Eliminated: H88 name/handle, H89 stale UI token, H90 token alias, H92 explicit quota message, H93 wrong authuser, H94 context/visitor mismatch, H95 soft reauth, H97 expired session, H98 non-JSON response. The two read-only investigators also ruled out UI token caching and name/handle ordering.

## 5. Fix attempts
A51-01–A51-07 are logged in `ATTEMPTS.md`. The read-only reproducer, sanitized diagnostic, alias search, and UI/cross-account theories were completed before the fix; A51-05 is the merged reconciliation fix. Reviewer pass one found four issues (raw `no-token` in Check/form-open, null `parseYtcfg()` dereference, missing mismatch guard, harness gaps); all were fixed. Follow-up review confirmed every item and found no remaining blocker.

## 6. Team used
Lead incident commander; three parallel read-only scouts for the request path, account eligibility state, and UI flow; read-only reference-code inspection of the existing network-only channel creator; one implementation pass; and two reviewer passes. All live diagnostics were first-party YouTube network calls under the saved session; no browser automation, OAuth client JSON, Data API key, cookie import, or upload mutation was used.

## 7. Proof it works
- Before fix: `electron scripts/repro-channel-creation-token-r51.js` → **3/0** with `FORM_RESULT {"ok":false,"code":"no-token","tokenLen":0,"entityKey":"missing","defaultHandle":""}`.
- Before fix diagnostic: HTTP 200, `rawBytes:920`, `isJson:true`, `tokenPaths:[]`, `hasToken:false`; menu texts included `accountName=Babar`, `manageAccountTitle=View your channel`, `channelHandle=@Babar-i6u`.
- Live after fix: `electron scripts/verify-channel-creation-reconcile-r51.js` → **5/0**. Result: `created:0`, `imported:1`, `failed:0`, channel `UCM1m2rdf3b_G7ljUwS6BPYw`, name `Babar`, handle `@babar-i6u`; `channel-saved-once` and `no-wrong-channel-imported` passed.
- Saved registry row `gmail-51a8b6f59ecf32427743` now contains exactly one channel: `UCM1m2rdf3b_G7ljUwS6BPYw`, `@babar-i6u`, URL `https://www.youtube.com/@babar-i6u`, `source:'session'`.
- Deterministic gates: actions **19/0**, channels **57/0**, connect **18/0**, syntax **290/0**. Actions gate proves no `create_channel` call on reconciliation, idempotent repeat, field preservation, no-existing-channel fail-closed, and no secret leakage in diagnostics.
- Real Electron UI gate: `qa-youtube-channels.js` **25/0**.
- Two reviewer passes: the first found four issues, all fixed; the follow-up confirmed each with file:line evidence and reported **no remaining blocker**.

## 8. Files changed
- `src/engine/youtubeChannelManager.js` — existing-channel discovery, safe registry reconciliation, no-token branch, identity mismatch guard, sanitized diagnostic and exports.
- `src/app/assets/js/youtube-channels.js` — imported result rendering, imported counter, actionable no-token messages for network Check and legacy form-open.
- New harnesses: `scripts/repro-channel-creation-token-r51.js`, `scripts/diagnose-channel-creation-form-r51.js`, `scripts/verify-channel-creation-reconcile-r51.js`.
- Updated harness: `scripts/test-youtube-network-actions.js`.
- Ledgers: `BUG_BRIEF.md`, `REPRO.md`, `HYPOTHESES.md`, `ATTEMPTS.md`, this report, workspace memory.

## 9. How to prevent it in the future
- Keep the `no-token` reconciliation regression gate: it must import the active channel once, never call `create_channel`, never touch another Gmail's row, and fail closed when no channel is discoverable.
- Keep the account-menu/handle-page proof requirement; never guess a channel ID from unrelated menu IDs or registry row counts.
- Keep the UI distinction between created, imported, and failed items; never show the raw token message for an already-existing channel.
- Keep diagnostic sanitization assertions so tokens, cookies, API keys, and SAPISID hashes cannot enter logs or evidence.
- Keep network-only constraints: no Data API key, OAuth client JSON, browser automation, cookie import, or production Studio UI mutation for channel creation.
- The fix is in workspace source; the installed `app.asar` remains stale and user-owned, so the user must rebuild/run manually to see it in the installed app.

## ROUND 52 — Create Video "all models failed" (account-level block)

**Root cause:** the Antigravity accounts were rejected by Google at the provider level, not by the app. `/v0/management/auth-files` showed both credentials `status:"error", unavailable:true` with `403 PERMISSION_DENIED / UNSUPPORTED_LOCATION` ("not currently available in your location"). A later probe returned `503 MODEL_CAPACITY_EXHAUSTED` with a 43 s retry delay. Tokens were unexpired. The working-only catalog was already applied; no model could succeed because the account was blocked.

**Fix:** (1) `classifyCredentialReason()` maps provider messages to `AG_LOCATION` / `AG_COOLDOWN` / `AG_ONBOARDING` / `AG_AUTH`; (2) `getUnavailableReason()` fails fast only when every active credential is unusable, so one healthy account among several still works; (3) `getCredentialBlockReason()` enriches the post-failure summary, so the real reason is thrown instead of generic `AG_ONBOARDING`; (4) `testAccount()` returns the real reason; (5) the planner surfaces the real reason even when the token looks connected and keeps the job local instead of saying "busy".

**Proof:** `ACCOUNT HEALTH CHECKS pass=12 fail=0`, `CREATE VIDEO BLOCKED CHECKS pass=5 fail=0`, `SYNTAX_GATE files=292 fail=0`, R48 20/0, R49 19/0, accounts UI 43/0, fallback PASS, per-account Test PASS, catalog PASS, enrich PASS. Live: `chatCompletion` now throws `AG_LOCATION` in 2,960 ms (was ~30 s of model churn); `testAccount` returns the location reason.

**External limitation:** no code can lift Google's region/capacity restriction. Use a supported network region or add an eligible Antigravity account. With more accounts, the app automatically uses any that are usable and only fails when all are blocked.

## ROUND 53 audit — 11 defects in long-script planning/prompting

| # | Bug | Cause | Fix | Verified |
|---|---|---|---|---|
| 1 | Cancel could still open Flow | `STOPPED` from `onProgress` was caught as an AI prompt failure | rethrow `STOPPED`/`HALTED` in every catch | `cancel-propagates` flowCalls=0 |
| 2 | Same-length script edit reused old prompts | checkpoint keyed by count/length/head/tail | SHA-256 of full ordered scene list | `same-length-script-edit-invalidates-cache` oldPromptKept=0 |
| 3 | Bible cache had no identity; transient failure stuck | any `subject` accepted; fallback saved | `{sig,bible}` keyed by full-script SHA-256; fallback never cached | `transient-bible-not-cached` calls=2 |
| 4 | Bible only saw first 6,000 chars | `fullScript()` truncated before excerpt | unlimited default; explicit limits at cloud callers | live bible 2,001 ms |
| 5 | Digest could drop the seam / emit `[object Object]` | naive slice; scene objects passed to stringifier | `boundedDigest()` reserves seam, extracts narration | `digest-seam-preserved` 1199 chars |
| 6 | Tail folding exceeded budget | only scene count checked | merged real cost + 1,000-char per-scene cap | `batch-budget-includes-tail` maxChars=1628 |
| 7 | Object prompts counted as valid | truthy `p.prompt` | non-empty string only; cap 6,000 | `malformed-prompt-fails-closed` |
| 8 | No-account path used narration text and opened Flow | last-resort local substitute | removed; fail closed on every path | `no-account-fails-closed` flowCalls=0 |
| 9 | Planner accepted 70% / reordered narration | word-bag coverage | exact ordered token sequence or restore source | `coverage-verbatim-and-ordered` |
| 10 | Cloud planner sent whole script per chunk | raw `script` as context | bounded `chunksDigest()` | maxContext=998 of 78,092 |
| 11 | Mixed-source bible used AI subset only | `makeAiImages` only received `aiScenes` | `extra.allScenes` for context; Flow still AI-only | `mixed-source-uses-whole-video-context` |

**Final verification:** context 18/0; audit 11/0; account health 13/0; blocked Create Video 5/0; planner 18/0; Antigravity fallback PASS; syntax 299/0. Live: 2 accounts online, bible 2,001 ms (2 characters, 8 beats), 24/24 unique prompts in 6,607 ms, Flow failures 0, no browser opened.

## ROUND 53 audit pass 2 — 12 more defects

| # | Bug | Cause | Fix | Proof |
|---|---|---|---|---|
| 1 | `ReferenceError: shouldAbort is not defined` | used in `buildStoryboard` but never passed/destructured | pass it from `prepareStoryboard`, destructure it | `should-abort-wired` |
| 2 | Pause lost voice/image paths | `state.liveScenes` captured before pacing/templates cloned scenes | re-point after template resolution | `checkpoint-live-scenes-final` clones=true |
| 3 | Cloud planner saw the NEXT chunk as “before” | `chunksDigest(chunks, i+2)` | `chunksDigest(chunks, i)` | selfLeak=0 |
| 4 | Blocked account could leak to cloud | cloud gate used health-aware account check | require `!agPromptError` and no saved token | `blocked-never-cloud` cloudCalls=0 |
| 5 | Progress hit ~90% before images, then froze | prompts and images shared `part.ai` | split `part.prompt` 10% / `part.ai` 90%; count only written prompts | prompt+image phases, monotonic |
| 6 | Short/blank prompts passed fail-closed | only non-empty string checked | >=40 chars, placeholder rejection, clean-prompt check before Flow | malformed gate |
| 7 | 16:9 prompts reused for 9:16 | checkpoint ignored aspect/style | v3 signature includes aspect, preset, shot, style | `aspect-change-invalidates-checkpoint` |
| 8 | “What comes after” quoted the ending as “before” | reused backward digest seam | `scenesAheadDigest` uses next-line seam | `ahead-digest-labels-next-line` |
| 9 | One late account error discarded earlier AI plans | planner returned whole-script local split | merge successful chunks, split only failures | `partial-planner-keeps-ai-chunk` |
| 10 | Cloud prompts not checkpointed, no progress | save/progress only in AG path | save after every cloud batch + prompt progress | `cloud-prompts-checkpointed` |
| 11 | Batch budget ignored template/cue text | cost counted narration only | include `shot_direction` + motion cue | `batch-budget-includes-template-text` max 3,807 |
| 12 | Bible object fields became `[object Object]` | `String(object)` | accept `{name,cue}` / `{text,beat}` | `bible-object-fields` |

**Final matrix:** context 18/0; audit 21/0; account health 13/0; blocked Create Video 5/0; planner 18/0; fallback PASS; per-account Test PASS; local-only PASS; syntax 299/0. Live: 2 accounts, bible 2,151 ms, 24/24 unique prompts in 6,918 ms, Flow failures 0.

## ROUND 54 — Groq caption HTTP 429 storm

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `SttAligner.alignScenes()` attempted Groq word timing once for every untimed scene (two workers). After one HTTP 429 during the master/global pass, each scene retried the same limited key with a 2-second backoff, producing the repeated `[SttAligner] Groq transcription failed, using whisper.cpp: Groq request failed (HTTP 429)` lines. The renderer still finished with local timing, but the job wasted time and kept hammering Groq.
- **Why the reference app does not do this:** `a-b-v4` builds captions from one merged narration file, transcribes it once (or in bounded ≤1-hour chunks), writes `.srt` + `.words.json`, reuses a cached SRT when words-per-line/language match, uses bounded paced retries, and on failure builds a narration-text SRT locally. It never fans a single caption request out to every scene.
- **Fix:** `src/engine/groqCaptionEngine.js` now owns a process-wide 429 cooldown: 60 seconds by default, `Retry-After` respected, capped at 120 seconds. A 429 produces typed `GROQ_RATE_LIMITED` and is not retried; transient errors still get one paced retry after 2 seconds. `src/engine/sttAligner.js` checks the shared cooldown before every Groq call, returns null quietly during cooldown, and lets `alignScenes()` go straight to bundled whisper / estimated timeline.
- **Verification:** `test-round29-groq-captions.js` 41/0 (new gates: one request on 429, cooldown active, follow-up engine/Groq/scene calls send zero Groq requests, all five scenes use local timing, Groq recovers after reset). Long-script gates 18/0 and 21/0 unchanged; syntax gate 299/0.

## ROUND 55 — Hybrid caption flow finalized

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** after an edited narration, `alignScenes()` skipped the scene because old `wordTimestamps` still made it look timed. The cache signature changed, but no scene entered `todo`, so a new Groq pass was never requested and the old words stayed on the changed line.
- **Fix:** `captionSignature()` now fingerprints the whole ordered scene list (text, duration, audio file, voice engine, language) and every applied pass stores `scene.captionWordsKey`. A changed scene invalidates the whole merged batch. Verified by `hybrid cache: edited narration invalidates the cache`.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** narration-text pacing was cached as final. When Groq recovered from a 429, the provisional text words remained because the text-timed scenes were filtered out before the health check.
- **Fix:** `alignScenes()` re-opens text-sourced scenes when `groqUsable()` becomes true, skips the text cache in that state, and replaces the provisional words with one merged Groq pass. Verified by `hybrid upgrade: recovered Groq replaces provisional text timing`.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** two regression assertions were stale, not product defects: the MrBeast style intentionally renders uppercase ASS text, and the old contract expected failure when whisper.cpp was absent while the approved hybrid design now uses narration-text pacing.
- **Fix:** harness checks now compare ASS case-insensitively and assert the narration-pacing fallback plus trusted `'text'` rendering in `subtitleGenerator.js`. Verified by `hybrid Groq: VidPulse ASS styling still uses the mapped words`, `hybrid fallback: text-paced captions still render in ASS`, and `fallback: untimed scenes use narration pacing when whisper.cpp is absent`.

### ROUND 55 audit pass — 3 more bugs found and fixed

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `saveCaptionCache()` wrote `scenes` as arrays of word objects, but the cache-hit path read `cached.scenes.map(s => s.words)`. On a real resume from `project.json`, every entry was `undefined`, so no words were restored and the job silently re-ran Groq/Whisper — the exact request storm the cache was meant to prevent.
- **Fix:** the cache-hit path now passes `cached.scenes` directly to `applyCaptionWords()`. The harness clears all in-memory timings before a resume, so it now exercises a genuine disk restore.
- **Verified:** `hybrid cache: resume restores words from disk` with zero Groq/local calls and identical restored words.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `buildCaptionAudio()` ran outside the fallback `try`. A failed ffmpeg concat (bad/truncated scene MP3 or timeout) threw out of `alignScenes()`; `localPipelineWorker` only logged the error, leaving scenes without `wordTimesSource='text'` and skipping narration pacing.
- **Fix:** the merge is now inside the guarded block. A merge failure logs once and takes the same narration-pacing fallback as missing audio. `STOPPED`/`HALTED` still propagate, and `master.cleanup` remains in `finally`.
- **Verified:** `hybrid fallback: concat failure uses narration pacing with no Groq request`.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** documentation and a source comment contradicted the code: ROUND 54 notes claimed 2s/4s retries or two retries, while the engine has one 2s retry; `subtitleGenerator.wordTimeline()` still said stored estimates were never trusted after `'text'` pacing became trusted.
- **Fix:** corrected `BUG_REPORT.md`, `CHANGES.md` and the `subtitleGenerator.js` comment. The concat-list apostrophe escape reported by the reviewer was checked and kept: `'\''` is the documented ffmpeg concat-demuxer escape and is correct.
- **Verified:** grep of retry wording and comments; caption harness still passes with the updated files.

**Implemented hybrid contract:** healthy Groq → one merged request for all scenes needing word timing (bounded ≤1h chunks inside the engine); Groq auth/rate-limit/network failure → no per-scene Groq fan-out, one local whisper pass; whisper unavailable/failed → narration-text pacing; cache reused for identical ordered scene batches; `STOPPED`/`HALTED` propagate; VidPulse ASS styling and desktop preview unchanged. Auth disable is cleared only on Groq key save/clear or a successful key test.

**Final verification:** `test-round29-groq-captions.js` **61/0**; syntax **295/0**; long-script context **18/0**; long-script audit **21/0**; account health **13/0**; blocked Create Video **5/0**; planner prompts **18/0**; Antigravity fallback PASS; per-account Test PASS; local-only PASS.

## ROUND 59 — reference Autopilot "1. Research" port (research-only)

Scope: the whole Research phase from `a-b-v4` was copied into the live Research stage (`ap-home.js` → `secResearch`, via Saved channels → View → 1. Research). No transcript, settings, video-ideas, IPC, or schema change was made by this work. Nine bugs were found in the edits and harnesses; all were fixed and re-verified.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `r59Fold()` called `esc()` internally but never received it as a parameter.
- **Effect:** the Research stage threw `ReferenceError: esc is not defined` on render, so the newly ported phase could not open at all.
- **Fix:** changed the signature to `r59Fold(esc, key, title, body, count)` and updated all three call sites.
- **Verified:** jsdom render of the live Research stage; R59 parity **78/78**.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the parity gate for null metrics searched the engine source for `views === null`, but the ranking comparator actually uses `av === null` / `bv === null`.
- **Effect:** the gate could pass even if null metrics were coerced to zero or sorted incorrectly.
- **Fix:** assertion now checks the real comparator literals.
- **Verified:** R59 parity **78/78**; `engine: null metrics preserved`.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the SVG escaping assertion checked `svgHeatmap`, whose tooltip contains no video title.
- **Effect:** no actual label escaping was proven; a broken `svgBars` would still pass.
- **Fix:** assertion now feeds a hostile label and note through `svgBars` and asserts `&lt;img`.
- **Verified:** R59 parity **78/78**; hostile render check also passes.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `ui: reference actions delegated` expected a literal `data-ap2-action="home-research-slot-csv"` string.
- **Effect:** false negative — the `button()` helper emits that attribute at runtime.
- **Fix:** verify the helper call plus absence of inline `onclick` in Research markup.
- **Verified:** R59 parity **78/78**.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `.ahr-cockpit` was used in Research markup but had no scoped CSS rule.
- **Effect:** the Upload Intelligence Cockpit lost its grid and min-width layout.
- **Fix:** added `.ahr-cockpit { display: grid; gap: 6px; min-width: 0; }` to the scoped `.ahr-*` block.
- **Verified:** CSS scope gate; R59 parity **78/78**.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** two R48 harness regexes were stale relative to current `main.js`.
- **Effect:** a correct implementation failed the gate (`main-awaits-data-api-enrichment`, `cached-research-not-broken`).
- **Fix:** regexes now match `fetchResearchContext(source, apiKey, videoLimit)` and `sourcePayload.force !== true && (found.research || []).length`.
- **Verified:** R48 channel analysis **PASS 20 / FAIL 0**.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the R50 harness evaluated real `autopilotEnrichResearch()` source but omitted its real helper block and stubbed only `fetchResearchContextWithTranscripts`.
- **Effect:** `clampInt is not defined` escaped to the IPC boundary as `research-enrichment-failed`; 7 checks failed while the product code was fine.
- **Fix:** harness now evaluates the real `AUTOPILOT_STAGES`→helper block from `main.js` and stubs both `fetchResearchContext` and `fetchTranscriptsWithYtDlp`.
- **Verified:** R50 enrich scope **9/9 PASS**, including `real-ipc-handler-dispatches-research`.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `r59ResearchBody()` built a full CSV export matrix on every Research render but never used it.
- **Effect:** wasted work on every render — all videos walked and every URL parsed for discarded rows.
- **Fix:** removed the dead block; export rows are built on demand in `home-research-export`.
- **Verified:** new non-vacuous `render: no dead CSV build` gate; R59 parity **78/78**.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the newly added hostile-render check declared `const hostile`, colliding with an existing variable in the same harness scope.
- **Effect:** the harness itself failed to load with `SyntaxError: Identifier 'hostile' has already been declared`.
- **Fix:** renamed the new local to `hostileText`.
- **Verified:** hostile `<script>`/`<img onerror>` snapshot text stays escaped in rendered HTML; R59 parity **78/78**.

**Final verification:** R59 research parity **78/78**; R48 channel analysis **20/0**; R50 enrich scope **9/9**; R48 research errors **11/0**; one-click **27/0**; R55 control room **113/0**; R56 static **26/26**; every edited JS file parses. The global syntax gate still reports one unrelated pre-existing scratch fragment (`.zwork/new_antigravity_render.snippet.js`), which is not part of this work. Three reviewer agents hit 429 credit exhaustion, so the A–Z review was completed locally via baseline diff scoping, source and behavior checks, adversarial insight fuzzing, hostile jsdom render, CSS scope audit, and the full regression matrix. No build, install, publish, credentials, cookies, OAuth, or reference-workspace write; `SCHEMA_VERSION` remains 1.

## R60 — Transcripts Intelligence workspace (reference tab-2 parity, research untouched)

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `TI.summary()` keyed `metricsByVideo` only by raw YouTube id; cards carry the local `tr-...` entry id.
- **Effect:** row lookups by entry id missed, so card metrics fell back to zeroed values.
- **Fix:** store metrics under raw id, `tr-` id and `videoId` together.
- **Verified:** jsdom metrics-map assertions + smoke suite **33/0**.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `Select top 3` sent raw video ids to `transcripts-select`, whose engine whitelist only accepts `channel.transcripts[].id`.
- **Effect:** every top-3 selection was silently discarded by the engine.
- **Fix:** send `r.id` (`tr-...`) and assert in the harness that all submitted ids carry that prefix.
- **Verified:** jsdom action-payload gate **57/57**.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `Exclude from analysis` rebuilt the full selection set but always called the engine with `use:true`.
- **Effect:** the engine only adds with `use:true`, so exclusion never removed anything.
- **Fix:** send only the affected id with the real `use` flag; harness mirrors engine add/delete semantics.
- **Verified:** harness proves `use:false` with one id and that the selection is actually removed.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** rate-limited transcripts displayed the generic `Unavailable` chip while a dedicated `Rate limited` filter existed.
- **Effect:** misleading status and a filter that showed rows labelled something else.
- **Fix:** add an explicit `rate-limited` status chip.
- **Verified:** real-Electron screenshot `transcripts_rate_limited.png` plus 2 product gates.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** non-ready cards rendered all twelve metric badges with zeroed values.
- **Effect:** failed/rate-limited captions looked like measured data (e.g. "0 words", "needs a stronger hook").
- **Fix:** mirror `apTranscriptCards`: ready rows get metrics, non-ready rows get source + failure reason only; repeated-runs badge only when non-zero.
- **Verified:** jsdom hostile-data assertions and real-Electron rate-limited screenshot.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** compare used absolute WPM/words deltas and computed repeated 8-word runs as an intersection of per-text repeats.
- **Effect:** differed from reference `apV43CompareHtml` (signed deltas, runs counted on concatenated text).
- **Fix:** signed `A - B` deltas and `repeatedRuns(a + ' ' + b, 8).length`.
- **Verified:** smoke signed-delta gate and real-Electron compare panel showing 90% / +18 / 8 runs.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `All .txt` exported the unfiltered channel list; per-card `.txt` omitted the reference title/source/status header.
- **Effect:** filtered exports leaked unrelated transcripts and files were not self-describing.
- **Fix:** bundle uses current `trCompute().rows`; single download writes the reference header shape.
- **Verified:** Blob-capture harness assertions for both paths.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** Electron QA harness created a `BrowserWindow` before `app.whenReady()` and seeded state into a `getState()` clone.
- **Effect:** harness crashed on boot, then rendered 0 transcripts and reported 18 false failures.
- **Fix:** await `app.whenReady()`; seed the cloned state object, persist it, reload engine/store from that file.
- **Verified:** real-Electron QA **28/28**, zero console errors.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** QA harness expected the original word counts/sort order after changing expectations, omitted the `helpers.state()` stub, and captured mobile shots scrolled to the page top.
- **Effect:** false failures and mobile evidence that did not show the transcripts stage.
- **Fix:** corrected expectations, added the state stub, scroll the section into view before each capture.
- **Verified:** screenshots at 1440/768/375 show the workspace; `evidence.json` pass=28, fail=0.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the `ap-home.js` fallback (used when `transcript-intelligence.js` is missing) kept the raw status string `rate_limited`, while the filter chip uses canonical `rate-limited`.
- **Effect:** with the helper module absent, the Rate limited filter showed zero rows even though rate-limited transcripts existed.
- **Fix:** canonicalise fallback statuses to the same taxonomy as `TranscriptIntelligence.stateOf`.
- **Verified:** jsdom fallback path renders the correct chip and the filter returns exactly one row.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `trCompareHtml()` only computed results when `TranscriptIntelligence` was present; with the module absent, selecting two transcripts left the permanent "Pick two ready transcripts" message.
- **Effect:** the compare control was dead in the fallback path it was meant to protect.
- **Fix:** added bounded local `trFallbackCompare()` (shared vocabulary, signed WPM/words delta, repeated 8-word runs), used only when the module is missing.
- **Verified:** jsdom fallback path now produces all four compare statistics with no runtime errors.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** compare-two options used the raw `status === 'ready'` test while cards/KPIs canonicalise `complete` and `ok` as ready.
- **Effect:** a row shown as Ready could not be picked for comparison.
- **Fix:** compare options now use the shared canonical status helper.
- **Verified:** jsdom fixture with `status: 'complete'` appears in compare options; harness **64/64**.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the non-ready card button said "Retry this one" but the only available engine action refreshes all channel research.
- **Effect:** the label promised a per-caption retry that cannot happen.
- **Fix:** renamed the control to "Retry research", matching the research-only backend action.
- **Verified:** jsdom asserts the truthful label; harness **64/64**.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `TI.compare()` returned `wpmDelta` with one decimal place, while reference `apV43CompareHtml()` rounds the WPM delta to a whole number.
- **Effect:** the compare panel could show values such as `5.1` where the reference shows `5`, breaking numeric parity with the source project.
- **Fix:** changed `transcript-intelligence.js` to `wpmDelta: Math.round(wpmA - wpmB)`.
- **Verified:** direct jsdom assertion calls `TI.compare()` with 60s vs 70s durations and requires an integer; rendered compare-panel WPM delta also has no decimal.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the no-module fallback comparator `trFallbackCompare()` had the same decimal WPM-delta mismatch in `ap-home.js`.
- **Effect:** with `transcript-intelligence.js` absent, the fallback compare panel still diverged from the reference numeric format.
- **Fix:** changed fallback to `wpmDelta: Math.round(wpm(a, wa) - wpm(b, wb))`.
- **Verified:** strengthened jsdom fallback fixture uses 60s vs 70s durations and asserts the rendered WPM delta is a whole number; fallback path still has zero runtime errors.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** with `transcript-intelligence.js` absent, fallback KPI cards hard-coded `Median WPM`, `Hooks that work` and `Hook diversity` to zero.
- **Effect:** the fallback showed ready transcripts with real WPM/hook badges while the summary panel falsely claimed no measured pace or hooks.
- **Fix:** compute fallback KPIs from the same fallback rows used by the cards, including median WPM, hook count and unique first-three-word hook diversity.
- **Verified:** jsdom fallback fixture now asserts `Median WPM 33.5`, `Hooks that work 2` and `Hook diversity 1`.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `trFallbackMetrics()` left `longestSentence`, `fillers`, `openLoops`, `pacingThirds`, `repeatedRuns` and the `>18-word` hook rule at placeholders despite displaying their badges.
- **Effect:** ready cards in fallback mode showed false values such as `longest 0`, `0 fillers` and `0 open loops`.
- **Fix:** mirror `insight_metrics.py` in the fallback: sentence lengths, thirds, hook window, question rate, fillers, open loops, repeated 6-grams and full hook verdict.
- **Verified:** jsdom asserts the fallback card reports a non-zero longest sentence, filler count and open-loop count.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the fallback Report CSV path emitted a bare headerless comma list with no quoting and no computed metrics.
- **Effect:** the file was not a usable report and titles containing commas or quotes corrupted the columns.
- **Fix:** added `trFallbackCsv()` with the same 17-column header and RFC-4180 quoting as `TI.reportCsv()`, sourced from computed fallback metrics.
- **Verified:** jsdom asserts the exact header prefix and that `Fallback, "A"` is quoted as `"Fallback, ""A"""`.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `trCopy()` only tried the legacy `execCommand` fallback after `navigator.clipboard.writeText()` rejected; when the Clipboard API was absent it immediately failed.
- **Effect:** the Transcript `Copy` button was dead in browsers or contexts without Clipboard API support.
- **Fix:** extract `trLegacyCopy()` and use it whenever the Clipboard API is missing, unavailable or rejects; empty text now reports `Nothing to copy`.
- **Verified:** jsdom removes `navigator.clipboard`, stubs `execCommand` and asserts the success toast.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the compare panel looked up research durations only via `videoId`/`video_id`, so a transcript saved with only its raw YouTube `id` found no duration and showed `WPM delta 0`.
- **Effect:** valid transcripts with raw-id-only storage silently lost the WPM comparison.
- **Fix:** resolve both selected transcripts through `TranscriptIntelligence.videoIdOf()` with a local `tr-` strip fallback before reading `duration_seconds`/`durationSeconds`.
- **Verified:** jsdom fixture with one `id`-only transcript and one `tr-` transcript now asserts `WPM delta 5`.

**R60 final verification:** Transcript Intelligence jsdom **74/74** including hostile-data, no-module fallback, canonical status, truthful-action-label, whole-number WPM-delta, computed fallback KPI/metrics/CSV, legacy-copy and raw-id-compare paths; adversarial audit probe **26/0**; full status-taxonomy matrix **9/0**; real-Electron QA **28/28** with zero console errors; R59 research parity **78/78**; R55 control room **113/0**; R56 static **26/26**; R48 research errors **11/0**; syntax gate **387 files / 0 failures** (latest observed count; concurrent workspace files can change it); `node --check` clean on both edited JS files. Inherited stale failures in `test-autopilot-ui.js` (18 retired 14-tab assertions) and `test-autopilot-flow.js` (Electron-only script run under plain Node) are pre-existing and untouched. Two teammate agents and two fresh reviewers were blocked by 429 credit exhaustion, so all implementation and the A–Z audit were completed locally. Research code/UI was not edited. No build, install, publish, credentials, cookies, OAuth, or reference-workspace write; `SCHEMA_VERSION` remains 1.

## ROUND 59 — Metadata stage parity (Metadata only)

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** stage `6. Metadata` rendered only a thin read-only summary; the real `AP2.metadata` command center was unreachable.
- **Fix:** the stage now renders/binds `AP2.metadata` with channel-scoped helpers and keeps the old summary as a fallback.
- **Verified:** harness `m-stage-render`/`m-stage-bind`; real-Electron visual probe asserted the command center at 1440/768/375.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the Metadata section lacked `data-channel`, so a refresh could bind stale/default channel actions.
- **Fix:** added `data-channel` and channel resolution in `bind()`.
- **Verified:** `m-stage-data-channel` and the scoped render probe.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** no home-view CSS existed for the `.ar-*` Metadata classes, so the ported panel had no usable layout or wrapping in the saved-channel detail page.
- **Fix:** added a `#ap2-root .ah-sec-metadata`-scoped layout block and a 560px stacking fallback.
- **Verified:** `m-css-scope`, balanced braces, desktop/tablet/mobile screenshots with no Metadata-stage overflow.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** shared `.ux-input-wide` was capped at 320px and `.ux-prompt` was a flex box, so long prompt text was squeezed and could not scroll or wrap normally.
- **Fix:** lifted the cap inside the stage and reset the prompt textarea to `display:block` with `resize:vertical`.
- **Verified:** inspected desktop and mobile Metadata screenshots: full-width prompt and no clipped controls.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** regeneration replaced `channel.metadata` wholesale and erased the saved prompt, tags, rules, generated result and one-off brief.
- **Fix:** added `mergeGeneratedMetadata()` for both AI and deterministic branches.
- **Verified:** `m-engine-merge`; R56 26/26 and R55 113/0 unchanged.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `normalizeMetadata()` dropped AI-returned additive metadata fields.
- **Fix:** bounded additive preservation with original validation thresholds unchanged.
- **Verified:** VM test of the extracted real function (`m-normalize-additive`).

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the saved metadata prompt never reached the AI despite the UI claiming it did.
- **Fix:** bounded `context.metadataBrief` bridge in `main.js`, carried into evidence and applied only to the metadata AI stage.
- **Verified:** `m-main-brief` plus source review of `metadataBriefFrom()`, `buildEvidence()` and the metadata-only instruction.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the one-off card saved a brief but ran the full channel Analyze chain; no one-video metadata generator existed.
- **Fix:** added `generateCustomMetadata()`, a real `metadata-oneoff` action, a dedicated handler and a saved result card with Copy all metadata.
- **Verified:** harness checks for export, prompt contract, action wiring and result card; stubbed generator success (`tags=16`, `desc=620`) plus four typed failure paths.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `generateCustomMetadata()` was initially missing from `module.exports`, which would have crashed the new one-off action.
- **Fix:** exported the function.
- **Verified:** `m-engine-custom-export` and stubbed call.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** required placeholders were accepted when pasted into Tags or Formatting rules, where runtime replacement cannot see them.
- **Fix:** required checks now examine the description prompt only.
- **Verified:** VM test `m-validate-required-in-desc` and source check of `metadata-save`.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** after that fix, unknown placeholders in Tags or Formatting rules were silently ignored.
- **Fix:** unknown-placeholder scanning now uses the combined prompt/tags/rules text.
- **Verified:** negative control 22 pass / 1 fail, then `m-validate-unknown-in-tags` passing with 25 pass / 0 fail overall.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `metadata-save-result` wrote only `metadata.generated`; top-level title/description/tags stayed stale for stage 6 and video creation.
- **Fix:** mirrored the edited result to top-level fields as well.
- **Verified:** `m-panel-save-result` and real-Electron render.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `metadata-generate` re-rendered before saving the prompt, so cached state could overwrite the user's edits.
- **Fix:** capture the patch first, then set busy state and save.
- **Verified:** `node --check` and `m-panel-generate-order`.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** panel toasts bypassed object-shaped `helpers.toast` and vanished when no global `window.Toast` existed.
- **Fix:** `toast()` now calls `helpers.toast[kind]` when available.
- **Verified:** `m-panel-toast-object`; R55/R56 harnesses unchanged.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** hand-edited Metadata results could persist more than 15 tags even though validation said "Trim the tag list to 15 or fewer" and both generator and normalizer cap tags at 15.
- **Fix:** `tagList(v, limit)` now caps at the save boundary and `tooManyTags()` blocks 16+ tags in both `metadata-save` and `metadata-save-result`.
- **Verified:** `m-panel-tag-cap-source` and VM test `m-panel-tag-cap-behavior` (16 tags → capped to 15, overflow detected); Metadata harness 29/0.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** `metadata-generate`, `metadata-oneoff` and `metadata-save-result` called `metadata-save` directly with `patch()`, bypassing the required-placeholder and 15-tag checks used by Save template. A prompt missing `{VIDEO_TITLE}`/`{VIDEO_SUMMARY}` or 16+ advanced tags could be saved silently.
- **Fix:** added shared `blockInvalidSave()` for Save template and Regenerate, plus a channel-scoped `savePayload()` for all direct save paths.
- **Verified:** `m-panel-shared-save-validation` static and VM checks; Metadata harness 32/0.

[x] **bug found → issue explained → fixed → verified working**

- **Issue:** the first validation fix over-validated one-off and edited-result saves, blocking valid custom-video metadata because of unrelated unsaved template prompt or advanced tag fields.
- **Fix:** Save result now persists only `title`/`description`/`tags`/`generated`; one-off persists only `{oneOff: brief}`; both use `savePayload()` while result tags stay capped at 15.
- **Verified:** corrected harness check asserts the exact split; 32/0 and `node --check` clean.
[x] **bug found → issue explained → fixed → verified working**

- **Issue:** re-analyzing an already-saved channel from the Home Analyze tab sent only `source`, so `main.js` could not find the saved row and never copied `context.metadataBrief` into the AI workspace; the saved metadata prompt was ignored on that path while Control Room and saved-card regeneration applied it.
- **Fix:** added canonical `metadataSourceKey()` matching and expanded the brief lookup to saved rows and children by channel identity id, handle, URL/handle form, or source key.
- **Verified:** `m-main-analyze-brief-lookup`, `m-main-source-key-source`, VM `m-main-source-key-behavior`; Metadata harness 32/0.
**Metadata final verification:** Metadata harness **32/0**; syntax final run reported in `ROUND59_METADATA_BUGS.md`; R56 **26/26**; R55 **113/0**; R59 Video ideas **30/0**; R48 Analyze **24/0** with metadata stage complete and result persisted; R49 AI workspace **24/0** with the saved brief isolated to the metadata stage; real-Electron visual probe **21 shots**, EXIT=0, no stage failure (only the pre-existing `home-saved@mobile` clip). This wave found and fixed BUG-926/927/931 plus three harness/evidence defects. Full detail in `ROUND59_METADATA_BUGS.md`. Research, transcripts and settings were not edited by this team. No build, install, publish, credentials, cookies, OAuth or reference-workspace write; `SCHEMA_VERSION` remains 1.

## ROUND 61 — Thumbnail Template stage port

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `cleanShelf()` defaulted a missing `enabled` to `false`, disabling imported shelf rows against reference semantics.
- **Fix:** missing `enabled` now defaults to `true`.
- **Verified:** TTI contract 122/122, including `cleanShelf-defaults`.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `cleanShelf()` normalized a missing history `approved` flag to `''`, breaking idempotent JSON round-trips.
- **Fix:** missing flag is preserved as `null`.
- **Verified:** `cleanShelf-idempotent-deterministic` passes.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `chip(esc(kindLabel))` passed a string as the escaper, crashing stage 7 on render.
- **Fix:** changed to `chip(esc, kindLabel)`.
- **Verified:** jsdom and real-Electron renders with zero console errors.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** removing the static summary also removed observed-pattern rendering, so hostile input was only escaped once.
- **Fix:** escaped observed-pattern chips added to the prompt card.
- **Verified:** `escapes-list-and-variant` passes with at least three escaped instances.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `statusOf()` read snake_case keys while VidPulse stores `thumbnailTemplateId`, so approved templates showed "Not generated".
- **Fix:** camelCase alias probe and shelf-aware fallback added.
- **Verified:** seeded approved channel shows the correct status in the real renderer.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** TTI `cleanShelf()` dropped `approved` and per-variant `template`, wiping approval state on every render.
- **Fix:** `ttShelf()` carries both fields back after cleaning.
- **Verified:** approve/persistence regression check passes.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** prompt and custom-input edits re-rendered on every keystroke, losing focus and caret.
- **Fix:** local bind listeners update state and the character counter in place.
- **Verified:** real-Electron typing probe keeps the active input and updates the counter.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `channels-update` rejected thumbnail fields and `Store.load()` dropped them on reload.
- **Fix:** bounded sanitizers and five additive allowed keys added; `SCHEMA_VERSION` unchanged.
- **Verified:** engine round-trip and real renderer persistence checks pass.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** test/custom cards selected the oldest matching task, showing stale messages and cancelling the wrong handoff.
- **Fix:** both cards now select the last matching task.
- **Verified:** three new latest-task regression checks pass.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** approving a shelf variant only set a flag and never created a real template or set `thumbnailTemplateId`.
- **Fix:** approval now creates a reusable template row and persists shelf, id, and template together.
- **Verified:** `approve-creates-template` regression check passes.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** stale channel ids fell back to the currently selected channel for thumbnail writes.
- **Fix:** `ttResolveChannel()` resolves only the requested channel and callers bail on unknown ids.
- **Verified:** `stale-channel-writes-blocked` passes with zero recorded actions.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** nested `thumbnails.autoThumbnailTest=false` rendered OFF but saved ON.
- **Fix:** render and save now share `ttAutoEnabled()`.
- **Verified:** `nested-auto-false-saves-off` passes.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** hard-coded transcript hash sentinels failed after another agent legitimately updated that file.
- **Fix:** sentinels updated to the current verified hash; no transcript file was reverted or edited.
- **Verified:** thumbnail harnesses green; transcript gate 74/74.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** visual harness clicked a variant control that only exists after opening the shelf row.
- **Fix:** harness opens the row first.
- **Verified:** real-Electron QA 23/23.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** transient toasts covered the mobile stage in screenshots.
- **Fix:** harness clears `.toast-container` before capture.
- **Verified:** refreshed screenshots show all six cards cleanly.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `all-thumbnail-actions-dispatch` used try/catch around async calls, so rejected actions passed vacuously.
- **Fix:** all calls are awaited inside an async finisher.
- **Verified:** UI QA 46/46 with genuine rejection capture.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `renderedPrompt-missing-values-safe` accepted `undefined`, so a throwing implementation passed.
- **Fix:** strict string assertion only.
- **Verified:** TTI contract 122/122.

**ROUND 61 final verification:** TTI contract **122/122**; UI QA **46/46**; real-Electron visual QA **23/23** with 0 console errors; syntax **390 files / 0 fail**; R55 **113/0**; R56 **26/26**; Transcript Intelligence **74/74**; Research parity **78/78**; Video ideas **30/0**. Research, Transcript and Video Ideas code was not edited by this workstream. No build, install, publish, credentials, cookies, OAuth or reference-workspace write; `SCHEMA_VERSION` remains 1.

## ROUND 62 — Settings stage bug closure

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-941 — Prompts Studio wrote prompts to a settings map the live generators never read.
- **Issue:** a "saved" prompt never reached generation.
- **Fix:** prompt reads and writes now use `channel.prompts` through the existing `channels-update` allow-list, including reset and bundle import.
- **Verified:** no stale prompt reads remain; Settings harness 99/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-942 — the Settings module attached its API to `globalThis` only.
- **Issue:** browser-like VM hosts with a distinct `window` could not reach `window.AP2.settingsStage`.
- **Fix:** UMD root now prefers real `window`, falling back to `globalThis`.
- **Verified:** harness `global-window.AP2.settingsStage` and CommonJS require checks pass.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-943 — `freshnessRows()` only accepted full app state.
- **Issue:** plain `{rows:[...]}` / array diagnostics input returned zero rows.
- **Fix:** added a bounded dual-shape normalizer that keeps `stale` and numeric columns.
- **Verified:** `freshness-rows-safe` and `freshness-stale-logic` pass.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-944 — the Settings QA harness had seven false assertions.
- **Issue:** they blocked valid code and could mask real failures (escaped HTML treated as a live `onerror`, reference build wording, incomplete stage stub, global writes, mtime attribution, syntax timeout).
- **Fix:** assertions now check raw tags, accept the reference wording, use a realistic stage stub, allow global prompt/change-log writes, verify protected files by hash, and allow the full syntax gate enough time.
- **Verified:** Settings harness **92 pass / 0 fail**, full syntax gate **390 files / 0 fail**.

**ROUND 62 interim verification:** Settings harness **99/0**; R55 **113/0**; R56 **26/26**; Research parity **78/78**; Transcript Intelligence **74/74**; Settings accounts **43/0**; syntax **396/0**. Protected research/transcript files remain byte-identical.


[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-945 — Settings writes used the wrong `settings-update` payload shape.
- **Issue:** writes sent `{settings:…}` instead of `{patch:{settings:…}}`; `autopilotEngine` reads `payload.patch`, so every settings write returned success but persisted nothing.
- **Fix:** `settingsPatch`, `settingsPatchAll` and all direct writes now emit the engine payload wrapper; harness asserts every `settings-update` payload has `payload.patch.settings`
- **Verified:** Settings harness 99/0 with genuine action capture.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-946 — "Read a file back" replaced the whole `state.settings` object.
- **Issue:** imported settings could wipe unrelated channel prompts and saved sets.
- **Fix:** bounded keys are merged into existing settings; reset-all remains an explicit whole-map operation
- **Verified:** care-import merge path exercised by harness; Settings harness 99/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-947 — QA scope gate used the wrong reference path and stale protected hashes.
- **Issue:** `REF_ROOT` pointed at a non-existent D: workspace and another agent legitimately changed `autopilot-home.css`, causing false failures.
- **Fix:** reference path/mtimes updated and protected files verified by current hashes without reverting concurrent edits
- **Verified:** scope gates pass; research/transcript modules byte-identical.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-948 — QA fixtures used reference snake_case fields.
- **Issue:** live state uses camelCase, so test-limit, build-mode, week-plan and dubbing paths were never exercised with real data.
- **Fix:** fixtures now match live channel state and dubbing helpers accept both shapes
- **Verified:** Settings harness 99/0 on live-shaped state.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-949 — QA harness dispatched only click events.
- **Issue:** prompt blur and change listeners could be broken without any assertion failing.
- **Fix:** added typed blur/change dispatch checks for prompt save, visual mode, build mode and weekly refresh
- **Verified:** `typed-blur-and-change-dispatch` and `typed-actions-are-channel-scoped` pass.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-950 — prompt tabs, quick-length choices, the avatar-copy label and dubbing save debounce were incomplete.
- **Issue:** assistive tech could not see active choices and a burst of ticks caused repeated writes.
- **Fix:** added `aria-pressed`, an accessible select label, and a 250 ms debounce while preserving reference auto-save behavior
- **Verified:** markup assertions and Settings harness 99/0.

**ROUND 62 final verification:** Settings harness **99/0**; R55 **113/0**; R56 **26/26**; Research parity **78/78**; Transcript Intelligence **74/74**; Settings accounts **43/0**; syntax **396 files / 0 fail**. Protected research/transcript modules remain byte-identical. No research or transcript code was edited.

# R63 — Left-sidebar Analytics full A–Z bug hunt

## 1. The bug in one line
The sidebar Analytics dashboard displayed wrong counts (history jobs always `0`, private uploads as "Published") and could sit on a spinner or show silently zeroed statistics when its IPC reads failed.

## 2. Root cause (what, where, why)
- `channel-analytics.js` wrapped numeric engine fields with `arr(...).length`; `autopilotEngine.js:854-861` stores `history[].jobs`, `daily[].jobs` and `daily[].queued` as **numbers**, so every value rendered `0`.
- `visibility()` defaulted missing metadata to `public` and "Published" used `!== 'unlisted'`; `youtubePublishEngine.js:291` defaults missing/invalid visibility to **`private`**, so private and unknown uploads were labelled public.
- `load()`'s `safe()` caught only **synchronous** throws. A rejected `ipcRenderer.invoke` escaped `Promise.all`, leaving the spinner and an unhandled rejection; `{ok:false}` payloads were read as empty objects and shown as zeros.
- No sequence token meant an older in-flight load could overwrite a newer result. Refresh inserted a Lucide `<i>` without calling `createIcons()`, so the spinner was blank.
- The queue count read non-existent `status.total` instead of `status.queueCounts.total`; done private rows had no stat at all; run/daily/queue rows were shown in stored order while labelled "latest".
- CSS lacked `.an-subhead`, button hover and error styles; tables had no column scope or named scroll regions; `index.html:2795` silently did nothing when the Analytics module was absent.

Why it was missed: existing QA only screenshotted the view (`qa-autopilot-home-visual.js:427-429`) and asserted overflow/tabs, never the values, IPC failures or interactions. Analytics files are untracked and had no content-level test.

## 3. The fix
Exact private/public whitelist and a new `Private` stat; future-only forced-private rule for scheduled uploads; `num()` and newest-first sorting; `queueCounts.total`; per-call async rejection capture, `ok:false` error surfacing, `role="alert"` error panel with Retry, generation token, icon re-render; CSS/a11y and a missing-module fallback in the Analytics-only branch. No other workstream was edited.

## 4–6. Theories, attempts, team
- **Theories:** 17 logged (14 confirmed, 3 eliminated). Eliminated: CSS overflow, invalid icon names, `.an-*` collisions, stale installed build; later also the blanket scheduled→private theory.
- **Fix attempts:** 7 logged in `ATTEMPTS.md`. `A63-06` only strengthened harness assertions; `A63-07` corrected the over-broad scheduling rule found by review. No failed attempt was repeated.
- **Team:** 4 read-only scouts (code path, data contracts, CSS/a11y, git history), 2 hypothesis investigators, 2 fresh diff reviewers, plus lead implementation/QA. No branches or files outside Analytics were changed.

## 7. Proof it works
- Before: `node scripts/test-channel-analytics.js` → **5 pass / 15 fail** (REPRO.md).
- After: static **27/0**; real Electron **28/0** with zero renderer console errors; seeded stats `channels 2, today 3, completed 1, published 1, unlisted 1, private 1, waiting 3, failed 3`; history `7`, daily `5 / 2`, newest first; queue total `8 rows`.
- Error injection: rejected `youtube-queue` produced `Analytics could not load — YouTube queue: queue service unavailable` with a working **Retry** that restored the dashboard.
- Screenshots: `screenshots/after/analytics-r63/{analytics_desktop,analytics_error,analytics_tablet,analytics_mobile}.png` (desktop/mobile/error visually inspected); evidence JSON in the same folder.
- Regression: R56 **26/26**, R55 **113/0**, R59 research **78/78**, Transcript Intelligence **74/74**; `node --check` clean on all changed JS; CSS brace balance 0.

## 8. Files changed
- `src/app/assets/js/channel-analytics.js` (logic, error/race handling, a11y markup)
- `src/app/assets/css/autopilot-home.css` (Analytics-only `.an-*` additions)
- `src/app/index.html` (Analytics branch of `showView` only)
- `scripts/test-channel-analytics.js`, `scripts/qa-channel-analytics.js` (new regression harnesses)
- State ledgers: `BUG_BRIEF.md`, `REPRO.md`, `HYPOTHESES.md`, `ATTEMPTS.md`

## 9. Prevention
Regression harnesses assert exact numeric counts, visibility semantics, scheduled-upload boundary, `ok:false`/rejection handling, stale-render rejection, retry, unique table labels and the executed missing-module fallback. Future Analytics changes must keep both gates green. No build, install, publish, credential, cookie, OAuth or reference-workspace write was performed; `SCHEMA_VERSION` remains 1.

## ROUND 62 resumed close-out — Settings stage and Channel draft stage

1. **The bug in one line:** ROUND 62's saved-channel Settings and Channel draft stages had write paths that looked successful but persisted nothing or reset only half the state.
2. **Root cause:** Settings wrote prompts to `state.settings.prompts`, a map no generator reads, and reset only `state.settings.channels` while channel-level overrides stayed active; channel-draft style save wrote `templateStyle`, which is absent from `channels-update`'s allow-list, and numeric limits were passed to `num(v,d)`, which ignores them.
3. **The fix:** prompts now use `channels-update.prompts`; reset uses one shared channel patch; imports keep legitimate nesting; style persistence goes through `brand.styleId`; stage-8 numbers use a bounded helper; bundle import is one atomic write. The inherited UI harness was corrected to the live two-tab contract and a real-Electron Settings probe was added.
4. **Theories tested:** 16 concrete findings; 12 product/harness defects confirmed and fixed (BUG-966..BUG-975 plus the earlier BUG-941 prompt finding), 4 suspected defects disproved (double-bind, Analyze-panel detail view, missing generic IPC stubs, draft-blind bundle export).
5. **Fix attempts:** one fix per root cause; no failed attempt was repeated. The first channel-draft Electron rerun failed once because a concurrent harness writer was still replacing the file; an immediate rerun after the writer finished passed 45/45. All other first attempts passed.
6. **Team used:** one lead plus four read-only reviewers (Settings logic, Channel draft logic, gates/ledgers, fast Channel draft recheck). Reviewers supplied evidence; the lead verified every claim before editing.
7. **Proof:** before — `test-autopilot-ui.js` 73/18, Settings prompt writes invisible to stage 8, style save silently ignored; after — syntax 402/0 (latest observed; count drifts as other workstreams add scripts), Settings harness 99/0, channel-draft static 72/72, pure CDI 116/0, store 31/0, Autopilot UI 96/0, R55 113/0, R56 26/26, R59 ideas 30/0, transcripts 74/74, research 78/78, channel-draft Electron 45/45 and Settings Electron 22/22 with zero FAIL. Screenshots: `screenshots/after/r62-channel-draft/` and `screenshots/after/r62-settings-stage/` at 1440/768/375.
8. **Files changed:** `src/app/assets/js/ap-settings-stage.js`, `src/app/assets/js/ap-home.js`, `scripts/test-settings-stage-r62.js`, `scripts/test-round62-channel-draft.js`, `scripts/test-autopilot-ui.js`, `scripts/qa-channel-draft-ui.js`, new `scripts/qa-settings-stage-r62.js`; ledgers updated separately.
9. **Prevention:** the Settings harness now proves channel-scoped prompt reads/writes, reset semantics, import depth, router skip and real Electron behavior; the channel-draft harness proves bounded IPC numbers and allow-listed style persistence. No build, install, publish, credential, cookie, OAuth or reference-workspace write; `SCHEMA_VERSION` stays 1.

## ROUND 62 final channel-draft A–Z closure

1. **The bug in one line:** the stage-8 Channel draft workspace had a destructive refresh button, decorative prompts, optimistic failed saves, and QA evidence that could hide broken IPC or show only the page header.
2. **Root cause:** "Re-run suggestions" dispatched `home-channel-start`; `brand-generate` received no prompt options; local state changed before `channels-update` resolved; Settings and stage 8 carried separate brand prompt defaults; the Electron harness lacked IPC stubs and never cleared toasts or scrolled the stage into view.
3. **The fix:** brand-only `cd-suggest` with busy/disabled state and typed errors; live prompt values plus bounded `custom` flags through `brand-generate`; snapshot rollback on failed saves; `brand.styleId` selector; a single CDI-owned prompt default source; safe IPC defaults, toast clearing and stage-in-view screenshot checks.
4. **Theories tested:** eight fresh findings (BUG-976..BUG-980 plus three merged into earlier entries); all confirmed by harness or screenshot evidence before fixing. No suspected issue was left open.
5. **Fix attempts:** prompt wiring needed two passes because the first QA assertion used the wrong prompt key; the harness was corrected to save `brand_logo` before asserting logo generation. All other first attempts passed.
6. **Team used:** one resumed lead session with one read-only A–Z audit agent; orphaned QA jobs from the interrupted session were allowed to finish before edits to avoid conflicts.
7. **Proof:** syntax **402/0**; Channel draft static **76/76**; real Electron **45/45** with zero handler errors and three clean, non-empty screenshots; Settings **99/0**; R55 **113/0**; R56 **26/26**; metadata **32/0**; video ideas **30/0**; transcripts **74/74**; research **78/78**.
8. **Files changed:** `src/app/assets/js/ap-home.js`, `src/engine/autopilotEngine.js`, `src/app/assets/js/ap-settings-stage.js`, `src/app/assets/css/channel-draft.css`, `scripts/test-round62-channel-draft.js`, `scripts/qa-channel-draft-ui.js`; ledgers updated separately.
9. **Prevention:** new static and Electron assertions cover prompt payloads, style persistence, no research dispatch, rollback after forced failure, safe IPC and screenshot visibility. No build, install, publish, credential, cookie, OAuth or reference-workspace write; `SCHEMA_VERSION` stays 1.

## ROUND 64 — FINAL REPORT: YouTube Publishing (left-side nav)

1. **The bug in one line:** the left-side YouTube Publishing pane could publish a "private test" publicly, hid upload failures, offered a dead Start action for scheduled rows, and had several race/state defects in its OAuth and upload queue.

2. **Root cause (plain language):** the renderer and engine each trusted presentation state instead of enforcing the action contract. `doTestUpload()` reused the form's visibility; `queueRow()`/`onProgress()` never rendered `error`; `queueAction('start')` did not clear a future `scheduledAt`, so the engine recomputed `scheduled`; `uploadVideo()` added `publishAt` for expired schedules and did not re-check cancellation after the final PUT; `processQueue()` wrote `done` without re-reading the row; OAuth state was consumed only on success and was not cancelled by Disconnect; `res.destroy()` on an oversized response never settled the promise; progress events followed only the focused window. These paths had no renderer or failure-path harness, so the happy-path engine gate stayed green.

3. **The fix:** renderer now forces private test uploads, shows queued/live errors and thumbnail warnings, runs scheduled rows now, preserves user edits on refresh, seeds saved destination defaults once, reports IPC failures honestly, restores success only when refresh succeeded, clears OAuth fields/focus-traps the dialog, and truthfully reports disconnect. Engine now enforces private test uploads, omits expired `publishAt`, recovers stranded `uploading` rows, lets cancel win over the final PUT, consumes OAuth state on definitive answers, cancels in-flight sign-ins, avoids caching short-lived tokens, settles oversized responses, and carries thumbnail warnings into queue rows/events. The `sendRound9Event` bridge now always includes the main window for `youtube-progress` only. This won because it repaired the contracts at both layers instead of hiding errors.

4. **Theories tested:** 14 (H105–H118) plus 3 eliminated baseline checks; H105–H118 all confirmed by failing harness output before the fix.

5. **Fix attempts:** 9 logged in `ATTEMPTS.md`; four first-pass or reviewer-rejected attempts (renderer-only privacy, first-destination reset, over-broad stale-link clearing, premature OAuth-state deletion, aria-only modal, partial error cell, vacuous static bridge check) were corrected rather than repeated.

6. **Team used:** 4 read-only scouts (renderer path, engine path, harness gaps, integration) and 3 fresh reviewers (renderer diff, engine diff, harness/bridge); lead implemented and verified all changes locally.

7. **Proof:** before fix **13 renderer / 6 engine failures** captured in `REPRO.md`; after fix renderer **22/0**, engine **14/0**, legacy engine gate **22/0**, network actions **19/0**, OAuth client **0 fails**, data API key **32/0**, account visibility **0 fails**, multi-Gmail open **13/0**, custom full syntax gate **343 files / 0 fail**. No real YouTube upload, credential, cookie, OAuth client, build or publish was used.

8. **Files changed:** `src/app/assets/js/youtube-publishing.js`, `src/engine/youtubePublishEngine.js`, `main.js` (one focused-window bridge branch), new `scripts/qa-youtube-publish-ui-r64.js` and `scripts/test-youtube-publish-engine-r64.js`, plus the five state ledgers and this report.

9. **Prevention:** the two new harnesses now load the real renderer and real engine and assert every fixed failure path. Known unrelated exception: `test-youtube-channels.js` still has one stale `Gmail / YouTube accounts` heading assertion against the current `Gmail / YouTube` settings card; it was not touched because it belongs to another workstream.


# ROUND 63 — Anti Detect Browser A–Z final report

## 1. The bug in one line
The renamed Anti Detect Browser still showed the old "Chrome Profiles" name and repeatedly reported success even when Chrome, Explorer, cookie/extension actions or proxy setup had actually failed.

## 2. Root cause (plain language)
- `openExtensions()` awaited the CDP call but discarded its `{ok:false}` result; `revealStorage()` fire-and-forgot `shell.openPath()`; Close returned `closed:false` for a no-op while the renderer tested only `ok`; and `E_NOT_OPEN` was thrown but absent from the engine's known-code table, so the user saw a generic internal error instead of the actionable one.
- `validateProxy()` checked only that the host was non-empty, so a pasted URL such as `https://proxy.example` was stored and became a malformed Chrome argument `http://https://proxy.example:8080`.
- The SOCKS5 loopback forwarder always offered username/password authentication even though the UI marks credentials optional, so a no-auth upstream never received CONNECT.
- Chrome discovery queried only the HKLM App Paths registry key, missing per-user installs.
- `emit('opening')` was never persisted and the renderer explicitly ignored it, so the "Opening" pill was unreachable; the direct success toast plus the `opened` event toast produced two identical notifications.
- The user-visible name was never changed in the sidebar, page heading or document-title map.

## 3. The fix
Honest-result gates at the engine boundary (CDP, Explorer, Close, error codes), strict proxy host validation with revalidation on import, credential-aware SOCKS5 negotiation, HKLM+HKCU Chrome discovery, a persisted and rendered `opening` state with a single event-owned toast, live-record guards around Chrome exit, and the requested Anti Detect Browser naming. Minimal targeted edits only; no new IPC channels, no new dependencies, no secrets, no build/install/publish.

## 4. Theories tested
12 recorded in HYPOTHESES.md (ADH-01..ADH-12). Confirmed: ADH-01..08 and ADH-11. Eliminated: ADH-09 (realpath guard already exists at `antidetectEngine.js:2622`), ADH-12 (repro fails against workspace source, not stale `app.asar`). ADH-10 (corrupt config degradation) is fail-closed, had no user-visible reproduction and was deliberately not changed.

## 5. Fix attempts
16 recorded in ATTEMPTS.md (ADA-01..ADA-16). Product fixes all worked. Three harness-only failures were corrected and never repeated: ADA-09 (stub matched absolute module id instead of the engine's relative import), ADA-10 (SOCKS5 test lost bytes between reads and omitted the RFC 1929 version byte), ADA-15 (Chrome focus timing; bounded retry added to production launcher). No product fix was reverted.

## 6. Team used
Three parallel read-only scouts (code/IPC path, harness history, runtime/data), two fresh reviewers (correctness and regression), lead integration and verification. Six agents total.

## 7. Proof it works
- Before fix: `node scripts/repro-antidetect-a2z.js` → `BUGS_REPRODUCED 8`, exit 1.
- After fix: same script → 17 checks, `ALL CLEAR`, exit 0, including both SOCKS5 paths (no-auth and authenticated), proxy rejection, Explorer failure, CDP failure, error codes, import revalidation, exited-record guards and the renamed UI.
- Gates: static antidetect **325/0**; profile features Electron **67/0**; profile folders **49/0**; extension import/export **68/0**; real Chrome profiles **55/0**; taskbar **34/0**; Chrome features **12/0**; visual harness exit 0 with desktop/tablet/mobile screenshots; full syntax gate **402/0** (changed-file `node --check` also 4/0).
- Screenshot reviewed: `screenshots/after/antidetect_desktop_after_populated.png` shows "Anti Detect Browser" in the sidebar and page heading with a clean profile list.

## 8. Files changed
- `src/engine/antidetectEngine.js` — honest results, E_NOT_OPEN, proxy validation/import revalidation, opening status, live-record guards, exited-close.
- `src/engine/chromeLauncher.js` — HKLM+HKCU discovery, quoted registry values, SOCKS5 auth negotiation and length guard, bounded focus retry.
- `src/app/assets/js/antidetect.js` — Close feedback, Opening pill rendering, single success toast, new heading.
- `src/app/index.html`, `main.js`, `preload.js` — renamed labels/comments and short title.
- `scripts/repro-antidetect-a2z.js` (new), `scripts/test-antidetect-browser.js` (wider handler window).
- Ledgers: `BUG_BRIEF.md`, `REPRO.md`, `HYPOTHESES.md`, `ATTEMPTS.md`, `CHANGES.md`.

## 9. Prevention
The new deterministic repro runs without Chrome, credentials or network and fails on any silent-success regression. Real-Electron and real-Chrome harnesses were rerun unchanged. The frozen 13 antidetect IPC channels and canonical exports were not altered.

---

## ROUND 62 Settings — post-close scope gate correction (BUG-987)

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** the Settings harness pinned shared `autopilot-home.css` by hash; a parallel channel-draft workstream legitimately edited that stylesheet, producing a false `scope-no-research-or-transcript-edits` FAIL.
- **Fix:** the gate now asserts that no `.ahs-*` Settings selector leaked into shared stylesheets and keeps byte-hash protection on the research/transcript modules it actually owns. No concurrent file was reverted.
- **Verified:** Settings harness **126 pass / 0 fail**; R55 **113/0**; R56 **26/26**; research parity **78/78**; Transcript Intelligence **74/74**; Settings accounts **43/0**; syntax **404 files / 0 fail**. Protected research/transcript modules remain byte-identical. No research or transcript code was edited.

## R64 — Fresh A–Z recheck of every R63 Analytics edit

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** the Channels table's `Jobs` column matched `job.channelId`, but real `jobQueue` summaries never carry that field (only autopilot `state.jobs` does), so the column was permanently `0`.
- **Fix:** count both `state.jobs` and `listJobs()` summaries, deduped by job id.
- **Verified:** static fixture with duplicate ids and a queue-summary job asserts `3`, not `0`.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** the `Uploads` column matched `queue[].channelId`, which the real publish UI leaves `null`; every channel showed `0` uploads even when uploads existed.
- **Fix:** resolve attribution from row `channelId`, then `metadata.channelId`, then destination `settings.channelId`; expose `N unattributed uploads` in the section header instead of falsely showing zero.
- **Verified:** fixtures cover all three attribution sources and the unknown case; Electron shows 2 / 1 uploads per channel.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** the `Waiting` note said "queued or uploading" while counting scheduled rows, and `Failed` said only "needs attention" while counting cancelled uploads.
- **Fix:** notes now read "queued, scheduled or uploading" and "failed or cancelled".
- **Verified:** static and Electron screenshots show the corrected copy.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** on desktop the fixed global top bar covered the Analytics `Autopilot` and `Refresh` buttons; a hit-test alone passed because the overlay is pointer-transparent.
- **Fix:** scoped `#view-analytics` top padding to 72px at ≥821px; stacked tablet/mobile layouts are unchanged.
- **Verified:** `refreshTop >= 60`, hit-test passes, and the new 1440×1000 screenshot visibly shows both buttons.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** Electron console gate watched level `2` (warning) instead of `>=3` (error), so renderer errors were silently ignored.
- **Fix:** capture level ≥3; add an explicit whole-flow console assertion.
- **Verified:** Electron gate 34/0 with zero console errors.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** several gate assertions were vacuous or misleading: generic `an-error` match, unhandled rejection checked only once, `<th>` check true with zero headers, `3 rows` fixture contradicting a 4-row table, screenshot dimensions not the claimed viewports, identical seeded timestamps, evidence timestamps written at the end, and no screenshot hashes.
- **Fix:** require the actual IPC reason; check unhandled rejections after the full suite; require ≥12 scoped `<th>`; use a 26-row authoritative total with a 25-row table cap; force exact content size and assert PNG IHDR dimensions; stagger timestamps and assert newest-first queue order; record real start time and screenshot hash/dimensions in `evidence.json`.
- **Verified:** static **34/0**; Electron **34/0**; evidence now binds four exact-size PNGs.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** error-path coverage only exercised `youtube-queue` rejection and `autopilotState` `ok:false`; a missing handler or `ok:false` from `youtubeStatus` could still render a false zeroed dashboard.
- **Fix:** added both cases to the static gate.
- **Verified:** both now assert the real error text.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `.an-btn` had no disabled state, `.an-table-wrap` had no themed focus ring, and `.an-btn-primary:hover` lost its solid accent border.
- **Fix:** added disabled/`aria-disabled` styling, scoped `focus-visible`, and an explicit primary hover border.
- **Verified:** CSS brace balance 0; full static and Electron gates re-run green.

**R64 final verification:** three fresh independent reviewers (product logic, harness integrity, CSS/shell) plus lead verification. Static Analytics **34/0**, real Electron **34/0** with zero renderer console errors, 1440/768/375 screenshots visually reviewed, R56 **26/26**, R55 **113/0**, Transcript Intelligence **74/74**, `node --check` clean on all three changed JS files, CSS braces balanced. Scope remained Analytics-only: `channel-analytics.js`, the Analytics CSS block, the Analytics branch of `index.html`, and its two harnesses. No build, publish, credentials, cookies, or reference-workspace writes.

## ROUND 62 — Thumbnail Template variants (Analyze → Antigravity → Google Flow)

1. **The bug in one line:** Analyze built a thumbnail template but never derived the reference packaging shelf, never selected 2 proven + 1 invented variant, never wrote/ranked their prompts, and never rendered the three Google Flow samples the Thumbnail Template stage promised.
2. **Root cause:** the Antigravity `thumbnail_template` stage returned only `promptTemplate/headlinePattern/style/observedPatterns`; `runAutomationChain` saved that object and stopped. The reference packaging prompts, shelf model, picks, writer, ranking and cache existed only in the Python reference. The live Flow path existed only for the final rendered-MP4 thumbnail, and persistence/UI dropped any sample path that might have been produced.
3. **The fix:** the same canonical `thumbnail_template` stage now emits a required `packaging` object (1–6 proven styles, 2–6 invented methods, advisory picks/written/ranking). The engine derives/upserts the shelf with TTI, selects only real shelf variants, renders three 16:9 prompts with `VIDEO_TITLE`/`VIDEO_SUMMARY`/`NO_TIMESTAMP_RULE`, injects a plain Google Flow generator from `main.js`, saves real sample paths, records task proof/rank/history, and caches written prompts with `UNSAFE_GENERATION` self-heal. No new IPC and no schema bump.
4. **Theories tested:** 17 concrete findings (BUG-996..BUG-1012). BUG-996..BUG-1010 are product, harness and evidence defects; BUG-1011 is a ledger bookkeeping defect (this block had reused IDs already taken by an earlier round, so it was renumbered to a free range). All were confirmed by a failing harness, a source-level contract check, or a real path probe before fixing. The strict parity audit additionally confirmed three deliberate architecture adaptations (below), not hidden failures.
5. **Fix attempts:** the first E2E pass exposed a stale R49 harness, and a later audit found Flow paths were trusted without `fs.existsSync` and the cache write bypassed its normalizer. Each was fixed at the root and covered by a new assertion; no failed fix was repeated.
6. **Team used:** four builders (pure TTI, UI gallery, Analyze/Flow integration, store/cache), two read-only mappers (reference pipeline, live chain), one independent regression reviewer, and one reference-parity auditor. A second independent code auditor was started but hit the session credit limit; the lead completed that audit locally against the same checklist.
7. **Proof:** TTI contract **228/228**; variants E2E **27/27**; UI QA **58/58**; R49 AI workspace **24/24**; R55 **113/0**; R56 **26/26**; channel draft **97/97**; Settings **128/0**; real-Electron visual QA **23/23** (reviewer-b); syntax **403 files / 0 fail**. E2E covers real sample files, ranking `[2,3,1]`, reload persistence, cache reuse, unsafe self-heal, no-Flow `needs-flow`, missing-file rejection, cache sanitization and malformed packaging.
8. **Files changed:** `src/app/assets/js/thumbnail-template-intelligence.js`, `src/app/assets/js/ap-home.js`, `src/app/assets/css/autopilot-home.css`, `src/engine/autopilotAiWorkspace.js`, `src/engine/autopilotEngine.js`, `src/engine/autopilotStore.js`, `main.js`; harnesses `scripts/test-thumbnail-template.js`, `scripts/qa-thumbnail-template-ui.js`, `scripts/test-autopilot-ai-workspace-r49.js`, new `scripts/test-thumbnail-variants-e2e.js`. No Research, Transcripts, Video Ideas, Settings or Channel-draft code was edited.
9. **Deliberate adaptations / prevention:** Antigravity's live transport is text-only, so the reference's separate per-screenshot vision call is represented by one consolidated packaging call over the researched titles/transcripts/thumbnail evidence; the vision prompt builders remain exported and tested for a future vision provider. VidPulse has no `template_studio` table, so a stable `template_id` plus the normalized template object on the shelf variant is the equivalent of a proven row. Manual "Save for future" still creates a local deterministic template; `approvalPrompt` is exported but not wired because no AI-approval IPC exists in this round. Future changes must keep the shelf/Flow E2E and the no-timestamp/rule/caps assertions green; no build, install, publish, credential, cookie, OAuth or reference-workspace write was performed.

## ROUND 62 resumed fix batch and ROUND 61 close-out (2026-12-02)

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** Settings-care imported prompts into `state.settings.prompts`, a map no live generator reads; the export also omitted every prompt, so Save-to-file/Read-back could not round-trip prompt state.
- **Fix:** export emits all 10 bounded prompt tabs including `thumbnailPromptInstructions`; import routes the 9-key prompt object plus the thumbnail instruction to one bounded `channels-update` patch on the bound channel and never writes `settings.prompts`.
- **Verified:** Settings harness 133/0; real engine `getState()` round-trip proves `channel.prompts` and `channel.thumbnailPromptInstructions`; no dead settings write remains.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** Channel draft preview and persistence derived channel handles differently (NFKD in UI, raw ASCII strip in engine), so "Café Lab", "München" and non-Latin names saved a handle that disagreed with the preview or was a bare `@`.
- **Fix:** engine requires the shared Channel Draft Intelligence module and uses `CDI.persistedHandleOf()` for `brand-create`.
- **Verified:** store harness 45/0 with real `brand-create` checks for Café Lab, München and 日本; no bogus `@` is persisted.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** style-suggestion helpers were asserted only as exports, and a deliberately saved empty prompt fell back to the built-in default after reload.
- **Fix:** `cdSuggest()` now calls `applyStyleSuggestions()` and displays `suggestChannelStyle()` labels; prompt presence uses `cdHas()` and the engine treats `custom:true, prompt:''` as an explicit empty override.
- **Verified:** R62 static 97/97 and store 45/0; style reachability and empty-prompt save/reload/generate checks pass.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** Channel draft creation errors were generic and two `topicCase()` typos would throw `ReferenceError` during brand-copy generation, blocking end-to-end proof.
- **Fix:** `cdFail()` includes bounded engine message plus code; both typo sites call the existing `titleCase()` helper.
- **Verified:** R62 static `vm-create-error-surfaces-engine-detail` and store `engine-default-writer-intact`; no FAIL in the relevant gates.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** toggling the Round 61 automatic thumbnail test ON with a legacy nested `thumbnails.autoThumbnailTest:false` showed a success toast but reverted to OFF after reload; the QA harness only covered the OFF direction.
- **Fix:** `tt-auto-save` writes both the top-level flag and a normalized nested flag when an explicit toggle exists, without changing the read predicate or toast text.
- **Verified:** thumbnail UI QA 58/0 with `nested-auto-false-toggle-on-saves-both-flags` and `nested-auto-on-survives-fresh-render`; both checks fail against pre-fix source, proving non-vacuity.

**RESUMED BATCH VERIFICATION AT THAT CLOSE:** syntax **404 files / 0 fail**; Channel draft CDI **126/0**, store **45/0**, static **97/97**, Electron **46/46** with three non-empty screenshots; Settings **135/0**, Electron **22/22**; thumbnail contract **228/228**, UI QA **58/58**, Electron visual **23/23**; R55 **113/0**; R56 **26/26**; metadata **32/0**; video ideas **30/0**; research parity **78/78**; transcripts **74/74**; Settings accounts **43/0**; autopilot UI **96/0**. These counts are historical; see the A–Z re-audit final verification below for current totals. No build, install, publish, credentials, cookies, OAuth or reference-workspace write; `SCHEMA_VERSION` remains 1.

## ROUND 63 — Thumbnail Template variants: engine hardening and AI approval

1. **The bug in one line:** the Analyze-to-Flow variants pipeline could not render a one-style shelf, treated a missing Flow account as a prompt failure (wiping the prompt cache), could cache a weaker fallback prompt over a better AI one, evicted the cache entry it had just reused, recorded empty tasks when every variant was disabled, and never used the reference approval prompt.
2. **Root cause:** `applyPackagingVariants` assumed an exact three-variant selection (`items.length === 3`), used the presence of a generator rather than a successful attempt to decide success, treated every item without a file as an error regardless of cause, keyed cache writes on Flow success instead of prompt provenance, refreshed cache entries with plain assignment, and ran the whole task pipeline even with an empty selection. Approval in the renderer was deterministic only; `approvalPrompt` had no caller.
3. **The fix:** generation now runs for any non-empty selection; an `attempted` flag (generator present AND `ok:true`) separates pending work from real failures so `needs-flow` items carry no error and the cache survives an account outage; each item records `prompt_source` and only ai/template/cache prompts are cacheable; cache writes delete before insert for true LRU; an empty selection returns before creating a task; `convertVariantToTemplate()` performs one bounded JSON call through the reference approval prompt and is reached through the existing `autopilot-action` IPC with the deterministic template as fallback.
4. **Theories tested:** 11 findings (BUG-1024..BUG-1034). Nine were proven by a check that fails on the old code and passes on the new one (the outage case needed a second pass because the first fix only covered an absent generator, not a failing one). One was a robustness issue caught while writing the handler, and one was a neighbouring harness that could not parse.
5. **Fix attempts:** the first no-Flow fix was incomplete — it handled a `null` generator but not the production `{ok:false, code:"flow-not-connected"}` result, which was caught by re-reading `main.js` against the new branch and then covered by the `notconnected` behaviour. A failed conversion also first returned `ok:false`, which would have shown an error toast on a successful approval; that was corrected before close-out.
6. **Team used:** this round was executed directly by the lead (no parallel builders), because every change sits in one call graph (`applyPackagingVariants`, its store normalizer, the approval IPC and the renderer template builder) and a split would have produced conflicting edits in the same functions. Verification was still adversarial: each fix was reverted in place and the harness re-run to prove the check is load-bearing.
7. **Proof:** TTI contract **228/228**; variants E2E **60/60**; Thumbnail UI QA **61/61**; R49 AI workspace **24/24**; R55 **113/0**; R56 **96/0**; channel draft **97/97**; Settings **134/0**; syntax **404 files / 0 fail**. E2E now also covers partial picks, no-generator and outage paths, fallback-not-cached, LRU eviction, all-disabled, and eight approval-conversion cases.
8. **Files changed:** `src/engine/autopilotEngine.js`, `src/engine/autopilotStore.js`, `src/engine/autopilotAiWorkspace.js`, `main.js`, `src/app/assets/js/ap-home.js`, `scripts/test-thumbnail-variants-e2e.js`, `scripts/qa-thumbnail-template-ui.js`, plus a one-line repair in `scripts/test-settings-stage-r62.js`. No Research, Transcripts, Video Ideas, Settings feature or Channel-draft product code was edited.
9. **Deliberate adaptations / prevention:** approval remains optional AI: when the model is unavailable the deterministic template is saved and the toast still reports success. The approval call is a single bounded JSON request through the existing IPC; no new channel, no schema bump and no credential material crosses the boundary. Future changes must keep the four "prove it fails" checks (partial picks, outage, fallback caching, LRU) and the approval prompt contract green.


## ROUND 62 Settings — second A–Z audit closures

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1100 — Settings "Read a file back" replaced the entire `settings.channels` map.
- **Issue:** a snapshot containing only one channel silently deleted every other channel's saved settings and could inject unknown ids.
- **Fix:** import merges bounded channel extras by id, restricted to channels present in live state.
- **Verified:** `care-import-merges-channel-extras`, `care-import-ignores-unknown-channel-ids`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1101 — the CSS isolation gate used an unescaped-dot regex and checked only four stylesheets.
- **Issue:** `/.ahs-/` could false-fail on a comment or harmless text while a leak into any other stylesheet went undetected.
- **Fix:** scan every CSS file, strip comments, require a literal `.ahs-<name>` selector shape, and require a real selector in the Settings stylesheet.
- **Verified:** `scope-settings-css-is-isolated`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1102 — Settings wrote `channel.voice` as `{name,mode,gender}`.
- **Issue:** engine/store read `voice` as a string, so `str(object)` could poison TTS with `[object Object]` while the chosen voice never applied.
- **Fix:** voice is written as a bounded string through `variety-update`.
- **Verified:** `voice-channel-field-is-string`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1103 — voice mode and gender never reached generation.
- **Issue:** they were saved only in `state.settings.channels[id]`, which the engine never reads for voice assignment.
- **Fix:** `voice-save`, copy and reset write engine-owned `voiceMode`/`voiceGender` via `variety-update`, translating female→woman/male→man.
- **Verified:** `voice-mode-and-gender-reach-engine`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1104 — the avatar thumbnail prompt accepted 4,000 characters but the engine stores 2,000.
- **Issue:** characters 2,001–4,000 were silently dropped while the UI reported success.
- **Fix:** client cap aligned to 2,000 and a parity assertion added against the engine cap.
- **Verified:** `avatar-guide-cap-matches-engine`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1105 — downloaded settings and prompt bundles were cut at 20,000 characters.
- **Issue:** `safeJson(..., LIMIT.json)` truncated mid-document, making exported files unparseable on re-import.
- **Fix:** downloads use a 2,000,000-character limit while on-screen diagnostics/clipboard stay bounded.
- **Verified:** `care-export-json-is-not-truncated` with a >20K fixture; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1106 — weekday numbers were stored as drafts but rendered only from saved state.
- **Issue:** a shell refresh before Save silently discarded typed values.
- **Fix:** weekday inputs render from the same draft map that the input listener fills.
- **Verified:** `week-plan-draft-survives-rerender`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1107 — "Follow main page" visual mode promised the main-page choice but stored `inherit`.
- **Issue:** `normalizeVisualMode()` resolves `inherit` to `web`, so generated videos ignored the main setting.
- **Fix:** resolve the live main mode and store a concrete allowed mode on save/copy/reset; `inherit` is never written.
- **Verified:** `visual-mode-never-writes-inherit`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1108 — "Copy every setting" omitted all ten prompts.
- **Issue:** the confirmation promised every setting, but `channel.prompts` and the thumbnail instruction stayed on the source channel.
- **Fix:** copy patch carries the nine prompt keys plus the allow-listed thumbnail instruction.
- **Verified:** `copy-settings-includes-all-prompts`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1109 — the harness declared `ALLOWED`, `walk()` and `ROUND_START_MS` but never used them.
- **Issue:** a reader could believe file scope was enforced when only the ledger and protected hashes were checked.
- **Fix:** removed the dead declarations so the real scope gates are unambiguous.
- **Verified:** `scope-ledger-covers-allowed-files`, `scope-no-research-or-transcript-edits`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1110 — final syntax counts were stale at 403/0.
- **Issue:** ledgers called 403 "final/latest" although the current repository gate reports 404.
- **Fix:** current counts updated and older numbers labelled historical.
- **Verified:** `SYNTAX_GATE files=404 fail=0`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1111 — BUG-975 still described a hash sentinel fix for `autopilot-home.css`.
- **Issue:** BUG-987 removed that pin entirely, so the old description could be used to reintroduce the false failure.
- **Fix:** BUG-975 now states it was superseded by BUG-987.
- **Verified:** ledger re-read; both entries consistent; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1112 — the harness element stub did not expose `data-ahs-field`.
- **Issue:** the new week-draft check could not route input events, producing a false FAIL even after the product fix.
- **Fix:** stub `getAttribute()` returns the field name and dispatches field input.
- **Verified:** `week-plan-draft-survives-rerender`; Settings harness 135/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1113 — the care-action runner could not supply a custom state or large fixture.
- **Issue:** the >20K export check was impossible with the small default prompt, so it failed for a harness reason rather than a product defect.
- **Fix:** added a state override and a long-prompt fixture.
- **Verified:** `care-export-json-is-not-truncated`; Settings harness 135/0 at that audit; current 141/0.

**SECOND AUDIT FINAL VERIFICATION:** Settings harness **137/0 at that audit; current 141/0**; Settings Electron **22/22**; R55 **113/0**; R56 **26/26**; research parity **78/78**; Transcript Intelligence **74/74**; Settings accounts **43/0**; autopilot UI **96/0**; syntax **404 files / 0 fail**. Protected research/transcript modules remain byte-identical. No research or transcript code was edited; no build, install, publish, credentials, cookies, OAuth or reference-workspace write.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1114 — second-audit closure IDs collided with another workstream.
- **Issue:** BUG-1024..BUG-1034 were already used by parallel Round 63/62 entries, making fixes ambiguous.
- **Fix:** renumbered my entries to BUG-1100..BUG-1113 and removed the regex duplicate already logged as BUG-1034.
- **Verified:** ID scan shows all 14 new entries unique; Settings harness 135/0 at that audit; current 141/0.

## ROUND 65 — third A–Z audit of every Analytics edit (2026-12-02)

Fresh reviewers plus direct source/screenshot verification found 12 more real defects in Analytics product code, its two harnesses, and the Analytics CSS block. All were fixed and re-verified. Scope stayed Analytics-only.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `Completed today` and `Failed` were filtered by `createdAt`, so a job finished today after being created yesterday showed `0`. `jobQueue.summary()` exposes `updatedAt` as the terminal-state time.
- **Fix:** added `terminalDay()` using `updatedAt` → `finishedAt` → `completedAt` → `createdAt`; terminal stats now use completion/failure time while `Videos today` still means created today.
- **Verified:** static fixture with yesterday-created/today-finished jobs asserts `Videos today=1`, `Completed today=1`, `Failed=1`; static **41/0**, Electron **38/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** a done upload whose `channelId` pointed at a deleted or unknown channel was neither credited to a visible channel nor reported, so the dashboard could say `Published: 1` with no attribution.
- **Fix:** built a visible-channel id set; done uploads with empty, deleted or unknown ids are counted in the `N unattributed uploads` note.
- **Verified:** static assertions for both empty and unknown/deleted ids; real-Electron screenshot shows reconciled per-channel rows.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `Daily history` claimed `latest 20 days`, but `autopilotEngine` unshifts one record per `finalizeRun()` with no per-day dedupe; multiple runs on one date rendered as multiple rows.
- **Fix:** label now truthfully says `latest 20 runs`.
- **Verified:** static assertion on the rendered label; screenshot reviewed.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** Electron fault injection threw inside the `youtube-queue` IPC handler, printing a main-process stack trace and never testing the real `{ok:false,error}` shape production handlers return.
- **Fix:** stub now returns `{ok:false,error:'queue service unavailable'}`; static suite gained a `youtubeQueue ok:false` assertion.
- **Verified:** no stack trace in the final run; the error panel shows the exact reason in both gates.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** Electron `queueCounts.total` was `8`, exactly equal to the 8 fixture rows, so the row-count assertion could not prove the canonical field was used.
- **Fix:** fixture total changed to `11`; assertion finds the `YouTube queue` subhead by its heading and requires `^11 rows$`.
- **Verified:** Electron **38/0**; static already used 26 vs 4.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** static accessibility test read `aria-label`s from the wrong DOM instance (`host` instead of `loading.host`), so a broken loading render could pass.
- **Fix:** assertion now reads the exact pending host after its queue resolves.
- **Verified:** static **41/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** Electron console gate filtered `Electron Security Warning` and `Insecure Content-Security-Policy`, allowing a real CSP regression to report zero errors.
- **Fix:** filters removed; only known unrelated `[Avatars]` noise remains excluded.
- **Verified:** 0 renderer console errors across the full flow at all three viewports.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** screenshots and hit tests globally forced `opacity:1` and `visibility:visible`, masking real visual defects. Removing that override exposed the `Channel performance` title hidden under the sticky 60px header at 768px and 375px.
- **Fix:** injection now disables motion only; `#view-analytics` uses `padding:72px 24px 24px` at all widths and `72px 12px 12px` under 560px. QA now asserts `titleTop >= 60` plus hit-testing of both header buttons at every viewport.
- **Verified:** desktop/tablet/mobile screenshots show the title, buttons and all stat cards fully visible; Electron **38/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** Electron assertions accepted one scrollable table out of four, `svgCount >= 9` when 10 are expected, and a retry that produced an empty dashboard.
- **Fix:** require exactly 4 keyboard-scrollable tables, exactly 10 Lucide SVGs before/after refresh, and real retry stats (`Published=1`, `Completed=1`, `Failed=3`).
- **Verified:** static **41/0**, Electron **38/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** `jobs-list` fixtures carried `channelId`, but `jobQueue.summary()` does not add it; per-channel Jobs appeared real only because of an unrealistic fixture.
- **Fix:** moved channel attribution into `state.jobs` (which really carries `channelId`) in both harnesses; dedupe-by-id test retained with a duplicate record.
- **Verified:** static per-channel `3`/`2`/`1` cells and Electron per-channel Jobs `3`/`1` remain correct with realistic shapes.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** the stale-load test delayed only `autopilotState` with `ok:true`; a stale queue error could still overwrite fresh data unnoticed.
- **Fix:** added a delayed `youtubeQueue` returning `{ok:false,error:'stale queue failure'}` after a fresh successful load; the stale response must not render.
- **Verified:** static assertion passes with the load-generation guard; **41/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Issue:** the screenshot helper waited indefinitely on `requestAnimationFrame` in an unfocused Electron window and the debugger capture call could also stall, hanging the gate twice.
- **Fix:** removed the rAF wait, added a bounded settle delay and `bounded()` timeouts around `Page.enable`, `Page.captureScreenshot` and `capturePage` with fallback.
- **Verified:** final Electron run completed cleanly with **38/0** and four exact-size PNGs bound by hash in `evidence.json`.

**ROUND 65 FINAL VERIFICATION:** Analytics static **41/0**; real-Electron **38/0**, zero renderer console errors; R56 **26/26**; R55 **113/0**; Transcript Intelligence **74/74**; Research parity **78/78**; syntax **337 files / 0 fail**; CSS brace balance **0**. Screenshots: `screenshots/after/analytics-r63/`. No build, install, publish, credentials, cookies, OAuth or reference-workspace writes.

## ROUND 62 resumed batch — A–Z re-audit of my edits (2026-12-02)

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1115 — Channel draft handle preview and stored hint used `CDI.handleOf()` while persistence uses `CDI.persistedHandleOf()`.
- **Issue:** long names previewed a handle longer than the 31-character persisted cap, so the UI and saved child channel could disagree.
- **Fix:** both `cdWorkspace()` and `cdBrandPatch()` now call `persistedHandleOf()`; the preview preserves `—` as a display-only sentinel for non-Latin names.
- **Verified:** static `cd-handle-preview-uses-persisted-helper`, VM `vm-handle-preview-is-persisted-and-capped`, `vm-non-latin-handle-preview-keeps-display-sentinel`; R62 static 100/100.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1116 — the first handle fix blanked the non-Latin display sentinel.
- **Issue:** rendering the persisted empty string directly made `Handle preview:` blank instead of `—`.
- **Fix:** the preview renders `persistedHandle || '—'` while the persisted hint remains empty.
- **Verified:** `vm-non-latin-handle-preview-keeps-display-sentinel`; R62 static 100/100.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1117 — the new handle test polluted the shared VM fixture.
- **Issue:** selecting `日本` left `selectedName` changed, so `vm-create-drafts` no longer found `Alpha`.
- **Fix:** the harness restores `Alpha` after the handle checks rather than weakening the create assertion.
- **Verified:** R62 static 100/100 with zero FAIL, including `vm-create-drafts`.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1118 — resumed-batch final counts were stale after parallel workstreams and this audit.
- **Issue:** Settings 133→135, thumbnail UI QA 58→61, and R62 static 97→100 made the earlier "final" lines inaccurate.
- **Fix:** all current final lines were reconciled to live gates; older numbers remain only in explicitly historical sections.
- **Verified:** syntax 404/0; CDI 126/0; store 45/0; R62 static 100/100; R62 UI 46/46; Settings 135/0 at that audit; current 141/0; Settings UI 22/22; thumbnail contract 228/228; thumbnail UI QA 61/61; thumbnail visual 23/23; R55 113/0; R56 26/26; metadata 32/0; research 78/78; transcripts 74/74; video ideas 30/0; Settings accounts 43/0; autopilot UI 96/0.

**A–Z RE-AUDIT FINAL VERIFICATION:** four findings were found in my own edits, all fixed and verified above. No product, harness or ledger finding remains open in the resumed batch. No build, install, publish, credentials, cookies, OAuth or reference-workspace write; `SCHEMA_VERSION` remains 1.

## ROUND 59 Metadata resumed close-out — visual QA harness (2026-12-02)

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1212 — two IPC stubs (`video-settings-save`, `autopilot-state`) shared one source line after the last edit.
- **Issue:** Harness readability defect; a missing handler could be hidden from an A–Z review. No product code was affected.
- **Fix:** Split them into separate stub entries.
- **Verified:** `node --check` clean; final real-Electron run `EXIT=0`.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1213 — screenshot capture calls had no timeout.
- **Issue:** The first visual run passed all three viewport probes, then hung until the 600s kill limit without writing a shot.
- **Fix:** Added `withTimeout()` around `Page.enable`, `Page.captureScreenshot`, `capturePage()`, metrics and the rAF settle promise.
- **Verified:** Bounded runs logged timeouts and continued to the QA summary instead of stalling.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1214 — a timed-out CDP screenshot left the debugger session attached.
- **Issue:** The abandoned CDP command blocked the native `capturePage()` fallback.
- **Fix:** Detach the debugger on timeout before falling back, then replace the CDP capture path entirely with bounded native capture plus stale-frame retries.
- **Verified:** Native fallback produced the remaining shots; final run wrote 21/21.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1215 — the rAF settle promise could never resolve in an unfocused or occluded Electron window.
- **Issue:** Capture stalled before requesting a bitmap, so the later capture timeout never applied.
- **Fix:** Bounded the settle to 5s, logged `SETTLE NOTE`, and continued.
- **Verified:** Notes appeared at detail stages while the run continued to completion.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1216 — CDP capture crashed Chromium's network service (`network_service_instance_impl.cc(613)`) and exited 127.
- **Issue:** Unstable debugger/compositor path in this Electron build; not a product defect.
- **Fix:** Removed CDP capture; bounded `capturePage()` is the only capture path, with four stale-frame retries.
- **Verified:** Final `QA VISUAL metadata-resume/populated shots=21`, `EXIT=0`; no CDP or network-service error; Metadata metrics show equal scroll/client widths at 1440/768/375; syntax 404/0; Metadata 32/0; R48 24/0; R49 24/0; research 78/78; R55 113/0; R56 26/26.

**RESUMED CLOSE-OUT VERIFICATION:** No new product bug was found. All five findings were visual-QA harness defects and are fixed and verified above. Screenshots: `screenshots/after/metadata-resume/` (21 shots). No build, install, publish, credentials, cookies, OAuth or reference-workspace write; `SCHEMA_VERSION` remains 1.


## ROUND 62 Settings — fresh A–Z verification closures

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1217 — the main page's legacy `ai` visual-mode choice resolved to `web` in Settings.
- **Issue:** the main page stores `ai`, the engine maps it to `ai_images`, but the Settings resolver only accepted exact stage values, so "Follow main page" displayed and saved the wrong source.
- **Fix:** the resolver now maps the engine's legacy aliases (`ai`, `images`, `video`, `inherit`, etc.) to concrete stage modes.
- **Verified:** `main-ai-alias-resolves-to-ai-images`; Settings harness 137/0 at that audit; current 141/0.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1218 — "Sensible defaults" reset the channel visual mode to `web` while the saved extras still said Follow main page.
- **Issue:** `channelResetPatch()` hard-coded `web`, but the reset also restored `visualModeInherit:true`, so the pipeline and the UI could disagree whenever the main page chose AI images.
- **Fix:** reset now resolves and stores the current main-page mode, and both single-channel and all-channel reset callers pass live state.
- **Verified:** `reset-visual-follows-main-mode`; Settings harness 137/0 at that audit; current 141/0.

**FRESH A–Z FINAL VERIFICATION:** Settings harness **137/0 at that audit; current 141/0**; Settings Electron **22/22**; R55 **113/0**; R56 **26/26**; research parity **78/78**; transcripts **74/74**; Settings accounts **43/0**; autopilot UI **96/0**; syntax **404 files / 0 fail**. Research/transcript modules byte-identical. No build, install, publish, credentials, cookies, OAuth or reference-workspace write.

## ROUND 63 audit pass — approved designs were never actually used

1. **The bug in one line:** clicking "Save for future" recorded an approval, but the approved design never reached the variant, was overwritten on the next Analyze, and its cached prompts were replayed anyway — so an approved design changed nothing about the samples.
2. **Root cause:** three separate gaps in one chain. Approval wrote the built template to `channel.thumbnailTemplate` only; `cleanShelf` and `normalizePackagingShelf` dropped any per-variant prompt field; `deriveShelf` recomputed `template_id` from the AI style on every run, discarding the approved id; and the written-prompt cache key hashed only `kind:id`, so approval could not invalidate it.
3. **The fix:** approval now stores `template` and `template_prompt` on the variant; both normalizers preserve `template_prompt` (clipped to 8000); `deriveShelf` keeps an existing `template_id` unless the AI supplies one (proven and invented); the engine prefers `variant.template_prompt` over the channel default; and the cache signature includes `template_id`, so an approval produces a new key.
4. **Theories tested:** four findings (BUG-1301..BUG-1304). Each was proven by a check that fails on the previous code. A fifth suspicion — a proven variant with no template at all being cached as design-specific — was hardened (an empty base is now treated as a fallback and is not cached) but is not claimed as a bug, because the thumbnail stage always sets a channel prompt template first.
5. **Fix attempts:** the first attempt at the sample check failed even after persistence worked, which exposed the clobbered `template_id`; fixing that still failed because the cache replayed the old prompts, which exposed the missing `template_id` in the cache signature. Three sequential fixes were needed for one user-visible symptom, and each one is now covered by its own assertion.
6. **Team used:** lead-only, same as the rest of this round; the audit was adversarial rather than additive — every claim was re-checked by reverting the fix in place and re-running the suite.
7. **Proof:** TTI contract **231/231**; variants E2E **66/66**; Thumbnail UI QA **61/61**; R49 **24/24**; R55 **113/0**; R56 **96/0**; channel draft **100/100**; Settings **137/0 at that audit; current 141/0**; syntax **404 files / 0 fail**.
8. **Files changed:** `src/app/assets/js/thumbnail-template-intelligence.js` (cleanShelf, deriveShelf), `src/engine/autopilotStore.js`, `src/engine/autopilotEngine.js` (base selection, cache signature, task message), `src/app/assets/js/ap-home.js` (approval writes the design onto the variant), `scripts/test-thumbnail-template.js`, `scripts/test-thumbnail-variants-e2e.js`.
9. **Deliberate adaptations / prevention:** the approved design is stored as a bounded per-variant prompt plus the normalized template fields, not as a separate provenance table; there is still one source of truth per variant. Future changes must keep `approved-template-persists`, `approved-template-id-survives-rederive`, `approved-template-drives-sample` and `flow-throw-message-kept` green — together they pin the whole approval-to-sample chain.

## ROUND 62 Settings — final harness, confirmation and ledger close-out (2026-12-02)

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1401 — the oversized-field harness searched for `id="..."` attributes that Settings inputs never emit.
- **Issue:** the write-bound assertions used default values and passed vacuously.
- **Fix:** `seedFields()` seeds from `data-ahs-field`; the gate requires seeded fields and observed clipped writes.
- **Verified:** `oversized-fields-seeded` (22 fields) and `oversized-fields-are-capped-at-write-boundary` (`voice=1 / avatarGuide=1`); Settings harness **141/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1402 — the confirmation gate compared UI action names with captured engine action names.
- **Issue:** the two name spaces never intersect, so the assertion could never fail.
- **Fix:** captured calls now record `uiAction`, confirm dialogs are logged, and the gate checks both blocked and confirmed runs per destructive UI action.
- **Verified:** `destructive-ui-actions-found`, `confirm-gate-not-bypassed` (7/7), `destructive-actions-all-confirm` (7/7); Settings harness **141/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1403 — `avatar-guide-reset` silently cleared the avatar prompt.
- **Issue:** one click replaced a saved per-channel thumbnail instruction without confirmation.
- **Fix:** added an explicit `confirmYes` gate before the mutation.
- **Verified:** cancelled run writes nothing; confirmed run appears in `destructive-actions-all-confirm`; Settings harness **141/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1404 — `care-import` overwrote matching saved settings without confirmation.
- **Issue:** a pasted or accidental import could replace channel settings immediately.
- **Fix:** added an explicit `confirmYes` gate before parsing or writing.
- **Verified:** cancelled import writes nothing; confirmed import still dispatches both actions; Settings harness **141/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1405 — `prompt-reset` cleared the edited prompt without confirmation.
- **Issue:** one accidental click could lose prompt text.
- **Fix:** added an explicit `confirmYes` gate before `clearDraft()`.
- **Verified:** cancelled reset leaves the draft intact; confirmed reset is asserted; Settings harness **141/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1406 — `bundle-import` replaced all saved prompts without confirmation.
- **Issue:** an accidental import could overwrite the ten prompt tabs on the bound channel.
- **Fix:** added an explicit `confirmYes` gate before parsing or writing.
- **Verified:** cancelled import writes nothing; confirmed import remains one bounded `channels-update` patch; Settings harness **141/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1407 — the strengthened confirm fixtures were invalid.
- **Issue:** non-JSON imports, no donor channel and no `data-id` made validation fail before the confirm gate, so the new assertion failed for harness reasons.
- **Fix:** seeded valid bounded JSON, a real second channel and explicit control props.
- **Verified:** all 7 destructive actions reach and pass their confirm checks; Settings harness **141/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1408 — a cancelled `prompt-reset` draft polluted the later export assertion.
- **Issue:** gate order could change whether `care-export-contains-all-ten-prompts` passed.
- **Fix:** the harness now performs a confirmed cleanup pass before export assertions.
- **Verified:** `care-export-contains-all-ten-prompts` passes deterministically; Settings harness **141/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1409 — the resumed Settings/channel-draft ledger block reused BUG-966..BUG-973.
- **Issue:** those IDs already identified separate channel-draft findings, making one number ambiguous.
- **Fix:** renumbered that block to BUG-1410..BUG-1417 with an in-place note; findings unchanged.
- **Verified:** markdown ID scan shows one definition per 1400-series ID.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1418 — ledgers and memory logs called the old `137/0` count current.
- **Issue:** the Settings harness is now `141/0`, so final/current claims were false.
- **Fix:** current references updated to `141/0`; older numbers explicitly marked historical.
- **Verified:** grep of all five ledgers/logs shows no unlabelled current `137/0`; harness **141/0**.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1419 — ten early Settings closure blocks lacked `**Bug:**` lines, and a scripted repair matched 62 blocks instead of 10.
- **Issue:** an automated edit could have assigned wrong IDs or modified unrelated reports.
- **Fix:** the ten blocks were edited individually with BUG-941..BUG-950.
- **Verified:** the Settings closure section has exactly 10 `[x]` blocks and 10 matching bug lines.

[x] **bug found → issue explained → fixed → verified working**
- **Bug:** BUG-1420 — BUG-1011 still claimed BUG-1010 was the highest ID and treated BUG-966..BUG-973 as a future range.
- **Issue:** those IDs were renumbered and the ledger now extends past BUG-1400, so the housekeeping note was stale.
- **Fix:** BUG-1011 is now historical and points to BUG-1410..BUG-1417; BUG-987 keeps 403/0 historical and 404/0 current.
- **Verified:** ledger re-read, ID scan clean, no duplicate 1400-series definition.

**FINAL SETTINGS CLOSE-OUT VERIFICATION:** Settings harness **141/0**; Settings Electron **22/22**; R55 **113/0**; R56 **26/26**; research parity **78/78**; transcripts **74/74**; Settings accounts **43/0**; autopilot UI **96/0**; syntax **404 files / 0 fail** (reconfirmed in the final gate run). Research/transcript modules remain byte-identical. No build, install, publish, credentials, cookies, OAuth or reference-workspace write.

---

# ROUND 67 — Create Video templates/retention appear ignored; source/voice defaults reset

**STATUS: IN PROGRESS — no fix has been claimed yet.**

## 1. The bug in one line
The user enabled Apply shot templates, Retention & sound templates and AI camera move, but the prepared 12-scene Elon Musk video in My Videos/Active Jobs shows only voice + AI images + camera motion + captions; source and voice choices also do not persist into the next Create Video session.

## 2. Root cause (what, where, why), in plain language
Not yet proven. Leading evidence: the job is `status:'ready'`, has no MP4, and `project.json` already contains `shotTemplatesEnabled:true`, `retentionTemplatesEnabled:true`, `templateOverlaysEnabled:true` and per-scene template IDs. The full log contains `11% Shot templates set for each scene automatically.` and ends at `Ready to edit: voiceover, visuals and captions prepared`. This strongly suggests the user inspected the preparation/editor stage, before overlays are compiled by the final renderer; this must be proven by rendering the exact job before any conclusion.

## 3. The fix (what changed and why this approach won)
No code change yet. Pending root-cause confirmation from the render reproduction and defaults investigation.

## 4. Theories tested
ROUND 67 recorded H67-01..H67-12 in `HYPOTHESES.md`; none are closed yet. First test is H67-01.

## 5. Fix attempts
`ATTEMPTS.md` records A67-00 (evidence collection only) and A67-01 (render reproduction, pending). No failed attempt has been repeated.

## 6. Team used
Incident commander plus planned read-only scouts for code path, logs/evidence, history, config/environment and data. No fixer agents have been started.

## 7. Proof it works
Before-fix evidence: job record, project flags, full log line, workdir listing and user screenshot are recorded in `REPRO.md`. After-fix proof is not available yet.

## 8. Files changed
No application files changed in ROUND 67 so far. Ledger sections appended to `BUG_BRIEF.md`, `REPRO.md`, `HYPOTHESES.md`, `ATTEMPTS.md` and this report.

## 9. How to prevent it in the future
Pending: add a regression gate that distinguishes prepared assets from rendered overlays, and persistence tests for visual source and voice selections.
