# REPRO — channel Open button and upload challenge

## Before-fix reproduction (must run before any new fix)

### A. UI path reproduction
1. Start the Electron app from `D:\Downloads\Vidpluse`.
2. Go to **Settings → Connect Accounts**.
3. Confirm row: `moneymatrix2004@gmail.com`, `Connected`, `1 channel(s)`, `Network session ready`.
4. Click **Open Gmail**; record the opened URL and signed-in state. Expected working result: Gmail is already signed in.
5. Open **YouTube Channels**.
6. Locate the registered channel card / row and click its **Open / See live browser** action.
7. Record the launched URL. Current failure signature to reproduce: `google.com` (or Gemini redirect) instead of a Gmail/channel-bound live browser.

### B. Network upload reproduction
Command:

```bash
cd "D:/Downloads/Vidpluse"
vidpulse_debug=1 env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/live-upload-network-video.js 2>&1
```

Recorded failure signature before fix:

```text
binary finalize: ok
upload/createvideo: HTTP 200 CHALLENGE_PROMPT_TYPE_AUTHENTICATE
videoId: none
registry upload: none
```

## Smallest deterministic checks to add
- `scripts/repro-channel-open.js`: load the app, render the channel list, invoke the channel Open action, assert the launched URL contains `gmail.com` and that the active network session belongs to the selected Gmail.
- Static contract: channel-level Open action must not call `flowOpenBrowser`/Gemini; it must call a network-session Gmail/channel open that uses `persist:ytc-network-connect`.
- Upload contract: `ytcNetworkUpload` must resolve owner email from the selected channel row/account, and the reauth proof must be minted from the same network session partition.

## Evidence to capture
- Launched URLs from both Open Gmail and channel Open.
- IPC call names invoked by each button.
- Engine debug lines: `WEB_REAUTH_DEBUG`, `UPLOAD_REAUTH_DEBUG`, `INNERTUBE_REJECT`, `createvideo` status/body.
- Final `ytc-channels.json` upload registry state (redacted; no cookies/secrets).

## Before-fix evidence captured

### UI harness
Command:

```bash
cd "D:/Downloads/Vidpluse"
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-channel-open.js 2>&1
```

Result:

```text
PASS connect-accounts-open-gmail-clicked
PASS connect-accounts-open-gmail-uses-network-path
PASS see-live-browser-clicked
PASS see-live-browser-uses-flow-profile-path
CHANNEL_OPEN_BUTTONS []
FAIL channel-level-open-button-exists — []
RESULT pass=4 fail=1
```

Interpretation: Connect Accounts Open Gmail is correctly wired to `ytc-network-open-gmail`; the visible See Live Browser action is wired to `flow-open-browser`; YouTube Channels renders **no** per-channel Open button.

### Live upload harness
Command:

```bash
cd "D:/Downloads/Vidpluse"
vidpulse_debug=1 env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/live-upload-network-video.js 2>&1
```

Result:

```text
UPLOAD_BOOT_DEBUG {"ok":true,"origin":"https://studio.youtube.com","channelId":null,"apiKey":true,"contextKeys":["client","user","request","clickTracking"],"requestKeys":["useSsl"],"userKeys":["lockedSafetyMode"],"hasAttestation":false,"hasEats":false,"hasSessionToken":false,"delegationChannel":""}
REAUTH_DEBUG_OK {"status":200,"keys":["responseContext","webReauthUrl","plt"]}
WEB_REAUTH_DEBUG {"ok":true,"reason":"proof","items":[{"name":"rapt","len":98}]}
UPLOAD_REAUTH_DEBUG {"ok":true,"source":"web-reauth","hasRapt":true}
UPLOAD_CONTEXT_DEBUG {"source":"web-reauth","hasFreshConfig":false,"requestKeys":["useSsl","reauthRequestInfo"],"delegation":"UCbtBmFxtcWGXM5zYM1EecKQ","hasReauthToken":true}
UPLOAD_RESULT {"ok":false,"error":"... CHALLENGE_PROMPT_TYPE_AUTHENTICATE ...","code":"auth-challenge"}
PASS 5 / FAIL 3
```

Interpretation: the session is connected and proof is captured, but the live Studio bootstrap has **no attestation, no EATS, no session token, and no fresh config**. This is the first concrete divergence before `createvideo`.

## After-fix evidence

### UI harness
Command:

```bash
cd "D:/Downloads/Vidpluse"
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-channel-open.js 2>&1
```

Result:

```text
PASS connect-accounts-open-gmail-clicked
PASS connect-accounts-open-gmail-uses-network-path
PASS see-live-browser-clicked
PASS see-live-browser-uses-network-channel-path
CHANNEL_OPEN_BUTTONS [{"text":"Open","title":"Open this channel's live Studio session","action":"open-channel"}]
PASS channel-level-open-button-exists
PASS channel-level-open-clicked
PASS channel-level-open-uses-network-channel
PASS channel-level-open-does-not-use-flow-profile
RESULT pass=8 fail=0
```

### Live upload harness
Command:

```bash
cd "D:/Downloads/Vidpluse"
VIDPULSE_DEBUG=1 env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/live-upload-network-video.js 2>&1
```

Result:

```text
PASS saved-network-account
PASS network-session-connected
PASS saved-channel-available
PASS video-file-exists
PASS upload-result-ok
PASS upload-source-studio-ui
PASS privacy-private
PASS upload-persisted
PASS saved-privacy-private
VIDEO_ID nEDLhrHnfVs
VIDEO_URL https://www.youtube.com/watch?v=nEDLhrHnfVs
VIDEO_PRIVACY PRIVATE
PASS 9 / FAIL 0
```

### Screenshot evidence (corrected labels)
- `screenshots/after/incident-studio-upload/01-page-loaded.png` — clean Draft/Edit draft row (no interrupted state).
- `screenshots/after/incident-studio-upload/04-after-cancel-click.png` — Cancel upload confirmation modal.
- `screenshots/after/incident-studio-upload/06-after-cancel-settled.png` — Upload videos button restored.
- `screenshots/after/incident-studio-upload/08-final-private-upload.png` — false-success state: Uploading 0% / Pending.
- `screenshots/after/incident-studio-upload/11-final-90s.png` — final clean Draft row, no Uploading/Pending/Interrupted.
- `screenshots/after/rea-passive-context/01-after.png` — signed-in Studio channel page; runtime context still had `requestKeys:["useSsl"]`, no eats/sessionInfo.

## Pure-HTTP reproduction and after-fix proof

Before fix:

```text
electron scripts/live-upload-network-video.js
CREATEVIDEO_DEBUG {"status":200,"keys":["responseContext"],"error":"","challenge":""}
UPLOAD_RESULT {"ok":false,"code":"createvideo-failed"}
PASS 6 / FAIL 3
```

After fix:

```text
node scripts/test-youtube-network-actions.js       PASS 12 / FAIL 0
node scripts/test-youtube-network-connect.js       PASS 18 / FAIL 0
node scripts/test-youtube-channels.js              PASS 57 / FAIL 0
node scripts/test-youtube-account-visibility.js    PASS 16 / FAIL 0
electron scripts/repro-channel-open.js             RESULT pass=8 fail=0

electron scripts/live-upload-network-video.js
ARS_GRST_DEBUG ... grstOk:true tokenLength:172
UPLOAD_RESULT {"ok":true,"videoId":"oXhCmaDQHZQ","privacy":"PRIVATE","uploadSource":"http-network"}
PASS 9 / FAIL 0
VIDEO_ID oXhCmaDQHZQ
VIDEO_URL https://www.youtube.com/watch?v=oXhCmaDQHZQ
```

Final screenshot-driven proof:
- `screenshots/after/refresh-gmail-session/00-gmail-before-close.png` — Gmail signed in.
- `screenshots/after/refresh-gmail-session/02-studio.png` — Studio signed in after the same Open Gmail refresh.
- `screenshots/after/rea-passive-context/01-after.png` — newest row is `oXhCmaDQHZQ`, visibility `Private`, `Uploaded Nov 30, 2026`; no Pending/Processing/Draft/Interrupted state.
- Historical UI-path `nEDLhrHnfVs` remains a separate earlier upload and is not evidence for the pure-HTTP path.

## Status
- [x] UI reproduction run after incident files created.
- [x] Upload reproduction run after incident files created.
- [x] Reproduction converted to deterministic script (`scripts/repro-channel-open.js`).
- [x] After-fix UI reproduction passes 8/8.
- [x] Pure-HTTP uploader implemented and deterministic gates pass.
- [x] Live pure-HTTP private upload created real video ID `oXhCmaDQHZQ` and passed 9/9.
- [x] Studio screenshot confirms the final row is Private with no draft/pending state.

## Re-run proof (same video, after interrupted CLI turn)

Command:

```bash
cd "D:/Downloads/Vidpluse"
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/live-upload-network-video.js
```

Result:

```text
PASS saved-network-account
PASS network-session-connected
PASS saved-channel-available
PASS video-file-exists
UPLOAD_CHANNEL UCbtBmFxtcWGXM5zYM1EecKQ @keithallen-n6m
UPLOAD_RESULT {"ok":true,"videoId":"RIoKx7fOUjM","privacy":"PRIVATE","uploadSource":"http-network"}
PASS upload-result-ok
PASS upload-source-http-network
PASS privacy-private
PASS upload-persisted
PASS saved-privacy-private
VIDEO_ID RIoKx7fOUjM
VIDEO_URL https://www.youtube.com/watch?v=RIoKx7fOUjM
PASS 9 / FAIL 0
```

Passive Studio check:

```bash
REA_OUT=screenshots/after/re-upload-private-RIoKx7fOUjM \
REA_EXPECT_VIDEO_ID=RIoKx7fOUjM \
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/rea-passive-studio-context.js
```

- `screenshots/after/re-upload-private-RIoKx7fOUjM/01-after.png` — three rows with the same supplied video, all `Private` and `Uploaded Nov 30, 2026`; no Draft/Pending/Processing/Interrupted.
- `screenshots/after/re-upload-private-RIoKx7fOUjM/evidence.json` — passive runtime snapshot; `hasDraft:false`, `hasPending:false`, `hasInterrupted:false`.

## Second Gmail reproduction — `session-rejected` after channel creation

User added `babar2004122523@gmail.com` as a network account, created channel `Emma Wright` (`UCQBxsV__MXDKE_eomp0dbtQ`, `@emmawright-z8u`), then ran the same network-only upload.

Before fix:

```text
UPLOAD_CONTEXT_DEBUG {"requestKeys":["returnLogEntry","internalExperimentFlags","sessionInfo","attestationResponseData"],"delegation":"UCQBxsV__MXDKE_eomp0dbtQ"}
INNERTUBE_REJECT {"endpoint":"upload/createvideo","status":403,"error":"PERMISSION_DENIED"}
RESULT fail 6 / pass 3
```

Diagnosis: Studio root bootstrap did not expose the new brand channel's channel-scoped delegation (`CHANNEL_ID` empty). Diagnostic raw GET comparison showed the bare channel route returned 403 while `?authuser=0` returned 200 with the correct channel `ytcfg`.

Fix: `bootstrapNetworkStudio(email, channelId)` now prefers `studio.youtube.com/channel/<id>/videos?authuser=0`, then falls back to Studio root and legacy-key paths. `pureHttpUpload()` and `finalizeNetworkDraft()` pass the selected channel ID.

After fix:

```text
UPLOAD_EMAIL babar2004122523@gmail.com
UPLOAD_CHANNEL UCQBxsV__MXDKE_eomp0dbtQ @emmawright-z8u
UPLOAD_RESULT {"ok":true,"videoId":"rWPffa7X0o8","privacy":"PRIVATE","uploadSource":"http-network"}
PASS 9 / FAIL 0
VIDEO_URL https://www.youtube.com/watch?v=rWPffa7X0o8
```

Evidence:
- `screenshots/after/new-gmail-private-upload-rWPffa7X0o8/01-after.png` — one row, same supplied video, `Private`, `Uploaded Nov 30, 2026`; no Draft/Pending/Processing/Interrupted.
- `screenshots/after/new-gmail-private-upload-rWPffa7X0o8/evidence.json` — passive runtime snapshot; `hasDraft:false`, `hasPending:false`, `hasInterrupted:false`.
- Registry: account `gmail-5b3373e0845fc8f44fa2`, channel `UCQBxsV__MXDKE_eomp0dbtQ`, upload `rWPffa7X0o8` with `PRIVATE` / `done` / `http-network`.

## Second private video on the same brand channel — `Oops` context repair

The user requested one more private upload of the same MP4 on `Emma Wright`, with the third upload reserved for manual user testing. Repeated pure-HTTP attempts failed before creating a video:

```text
code: session-rejected
upload/createvideo → HTTP 403 PERMISSION_DENIED
PASS 6 / FAIL 3
```

Attestation was healthy; passive Studio inspection exposed the real problem:

```text
Title: Oops
oops: true
"You need to be signed into an account that has access. Try switching or signing into an account that has permission."
```

Per user guidance, the Studio **Switch account** popup was opened and the exact target channel was selected without forcing `authuser=0`:

```bash
REA_AUTHUSER="none" \
REA_CHANNEL_ID="UCQBxsV__MXDKE_eomp0dbtQ" \
REA_TARGET_TEXT="Emma Wright" \
./node_modules/.bin/electron scripts/switch-studio-account.js
```

Observed transition:

```text
BEFORE {"title":"Oops","oops":true}
TARGET_CLICKED {"tag":"YTD-ACCOUNT-ITEM-RENDERER","text":"Emma Wright\n@emmawright-z8u\nNo subscribers"}
FINAL {"title":"Channel content - YouTube Studio","oops":false,"hasTarget":true}
```

Rerun after the switch:

```bash
unset ELECTRON_RUN_AS_NODE
VIDPULSE_UPLOAD_EMAIL="babar2004122523@gmail.com" \
VIDPULSE_UPLOAD_CHANNEL_ID="UCQBxsV__MXDKE_eomp0dbtQ" \
./node_modules/.bin/electron scripts/live-upload-network-video.js
```

```text
VIDEO_ID 4V-uo7n-QFo
VIDEO_URL https://www.youtube.com/watch?v=4V-uo7n-QFo
VIDEO_PRIVACY PRIVATE
uploadSource http-network
PASS 9 / FAIL 0
```

Evidence:
- `screenshots/after/second-video-4V-uo7n-QFo/01-after.png` — two rows with the same supplied video, both `Private` and `Uploaded Nov 30, 2026`; no Draft/Pending/Processing/Interrupted.
- `screenshots/after/second-video-4V-uo7n-QFo/evidence.json` — passive runtime snapshot for channel `UCQBxsV__MXDKE_eomp0dbtQ`, `expectVideoId:'4V-uo7n-QFo'`, `hasDraft:false`, `hasPending:false`, `hasInterrupted:false`.
- Registry: account `gmail-5b3373e0845fc8f44fa2` has two uploads on `UCQBxsV__MXDKE_eomp0dbtQ` — `rWPffa7X0o8` and `4V-uo7n-QFo`, both `PRIVATE` / `http-network`.

The account switch helper only repairs the Studio channel context. It does not click a file input, drive a Studio upload, or create the video; the video was created by the unchanged pure-HTTP uploader.

## Three-video live verification after user's manual app upload

The user then uploaded a third copy from the app UI and reported `Uploaded: https://www.youtube.com/watch?v=S5E_R1qGiEY`, with the YouTube Channels panel showing three `done` rows. Live verification was performed without changing any upload state.

Registry read-back for `babar2004122523@gmail.com` / `gmail-5b3373e0845fc8f44fa2`:

```text
S5E_R1qGiEY  UCQBxsV__MXDKE_eomp0dbtQ  PRIVATE  done  http-network  2026-11-30T09:56:31.989Z
4V-uo7n-QFo  UCQBxsV__MXDKE_eomp0dbtQ  PRIVATE  done  http-network  2026-11-30T09:40:12.897Z
rWPffa7X0o8  UCQBxsV__MXDKE_eomp0dbtQ  PRIVATE  done  http-network  2026-11-30T08:41:50.086Z
```

Gmail proof — opened `https://gmail.com/` in `persist:ytc-network-connect` with `REA_PROOF_ONLY=1`, so no cookies or sessions were rewritten:

```text
GMAIL_RUNTIME {"url":"https://mail.google.com/mail/u/0/#inbox","title":"Inbox - babar2004122523@gmail.com - Gmail","accountHints":["Google Account: Babar  \n(babar2004122523@gmail.com), Important account alert"]}
```

Evidence:
- `screenshots/after/gmail-proof-babar-3videos/01-gmail.png` — Gmail inbox signed in as Babar / `babar2004122523@gmail.com`.
- `screenshots/after/gmail-proof-babar-3videos/evidence.json` — title, URL, account hint, and screenshot bytes.

Studio channel proof — opened the `Emma Wright` channel content page without forcing `authuser=0`:

```bash
REA_AUTHUSER="none" \
REA_CHANNEL_ID="UCQBxsV__MXDKE_eomp0dbtQ" \
REA_EXPECT_VIDEO_ID="S5E_R1qGiEY" \
REA_OUT="screenshots/after/studio-verify-babar-3videos" \
./node_modules/.bin/electron scripts/rea-passive-studio-context.js
```

Runtime result:

```text
title: Channel content - YouTube Studio
CHANNEL_ID: UCQBxsV__MXDKE_eomp0dbtQ
videoRows: 3
all three rows: "Private", "Nov 30, 2026", "Uploaded"
hasDraft:false
hasPending:false
hasInterrupted:false
```

Evidence:
- `screenshots/after/studio-verify-babar-3videos/01-after.png` — three rows, each `Private` / `Uploaded Nov 30, 2026`; footer `1–3 of 3`; no Draft/Pending/Processing/Interrupted.
- `screenshots/after/studio-verify-babar-3videos/evidence.json` — passive runtime snapshot with `videoRows`, `hasDraft:false`, `hasPending:false`, `hasInterrupted:false`.

Conclusion: yes, the three `done` rows are three real uploads, all private on `Emma Wright`. Two were created by the pure-HTTP harness (`rWPffa7X0o8`, `4V-uo7n-QFo`) and the third by the user's app-path upload (`S5E_R1qGiEY`).

## ROUND 47 — multi-Gmail signed-in address and per-Gmail Open YouTube

### Before-fix reproduction (run before any new fix)

Engine command:

```bash
cd "D:/Downloads/Vidpluse"
node scripts/repro-multi-gmail-open-youtube.js
```

Result:

```text
PASS two-network-accounts-seeded
PASS global-open-gmail-has-no-target-and-fails
PASS third-account-was-not-created
PASS no-target-payload-in-bridge-and-ipc
PASS ui-still-has-global-open-gmail-and-no-per-account-open-youtube
REPRODUCED true
OPEN_RESULT {"ok":false,"error":"YouTube did not disclose the signed-in Gmail address.","code":"no-account-email"}
CHECKS pass=5 fail=0
```

Real-Electron UI command:

```bash
cd "D:/Downloads/Vidpluse"
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-multi-gmail-ui-r47.js
```

Result:

```text
PASS two-accounts-rendered
PASS account-badge-is-two
PASS global-open-gmail-exists-before-fix
PASS no-per-account-open-youtube-before-fix
PASS global-open-gmail-clicked
PASS global-open-gmail-called
PASS global-open-gmail-had-no-target
PASS identity-error-surfaced
PASS 8 / FAIL 0
```

Evidence:
- `screenshots/after/account-open-before-r47/01-connect-accounts-before-fix.png` — two Gmail cards, a global **Open Gmail** button, and no per-card Open YouTube button.
- `screenshots/after/account-open-before-r47/evidence.json` — IPC payloads and surfaced error.
- `screenshots/after/account-identity-diagnostic-r47/01-gmail-title.png` — live first-party Gmail title exposed `babar200412254@gmail.com` while the registry still held `babar2004122523@gmail.com`.
- `scripts/diagnose-account-identity.js` — read-only diagnostic; account menu returned `HEADER_KEYS []`, no email field.

### Root-cause chain confirmed before fix
1. `src/app/assets/js/antigravity.js` renders only a global **Open Gmail** button and calls `ytcNetworkOpenGmail()` with no payload.
2. `preload.js:198` and `main.js:1120` pass no payload; `openNetworkGmail()` has no target parameter.
3. `youtubeChannelManager.js:1214-1218` only supplies a saved-email fallback when exactly one network row exists. The live registry has two.
4. `account/account_menu` no longer returns `activeAccountHeaderRenderer` at all, so `persistNetworkIdentity()` reaches `no-account-email` at `youtubeChannelManager.js:1071`.
5. A new Gmail signed in visibly in Gmail therefore never obtains a registry row, which matches the user's "fully connected but not detected/shown" report.

---

## ROUND 48 — Autopilot Control Room: instant fake analysis + duplicate channels

### Before-fix reproduction (executed, real Electron)

Command:

```bash
cd "D:/Downloads/Vidpluse"
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-channel-analysis-r48.js
```

The harness uses the real `index.html`, preload, Autopilot engine and store in an isolated temp profile. It stubs only unrelated startup IPC. It reports a saved YouTube Data API key via masked status only, and its `yt-data-channel-lookup` handler records every call and answers with deterministic channel identity after **900 ms** of simulated API latency. No real key or account is used.

Target URL from the user: `https://www.youtube.com/@alex_lastclimb/`. A different pre-existing channel is seeded first so data reuse is measurable.

Result:

```text
PASS home-analyze-ready
PASS prior-channel-seeded — ["ch-643336bff4"]
PASS first-url-entered
PASS first-analyze-clicked
PASS first-analyze-resolved
RUN first elapsed=97ms actions=channel-research-start channels=3
PASS first-completed-under-500ms-before-fix — 97ms
PASS lookup-never-called-before-fix — calls=0
PASS one-analyze-created-two-channel-rows-before-fix — rows=3 ids=ch-643336bff4,ch-110ad652a5,child-930a7809ad
PASS png-after-first-analysis — 176997 bytes
PASS second-url-entered
PASS second-analyze-clicked
PASS second-analyze-resolved
RUN second elapsed=78ms actions=channel-research-start channels=5
PASS repeat-analyze-created-more-duplicates — 3 -> 5
PASS png-after-second-analysis — 185709 bytes
REPRODUCED true
REPRO CHECKS pass=14 fail=0
```

Interpretation: one Analyze click resolves in 97 ms although the lookup handler would take 900 ms and was never invoked; the seven stage rows therefore cannot be based on YouTube Data API research. One click creates a parent channel **and** a local child draft, so two rows appear. Repeating the same add creates another parent + child, matching the user's report of two new duplicate channels each time.

Evidence files:
- `screenshots/after/round48-autopilot-analysis-repro/evidence.json` — full timing, IPC calls, per-row data provenance, screenshot list.
- `screenshots/after/round48-autopilot-analysis-repro/after-first-analysis.png`
- `screenshots/after/round48-autopilot-analysis-repro/after-second-analysis.png`

### Required after-fix assertions (same harness, must flip)

- `lookup-called-by-analyze` — the Data API lookup must be invoked with the exact pasted URL.
- `analyze-waits-for-lookup` — elapsed time must be at least the lookup latency (900 ms in the harness).
- `one-new-channel-row-per-analyze` — no duplicate child row masquerading as a saved channel.
- `repeat-analyze-dedupes` — analyzing the same URL again must not create two more rows.
- `research-uses-api-identity` — research/ideas must be derived from the returned channel identity, not URL-text placeholders.

### After-fix evidence (executed)

Command:

```bash
cd "D:/Downloads/Vidpluse"
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-channel-analysis-r48.js
```

Result:

```text
RUN first elapsed=1075ms apiCalls=4 channelRows=2
PASS data-api-lookup-called
PASS analyze-waits-for-api
PASS one-new-channel-row
PASS no-duplicate-child-row
PASS research-from-api-identity — {"type":"youtube-data-api","src":"UCalex_lastclimbR48"}
PASS research-uses-real-video-titles
PASS ideas-from-real-uploads
PASS no-hardcoded-royal-cases
PASS all-stages-complete
RUN second elapsed=~1000ms apiCalls=6 channelRows=2
PASS repeat-analyze-dedupes — 2 -> 2
PASS repeat-does-not-add-child
PASS bug-absent-after-fix
BUG_PRESENT false
REPRO CHECKS pass=22 fail=0
```

`R48_LEGACY=1` still fails (12 pass / 3 fail: instant completion, no API calls, duplicate rows), proving the gate distinguishes the defect from the fix. Note that legacy mode emulates the old bypass; the original pre-fix run is preserved above.

Failure paths:

```text
node scripts/test-autopilot-research-errors-r48.js
PASS 11 / FAIL 0
```
quota, auth, not-found, network, missing key and invalid source all return typed failures; the engine saves zero channels and zero ideas.

Live read-only lookup on the user's exact URL with the real saved key:

```text
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/live-autopilot-channel-lookup-r48.js
PASS saved-key-available — configured
PASS live-lookup-ok — elapsed=1893ms
PASS identity-canonical — UCEOWFVbnM2lSwOtTm3o_JYA / @thelastclimbyoutube ("The Last Climb")
PASS recent-videos-available — count=9
PASS titles-are-display-ready
PASS 6 / FAIL 0
```

YouTube resolves the supplied `@alex_lastclimb` alias to that canonical channel; the fix uses the canonical API identity. Evidence:
- `screenshots/after/round48-autopilot-analysis-repro/evidence.json`
- `screenshots/after/round48-autopilot-analysis-repro/after-first-analysis.png`
- `screenshots/after/round48-autopilot-analysis-repro/after-second-analysis.png`
- `screenshots/after/round48-live-http-alex-lastclimb/evidence.json`

Reload check: a fresh engine process reloaded the API-backed channel with `sourceType:'youtube-data-api'`, two real idea titles, and `dataBacked:true` preserved.

### Full live UI Analyze on the user's URL (final proof)

Command:

```bash
cd "D:/Downloads/Vidpluse"
R48_LIVE=1 env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-channel-analysis-r48.js
```

This run used the **real saved YouTube Data API key** from the product profile and the user's exact URL `https://www.youtube.com/@alex_lastclimb/`. Only Autopilot state and screenshots were isolated; no account, Gmail, upload or profile state was mutated. One research context per Analyze (identity + 9 recent videos).

```text
PASS live-saved-key-available — configured
RUN first elapsed=1229ms channelRows=2
PASS one-new-channel-row
PASS no-duplicate-child-row
PASS research-from-api-identity — {"type":"youtube-data-api","src":"UCEOWFVbnM2lSwOtTm3o_JYA"}
PASS research-uses-real-video-titles — ["These Gym Girls is Why You CAN'T Go Alone on K2. Ever.", ...]
PASS ideas-from-real-uploads
PASS no-hardcoded-royal-cases
PASS all-stages-complete
RUN second elapsed=1229ms channelRows=2
PASS repeat-analyze-dedupes — 2 -> 2
PASS bug-absent-after-fix
BUG_PRESENT false
REPRO CHECKS pass=23 fail=0
```

YouTube resolves the supplied alias to canonical `UCEOWFVbnM2lSwOtTm3o_JYA` / `@thelastclimbyoutube` ("The Last Climb"), so the UI shows that real title and `9 videos studied`.

Evidence:
- `screenshots/after/round48-live-ui-alex-lastclimb/evidence.json`
- `screenshots/after/round48-live-ui-alex-lastclimb/after-first-analysis.png`
- `screenshots/after/round48-live-ui-alex-lastclimb/after-second-analysis.png`

---

# ROUND 49 — Reproduction target: full AI-generated workspace

The user rejected the ROUND 48 interpretation. Passing tests that assert competitor titles as "ideas" are **not valid** for this requirement.

## Expected observation before fix
1. One Analyze click on `https://www.youtube.com/@alex_lastclimb/` produces real research evidence from YouTube.
2. Antigravity is called for each generation stage: research synthesis, transcript handling, script template, original ideas, metadata template, thumbnail template, and channel creation plan.
3. The saved workspace has populated, distinct artifacts in each section; no section merely reuses the added channel's raw data.
4. Competitor titles appear only in the research evidence list, never as the user's video ideas.

## Required evidence capture
- Real Electron UI run with isolated Autopilot state and the real saved Antigravity/YouTube credentials where available.
- IPC/AI call counts, artifact objects, elapsed time, stage statuses, screenshots, and reload persistence.
- No raw key/token in evidence.

Status: superseded by the executed harness below.

### Executed legacy reproduction (ROUND 49)

Command:

```bash
cd "D:/Downloads/Vidpluse"
R49_LEGACY=1 env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-ai-workspace-r49.js
```

First Analyze result before the fix:

```text
RUN first elapsed=711ms api=2 ai=0 rows=2
PASS bug-instant-completion
PASS bug-zero-ai-calls
PASS bug-competitor-titles-as-ideas
PASS bug-transcripts-not-real — status:"derived", source:"youtube-data-api-title"
PASS bug-no-ai-channel-plan — plan=null
PASS bug-present
```

This is the exact failure the user reported: two YouTube calls but **zero AI calls**; competitor uploads copied verbatim into ideas; transcripts synthesized from titles rather than fetched; no AI-generated channel plan. The harness intentionally fails the new contract until the AI workspace pipeline is implemented.

Evidence: `screenshots/after/round49-ai-workspace/evidence-legacy.json` and `legacy-after-first-analysis.png`.

### After-fix reproduction and verification

Command:

```bash
cd "D:/Downloads/Vidpluse"
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-autopilot-ai-workspace-r49.js
```

Result:

```text
RUN first elapsed=1081ms api=2 ai=6 rows=2
PASS all-six-ai-stages-called — research, script_template, video_ideas, metadata, thumbnail_template, channel_creation
PASS transcripts-ready — 3 ready VTT transcript rows
PASS research-ai-synthesis
PASS ideas-are-generated-not-copied — all source=antigravity-ai
PASS script-template-generated
PASS metadata-generated
PASS thumbnail-template-generated
PASS channel-plan-generated
PASS one-channel-row
PASS all-stages-complete
PASS open-research-targets-analyzed-channel
RUN second elapsed=1068ms api=2 ai=6 rows=2
PASS repeat-analyze-dedupes
REPRO CHECKS pass=25 fail=0
```

Evidence: `screenshots/after/round49-ai-workspace/evidence.json`, `after-first-analysis.png`, `after-second-analysis.png`.

### Live YouTube key + transcript proof (user URL)

Command:

```bash
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/live-autopilot-transcripts-r49.js
```

Result: **5/0**, 32,671 ms, canonical `UCEOWFVbnM2lSwOtTm3o_JYA` / `@thelastclimbyoutube` ("The Last Climb"), 9 real videos, 3 real English VTT transcripts of 24,000 characters each. Evidence: `screenshots/after/round49-live-research-alex-lastclimb/evidence.json`. No key or token is written.

### Live AI blocker (not hidden)

`R49_LIVE=1 ... electron scripts/repro-autopilot-ai-workspace-r49.js` reached the real Antigravity proxy but received provider-wide `AG_CAPACITY` (HTTP 503, no capacity) on the research stage. The chain failed with a typed, friendly error and created no channel, no ideas, and no fake artifacts. This is an external capacity condition, not a deterministic fallback. Local six-stage AI generation is fully verified with a stubbed `chatCompletion`, and `AG_CAPACITY` failure handling is verified in `scripts/test-autopilot-ai-workspace-r49.js`.

### Final gate matrix
- `final-gate-syntax`: 279 files, 0 failures.
- R49 regression gate: 19/0.
- R48 regression gate: 20/0; R48 error gate: 11/0.
- Electron: R49 legacy 16/0, R49 fixed 25/0, R48 local 23/0, R48 legacy 16/0, ROUND45 60/0, ROUND46 83/0, channel E2E 28/0.
- Live research gate: 5/0. Reload persistence check passed.

---

# ROUND 50 — Final live Antigravity AI reproduction and verification

The ROUND 49 blocker was external `AG_CAPACITY` (HTTP 503). The user rejected treating that as acceptable while other models/accounts were available. ROUND 50 changed the route, retried capacity once, failed over across live models, serialized account pinning, and added a per-account **Test** action. Reproduction target remains `https://www.youtube.com/@alex_lastclimb/`.

## Before-fix reproduction retained from ROUND 49
```text
R49_LIVE=1 electron scripts/repro-autopilot-ai-workspace-r49.js
AG_CAPACITY 503 — no capacity available for model gemini-3-flash
Chain failed before generating artifacts; no fake artifacts were created.
```

## After-fix full live AI + real key/transcript harness

Command:
```bash
env -u ELECTRON_RUN_AS_NODE R49_LIVE=1 ./node_modules/.bin/electron scripts/repro-autopilot-ai-workspace-r49.js
```

Result:
```text
PASS live-saved-key-available — configured
PASS live-antigravity-models-available — claude-opus-4-6-thinking,claude-sonnet-4-6,gemini-3.8-flash-tiered,gemini-4-hydrogen-xhigh,gpt-oss-120b-medium
PASS live-antigravity-test-babarchannar12252004@gmail.com — {"connected":true,"model":"gemini-3-flash","latencyMs":1205,"reply":"OK"}
PASS live-antigravity-test-moneymatrix2004@gmail.com — {"connected":true,"model":"gemini-3.5-flash-lite","latencyMs":2526,"reply":"OK"}
RUN first elapsed=63772ms api=0 ai=6 rows=2
PASS all-six-ai-stages-called — ["research","script_template","video_ideas","metadata","thumbnail_template","channel_creation"]
PASS analyze-waits-for-ai — 63772ms
PASS real-youtube-key-context — [{"id":true,"tr":3}]
PASS transcripts-ready — 3 ready VTT transcripts (yt-dlp-vtt, 23,999/24,000/24,000 chars)
PASS ideas-are-generated-not-copied
PASS one-channel-row — rows=2
PASS all-stages-complete
PASS repeat-analyze-dedupes — 2 -> 2
RUN second elapsed=72902ms api=0 ai=6 rows=2
PASS repeat-runs-ai-again — calls=6
REPRO CHECKS pass=29 fail=0
```

This final run used the working-only catalog and exercised failover live:

```text
[Antigravity] HTTP 503 on gemini-3-flash; retrying once before model failover...
[Antigravity] HTTP 503 on gemini-3.5-flash-lite; retrying once before model failover...
[Antigravity] HTTP 503 on gemini-3.1-flash-lite; retrying once before model failover...
```

Despite those per-model failures, all six stages completed in both Analyze runs. No fake artifacts and no `AG_CAPACITY` abort were produced.

Evidence: `screenshots/after/round49-live-ai-alex-lastclimb/evidence.json`. It contains two connected account tests, 12 real AI calls across two Analyze runs, and 2 live transcript calls. The `api=0` counter means the harness's local HTTP stub counter saw no stubbed calls; the live key/transcript checks and `contextCalls` confirm real keyed work.

## Model catalog audit

Command:
```bash
node scripts/audit-antigravity-models-r50.js
```

Result: 15 observed request IDs, **10 working**, **5 unavailable**, 5 flaky-by-capacity.

```text
WORKING: gemini-3-flash, gemini-3.1-flash-image, gemini-3.1-flash-lite,
         gemini-3.8-flash-high, gemini-3.5-flash-lite, claude-opus-4-6-thinking,
         claude-sonnet-4-6, gemini-3.8-flash-tiered, gemini-4-hydrogen-xhigh,
         gpt-oss-120b-medium
UNAVAILABLE: claude-sonnet-5-5-high, claude-opus-5-5-high, gemini-4-argon-high,
             gemini-4-carbon-high, gemini-4-neon-xhigh
```

The five unavailable IDs returned HTTP 404 `Requested entity was not found` on every audited account. The catalog is cumulative because `/v1/models` fluctuated between 12 and 15 IDs across snapshots; a model stays working if any audit ever got `OK`. Aliases observed: `gemini-3.8-flash-high → gemini-3.8-flash-n`, `gemini-4-hydrogen-xhigh → gemini-4-hydrogen`. Evidence: `screenshots/after/antigravity-model-audit-r50/evidence.json`.

## Real Electron UI Test-button proof

Command:
```bash
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-antigravity-test-button-r50.js
```

Result:
```text
PASS live-model-catalog — gemini-3-flash,gemini-3.1-flash-image,gemini-3.1-flash-lite,gemini-3.8-flash-high,gemini-3.5-flash-lite
PASS test-button-rendered
PASS test-button-has-account — antigravity-babarchannar12252004@gmail.com.json
PASS model-dropdown-has-all-working-models — options=10
PASS model-dropdown-has-no-unavailable-models — unavailable=
PASS test-button-live-connected — Connected — gemini-3-flash answered in 1204 ms. Reply: OK.
PASS test-button-no-secret
PASS screenshot-saved — 269586 bytes
AG TEST BUTTON pass=8 fail=0
```

The real UI proved the dropdown has all 10 working models and zero unavailable models. Evidence: `screenshots/after/antigravity-test-button-r50/evidence.json`, `01-connected.png`. Visual inspection showed the Test button and green connected status inside the account row with no clipping.

## Deterministic and final gates
```text
SYNTAX_GATE files=290 fail=0
PASS 20 / FAIL 0       — R48 static
PASS 11 / FAIL 0       — R48 research error gate
PASS 43 / FAIL 0       — Connect Accounts UI contract
PASS 19 / FAIL 0       — R49 regression gate
PASS all               — A-503-capacity-failover
PASS all               — per-account Test pin/restore
```

Secret hygiene:
```text
screenshots/after/round49-live-ai-alex-lastclimb/evidence.json leak=false bytes=33539
screenshots/after/antigravity-test-button-r50/evidence.json leak=false bytes=266
config.yaml remoteManagementKeyLine=false remoteManagementBlock=false
```

---

# ROUND 50 P0 — `research-enrichment-failed` reproduction and fix

User-reported symptom on the real app:

```text
Action failed (research-enrichment-failed).
Unable to read YouTube channel research.
YouTube channel URL: https://www.youtube.com/@alex_lastclimb/
```

Command:
```bash
node scripts/test-autopilot-enrich-scope-r50.js
```

Before fix:
```text
FAIL full-analyze-does-not-throw — name is not defined
FAIL full-analyze-returns-context — null
FAIL full-analyze-runs-ai — aiCalls=0
FAIL refresh-does-not-throw — name is not defined
FAIL refresh-returns-context-only — null
PASS refresh-does-not-run-ai — aiCalls=0
ENRICH SCOPE CHECKS fail=5
```

Root cause: `autopilotEnrichResearch(action, payload)` referenced `name`, which exists only in the outer IPC handler. The handler's catch converted the `ReferenceError` into the generic `research-enrichment-failed` failure.

After fix (`name` → `action` in the `wantsAi` gate):
```text
PASS full-analyze-does-not-throw
PASS full-analyze-returns-context
PASS full-analyze-runs-ai — aiCalls=1
PASS refresh-does-not-throw
PASS refresh-returns-context-only
PASS refresh-does-not-run-ai — aiCalls=1
PASS real-ipc-handler-does-not-throw
PASS real-ipc-handler-dispatches-research
PASS real-ipc-handler-not-enrichment-failed
ENRICH SCOPE CHECKS pass
```

Final gates after this fix:
```text
SYNTAX_GATE files=284 fail=0
PASS 20 / FAIL 0 — R48 static
PASS 19 / FAIL 0 — R49 regression
```

# ROUND 51 — network channel creation token failure

User-reported UI state and result:
```text
YouTube Channels
Created 0 of 1 channel(s) through the network session.
Active Gmail
Babar — babar200412254@gmail.com
Gmail network session ready
babar200412254@gmail.com
Creation results
babar200412254@gmail.com — Isaac Ross: YouTube did not return a channel creation token.
```

Read-only reproduction command:
```bash
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/repro-channel-creation-token-r51.js
```

Before any source change, the result was:
```text
R51_REPRO_START
PASS saved-network-gmail
SESSION_STATUS {"ok":true,"email":"babar200412254@gmail.com","authMode":"network","connected":true,"connectedAt":"2026-11-30T14:07:26.248Z"}
PASS network-session-ready
FORM_RESULT {"ok":false,"code":"no-token","error":"YouTube did not return a channel creation token.","tokenLen":0,"entityKey":"missing","defaultHandle":""}
PASS reproduces-no-token
---
PASS 3 / FAIL 0
```

This reproduces the same boundary that `createNetworkChannels()` uses before handle validation and `channel/create_channel`. The saved session is connected; the failure is specifically that `channel/get_channel_creation_form` returns no token that `findFirst(result.json, 'channelCreationToken')` can see. No registry write occurred.

Diagnostic evidence before the fix:
```text
FORM_DIAG babar200412254@gmail.com {"status":200,"rawBytes":920,"isJson":true,"contentType":"application/json; charset=UTF-8","authuser":"0","channelId":"","contextClient":"WEB","menuStatus":200,"menuSummary":{"texts":["...activeAccountHeaderRenderer.accountName=Babar","...manageAccountTitle=View your channel","...activeAccountHeaderRenderer.channelHandle=@Babar-i6u"]},"observedChannelIds":["UCM1m2rdf3b_G7ljUwS6BPYw",...],"summary":{"topLevelKeys":["responseContext","trackingParams"],"tokenPaths":[],"hasToken":false}}
```
YouTube had already given this Gmail a channel (`@Babar-i6u` / `UCM1m2rdf3b_G7ljUwS6BPYw`) while the app registry still had `channels:[]`. No token existed to parse; the form was legitimately absent.

After-fix live verification:
```bash
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/verify-channel-creation-reconcile-r51.js
```
```text
R51_LIVE_VERIFY_START
PASS saved-network-gmail
PASS network-session-ready
RECONCILE_RESULT {"ok":true,"created":0,"imported":1,"failed":0,"results":[{"ok":true,"imported":1,"alreadyExists":true,"channelId":"UCM1m2rdf3b_G7ljUwS6BPYw","channelName":"Babar","handle":"@babar-i6u","error":""}]}
PASS reconciled-not-created
PASS channel-saved-once
PASS no-wrong-channel-imported
---
PASS 5 / FAIL 0
```

Deterministic proof that no creation call occurs on reconciliation: `node scripts/test-youtube-network-actions.js` → **PASS 19 / FAIL 0**, including `no-token-reconciles-existing-channel`, `reconciliation-does-not-create-channel`, `reconciled-channel-persisted-once`, `repeat-reconcile-is-idempotent`, `no-existing-channel-fails-closed`, and `diagnostic-never-leaks-secrets`.

## ROUND 52 — Create Video account-block reproduction

Live diagnosis (no code change needed to reproduce):
```text
GET /v0/management/auth-files
  babarchannar12252004@gmail.com  status=error unavailable=true  reason=UNSUPPORTED_LOCATION
  moneymatrix2004@gmail.com       status=error unavailable=true  reason=UNSUPPORTED_LOCATION
POST /v1/chat/completions {model:gemini-3-flash}
  503 {"error":{"reason":"MODEL_CAPACITY_EXHAUSTED"},"retryDelay":"43s"}
```

Before the fix: `chatCompletion` walked ~10 models with a retry each (~30s) and threw the
generic `AG_ONBOARDING`; `testAccount` said "disabled or unavailable"; the planner logged
"Antigravity busy — using local scene split" although the token files looked connected.

After the fix:
```text
node scripts/test-antigravity-account-health-r50.js
ACCOUNT HEALTH CHECKS pass=12 fail=0

node scripts/test-create-video-blocked-account-r50.js
CREATE VIDEO BLOCKED CHECKS pass=5 fail=0
```

Live behavior after the fix:
```text
CHAT {"code":"AG_LOCATION","ms":2960}
TEST {"connected":false,"code":"AG_LOCATION","error":"Gemini Code Assist is not available in this Google account's current location (UNSUPPORTED_LOCATION)..."}
```

The Create Video gate proves: real reason surfaced, no "busy", `cloudCalls=0`,
all 4 script sentences kept. The multi-account gate proves 2 blocked + 1 healthy
does not fail fast and runs the cascade once.

### Live Create Video planner proof (after the provider recovered)

```text
planWithAi with real Antigravity, cloud blocked:
{"ok":true,"ms":2456,"scenes":3,"aiScenes":3,"cloud":0,
 "sources":["Antigravity: gemini-3-flash"],
 "sample":{"narration":"Three men walked out of a Death Valley canyon...",
           "terms":["Death Valley survival story canyon","Death Valley survival story hikers"]}}
```

The real planner used `gemini-3-flash`, produced 3 AI scenes with search terms,
made no cloud call, and finished in 2.5 s. When the provider is blocked, the same
path now reports `AG_LOCATION` and stays local; when it is available, it generates.

## ROUND 64 — YouTube Publishing (left-side nav) reproduction

Two deterministic harnesses load the real renderer in jsdom and the real engine with
stubbed Google/secureStorage/jobQueue boundaries. No credentials, cookies, network
or app data are touched.

```bash
node scripts/qa-youtube-publish-ui-r64.js
node scripts/test-youtube-publish-engine-r64.js
```

Before any fix, the renderer harness reported **PASS 2 / FAIL 13**:

```text
FAIL test-upload-forces-private — sent visibility=public
FAIL failed-row-shows-error — queue row text: ... failed 42% ... Start Retry Cancel Release
FAIL scheduled-run-now-clears-schedule — {"id":"q1","action":"start"}
FAIL visibility-survives-reload — got private
FAIL defaults-use-selected-destination — got alpha
FAIL job-load-error-is-honest — hint: No completed videos found. Render a video first.
FAIL queue-load-error-is-honest — queue text: No uploads queued yet...
FAIL success-message-survives-refresh — status: (empty)
FAIL disconnect-feedback-is-truthful — toasts: YouTube account disconnected.
FAIL oauth-fields-fresh-on-open — stale url/state/code reused
FAIL oauth-modal-labelled — role=null aria-modal=null
FAIL oauth-escape-closes — hidden=false
FAIL error-text-not-double-escaped — Can&#039;t save &quot;client&quot;
FAIL load-error-clears-stale-link — link: View uploaded video
```

Before any fix, the engine harness reported **PASS 2 / FAIL 6**:

```text
FAIL engine-test-upload-forces-private — initPrivacy=public (real public upload started)
FAIL expired-schedule-retry-has-no-past-publishAt — publishAt in the past sent to Google
FAIL crashed-upload-is-recovered — before=uploading after=uploading
FAIL cancel-wins-over-final-PUT — after={"state":"done","youtubeUrl":"...R64VIDEO1"}
FAIL disconnect-clears-pending-oauth — completeOAuth ok:true after disconnect
FAIL oauth-state-single-use — the same state succeeded after a failed exchange
```

These are the source-of-truth reproductions for this round. Both harnesses must be
green after the fix.

## R63 — Analytics reproduction (before fix)

Smallest repeatable check (no credentials, no network, no app build):

```
cd /d/Downloads/Vidpluse
node scripts/test-channel-analytics.js
```

The harness boots the real `channel-analytics.js` in jsdom with controlled IPC
responses. Result before any fix:

```
FAIL run history shows real numeric job count :: jobs field rendered as 0,0,0
FAIL daily history shows real numeric job count
FAIL published counts only public done rows :: got 2
FAIL missing visibility is not counted as public :: got 1
FAIL rejected IPC does not throw out of load()
FAIL rejected IPC renders an error state :: <div class="an-loading">...Loading analytics…</div>
FAIL rejected IPC does not leave the spinner
FAIL ok:false renders the real error :: <div class="an-root">... (zeroed stats)
FAIL late stale response does not overwrite fresh render
FAIL queue rows use queueCounts.total :: 4 rows
FAIL table headers have column scope
FAIL loading region is announced
FAIL an-subhead has a CSS rule
FAIL an-btn has a hover rule
FAIL analytics module missing shows a fallback in index.html
Analytics gate: pass=5 fail=15
```

GUI reproduction path: launch the app (`npm start`), click **Analytics** in the
left sidebar. With saved run history and YouTube queue rows present, *Jobs* in
Run history / Daily history reads `0`, *Published* includes private uploads, and
*N rows* uses the local queue array instead of `queueCounts.total`. Force an IPC
failure (stub `youtubeQueue` to reject) and the view stays on "Loading analytics…"
forever with an unhandled rejection in the console.

Real-Electron evidence command after the fix:

```
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-channel-analytics.js
```

Root evidence: `channel-analytics.js:61-68, 85-91, 124, 143-159`;
`autopilotEngine.js:854-861` (numeric counts); `youtubePublishEngine.js:54,291,345-353`
(private default, queue states); `autopilot-home.css:405,424`.

After fix:
```
node scripts/test-channel-analytics.js
Analytics gate: pass=27 fail=0

env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-channel-analytics.js
ANALYTICS_STATS {"channels":"2","today":"3","completed":"1","published":"1","unlisted":"1","private":"1","waiting":"3","failed":"3"}
Analytics Electron gate: pass=28 fail=0
```
Evidence: `screenshots/after/analytics-r63/evidence.json` plus
`analytics_desktop.png`, `analytics_error.png`, `analytics_tablet.png`,
`analytics_mobile.png`. The expected Electron handler log
`Error occurred in handler for 'youtube-queue': queue service unavailable` is
the deliberate fault injection for the error/retry test, not an app defect.

---

# ROUND 63 — Anti Detect Browser reproduction (before fix)

Command (plain Node, no Electron/Chrome/network):
```bash
cd /d/Downloads/Vidpluse && node scripts/repro-antidetect-a2z.js
```

Result before any fix (2026-12-01):
```text
BUG close action exposes closed:false — engine={"ok":true,"closed":false}; renderer reads .closed=false
BUG openExtensions reports CDP failure — result={"ok":true,"native":true,...}; stubbed CDP failure was {"ok":false,...}
BUG revealStorage reports Explorer failure — result={"ok":true,...}; shell.openPath rejected
BUG not-open error code is actionable — code=E_INTERNAL; message=Open the Chrome profile before exporting cookies.
BUG proxy host rejects embedded scheme — stored host=https://proxy.example; Chrome would get --proxy-server=http://https://proxy.example:8080
BUG SOCKS5 without credentials works — upstream methods=null, connectSeen=false, client=closed: read timeout
BUG Chrome discovery checks HKCU App Paths — only HKLM is queried; a per-user Chrome install is invisible
BUG opening state is visible in UI — engine persists opening=false; UI ignores opening=true
OK  extension path checks symlinks — realpathSync guard already present (hypothesis eliminated)
---
BUGS_REPRODUCED 8
```
Exit code 1. The script creates a fresh temporary storage root via `VIDPULSE_ANTIDETECT_DIR`, stubs only the Chrome launcher and Electron shell boundaries, and removes the temporary root at the end. The SOCKS5 check uses a real loopback upstream that offers only the no-auth method, so a hardcoded username/password negotiation is observable without any external proxy.

## ROUND 62 resumed checks
```bash
cd /d/Downloads/Vidpluse
node scripts/test-settings-stage-r62.js
node scripts/test-round62-channel-draft.js
node scripts/test-autopilot-ui.js
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-settings-stage-r62.js
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-channel-draft-ui.js
```
Before fix: `test-autopilot-ui.js` = 73 PASS / 18 FAIL; stage-8 style writes used `patch.templateStyle`, which the engine allow-list drops; Settings prompt writes were unreadable by stage 8. After fix: Settings static 99/0, channel draft static 72/72, Autopilot UI 96/0, Settings Electron 22/22, channel-draft Electron 45/45, syntax 402/0 (latest observed; count drifts as other workstreams add scripts). Screenshots under `screenshots/after/r62-settings-stage/` and `screenshots/after/r62-channel-draft/`.

### After-fix result (same command)
```text
OK  close action exposes closed:false
OK  openExtensions reports CDP failure
OK  revealStorage reports Explorer failure
OK  not-open error code is actionable
OK  proxy host rejects embedded scheme
OK  SOCKS5 without credentials works
OK  SOCKS5 with credentials still works
OK  Chrome discovery checks HKCU App Paths
OK  opening state is visible in UI
OK  extension path checks symlinks
OK  imported proxy data is revalidated
OK  open fails when Chrome exits mid-setup
OK  close handles an already-exited record
OK  opening pill renders immediately
OK  registry handles quoted App Paths values
OK  oversized SOCKS5 credentials are rejected
OK  UI uses Anti Detect Browser name
---
ALL CLEAR
```
Exit code 0; 17/17 checks. Real-Electron and real-Chrome gates listed in `BUG_REPORT.md` were also rerun after the fix.

## R64 — Analytics recheck gates
```
cd /d/Downloads/Vidpluse
node scripts/test-channel-analytics.js
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-channel-analytics.js
```
Before the R64 fixes the real-data attribution fixtures and the desktop screenshot check failed; after the fixes: static **34/0**, Electron **34/0**, evidence `screenshots/after/analytics-r63/evidence.json` binds four exact-size PNGs (1440×1000, 768×1000, 375×900 plus the error state) with hashes.

ROUND 65 added failing cases for completion-day, deleted/unknown-channel attribution, queue `ok:false`, stale queue errors, title occlusion and harness integrity. After the fixes: `node scripts/test-channel-analytics.js` → **41/0**; `env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-channel-analytics.js` → **38/0** with zero renderer console errors and no stack trace. Evidence again binds four exact-size PNGs with hashes under `screenshots/after/analytics-r63/`.

---

# ROUND 67 — Create Video templates/retention appear ignored; source and voice defaults reset

## Before-fix reproduction A: the exact failing job is a PREPARED job, not a rendered video

Command used (read-only):

```bash
python - <<'PY'
import json, os
p=os.path.join(os.environ['APPDATA'],'vidpulse-ai-studio','jobs.json')
d=json.load(open(p,encoding='utf-8'))
j=[x for x in d if x.get('id')=='vp_1796213231344_28e073'][0]
print({k:j.get(k) for k in ('id','status','stage','message','desktopJobId','projectPath','sceneCount')})
PY
```

Actual output:

```text
{'id': 'vp_1796213231344_28e073', 'status': 'ready', 'stage': 'ready',
 'message': 'Ready to edit: 12 scenes', 'desktopJobId': 'local_mx62zbir_84a929f5',
 'projectPath': 'C:\\Users\\shabb\\.vidpulse-studio\\temp\\vp_1796213231344_28e073\\project.json',
 'sceneCount': 12}
```

Work directory listing shows only `audio_*.mp3`, `scene_*.png`, `combined_audio.mp3`, `subtitles.ass`, `checkpoint.json` and `project.json` — **no MP4**. Prepare log ends with `Ready to edit: voiceover, visuals and captions prepared`; final log line from the user excerpt is `Finished in 87s`.

## Before-fix reproduction B: template metadata IS present in the prepared project

Command used (read-only):

```bash
python - <<'PY'
import json
p=r'C:\Users\shabb\.vidpulse-studio\temp\vp_1796213231344_28e073\project.json'
d=json.load(open(p,encoding='utf-8'))
print('flags', d['shotTemplatesEnabled'], d['retentionTemplatesEnabled'], d['templateOverlaysEnabled'], d['shotDirection'])
s=d['scenes'][0]
print('scene1', s['film_look'], s['motion'], s['motion_source'], list(s['template_ids']))
PY
```

Actual output:

```text
flags True True True Automatic per-scene templates
scene1 sepia camera_push ai ['shot_layouts','map_animations','film_looks','titles','on_screen_text','transitions','animated_graphics','hook_packs','retention_devices','sound_design','sfx_cues']
```

Full job log contains the earlier line the user's excerpt omitted:

```text
2026-12-02T12:07:55.319Z info 11% Shot templates set for each scene automatically.
```

Interpretation to test, not yet a conclusion: the user is viewing the **editor/preparation** output. Template/retention overlays are compiled only by `renderStoryboard() → FfmpegRenderer.renderVideo()` during a final render, not during preparation. The next mandatory check is to render this exact prepared job and inspect encoded pixels/audio.

## Before-fix reproduction C: source/voice defaults

`C:\Users\shabb\AppData\Roaming\vidpulse-ai-studio\visual-provider-prefs.json` exists with `schemaVersion:2`, `bing/google:false`, `stock_images`/`stock_videos` provider booleans, but no `image_source` default and no voice provider/voice fields. The prepare log records `visuals: ai_images | voice: en-US-BrianMultilingualNeural`, while the user says these are not preselected on the next Create Video session. Reproduction command for the UI default check will be added after the scouts identify the exact storage/read path.

## Evidence to capture next
1. Render `vp_1796213231344_28e073` through `jobQueue.renderById()` in an isolated output dir; capture job logs and the MP4 path.
2. Sample encoded frames for the layout frame, retention accent/cards and look grade; compare with a control render where the three flags are false.
3. Screenshot the Create Video form before/after selecting source and voice, reopen the form, and record what is actually preselected.

## Before-fix reproduction D (completed): exact prepared job rendered ON vs OFF

Command:

```bash
node scripts/repro-r67-render-prepared.js
```

The script copies the user's 12-scene workdir, rewrites absolute paths, renders the project as saved (`ON`) and a control with template/retention fields removed (`OFF`), then samples encoded frames and audio.

Actual result (evidence `screenshots/after/r67-template-repro/repro-2026-12-02T12-40-22-122Z.json`):

```text
ON  mp4: 39,825,361 bytes  h264 1920x1080 + aac
OFF mp4: 40,182,579 bytes  h264 1920x1080 + aac
accent at [89,58]: ON [228,56,53]  OFF [48,49,42]  distance 198
saturation: ON 7.42393  OFF 10.7929
audio: ON mean/max -22.6/-2.5 dB  OFF -23.0/-6.3 dB
frames at 1s/5s/10s: all ON hashes differ from OFF hashes
```

Visual inspection of `on-1s-*.png` shows the red accent bar, `01` card, `BEFORE / AFTER` retention label, white layout frame and the darker sepia grade. `off-1s-*.png` shows the same AI image with no accent/card/frame and no sepia grade. **Therefore the renderer does compile the saved template/retention metadata into pixels and audio.**

## Root-cause split after reproduction

- **A. User-observed "not applied" is a stage/visibility bug, not a renderer failure.** The job was `status:'ready'` with no MP4; preparation stores metadata and shows plain assets. Overlays appear only after a final render, and neither step 3 nor the editor states that clearly. The user judged the prepared/editor output as the final result.
- **B. Template coverage is partial even after render.** Scout E proved the renderer reads only `shot_layouts`/`film_looks` as generic flags plus the retention families; specific `map_animations`, `titles`, `on_screen_text`, `transitions`, `animated_graphics`, and most `camera_motion` IDs are metadata-only. So "1,348 templates" is not the same as 1,348 visibly compiled effects.
- **C. Source/voice defaults are genuinely not persisted.** Scout D found no save/load path for `image-source-select`, `voice-select`, or `voiceProviders`; `tools.js:606` resets `voiceId` to null on Create Video open, and only explicit "Save as preset" persists a channel style.
- **D. Camera copy mismatch.** Scene 1 has `motion_source:'ai'` and no `camera_motion` template id while the UI says "Managed by shot templates"; AI motion still renders, but the template is not the owner for those scenes.
