# WIRING_MAP.md — Real connection map (ROUND 23)

Traced from actual source on 2026-11-29. Reference project: `D:/Downloads/videosprint-final-stage-v1-main (1)/videosprint-final-stage-v1-main`.

## 1. Shot templates

### Current path
`ap-home.js templateGallery()` → `home-template-pick` → `choicesFor(channel)[category] = template` → `home-apply-templates` → `autopilotEngine template-save` → `channel.template.shotTemplates` → `ap-home.js openCreateVideo()` → `shot-direction-input` / `shot-direction-source` → **`dashboard.js generateVideo()`** → `payload.shot_direction` → `main.js enqueueJob` → `localPipelineWorker.js shotDirection()` → planner prompt, AI image prompt, AI video prompt.

`dashboard.js setupShotTemplates()` provides an independent manual picker in Create Video. It stores the cached selection in `shot-direction-source` and writes `shot-direction-input` only while the switch is on.

### Verified breaks
- `index.html:15` loads `assets/js/desktop-adapter.js`, which overrides `Dashboard.generateVideo()`. Its payload builder (`desktop-adapter.js:152-175`) **does not copy `shot_direction` or `shot_templates_enabled`**. The Round 20 feature therefore never reaches the engine in the real desktop path.
- `localPipelineWorker.js` uses one global `shotDirection` string for the whole video. There is no per-scene auto resolution, no scene-kind scoring, and no `project.json` record of which template was applied to which scene.
- The UI shows “Use”, “Selected”, “Apply templates”, and “1 category selected”. The reference uses `null`/auto and resolves per scene through `pickForScene()`.
- `ffmpegRenderer.js` consumes `scene.motion` but has no film-look field; camera-motion and film-look templates are not applied to the rendered frame.

### Reference behaviour to port
`src/lib/templates.ts:340-405` — `scorer()`, `ranked()`, `pickForScene()`, `resolve(cat, choice|null, seed, scene)`. Choice `null` or `"auto"` means score from the scene’s text/context. `TemplateGallery.tsx` shows “Auto-choose” rather than a selected counter.

## 2. Autopilot visual mode

### Current path
`ap-home.js:12` draft default `visualMode:'inherit'`; `ap-home.js:198-201` a single `<select>` with `inherit`, `flow_vids_yt`, `youtube_clips`, `web`; `ap-home.js:463-466` saves it to `channel.visualMode`; `autopilotEngine.js:469-472,491,1113` whitelists/validates only the legacy mode list; `ap-home.js:532-541` maps it to ONE active Create Video card.

### Verified breaks
- `youtube_clips`, `flow_vids_yt`, `perchance`, `vids`, etc. do not exist in Create Video.
- Single `<select>` cannot express multi-select, although Create Video already supports it via `data-multi="1"` and a comma-separated `image-source-select` value (`index.html:1423-1451`, `dashboard.js:1151-1205`).
- `ap-home.js:26-32` already contains a mostly-correct `VISUAL_SOURCES` list; it is unused.

## 3. Presenter avatar

### Current path
`avatars.js` `AvatarPicker.choice` / `layout` → `payloadFields()` → `desktop-adapter.js:189-197` → `payload.avatar` → `localPipelineWorker.cleanAvatar()` (`localPipelineWorker.js:1329-1342`) → `project.json avatar` → `ffmpegRenderer.prepareAvatar()` and `renderSceneClip()` (`ffmpegRenderer.js:193-229,525-570,664-716`).

### Verified breaks
- VidPulse loops the avatar across the whole video. The reference overlays only the first 4 seconds at 0:00 and then every 40 seconds, video only, audio muted (`render/avatar.ts:1-27`, `render/render.ts:261-302`).
- No channel-level avatar upload/save exists in Autopilot. The reference saves `avatar_path` + `avatar_on` per channel (`_authenticated/autopilot.tsx:2548-2586`) and applies the 4s/40s rule at render time.
- Only the layout is persisted (`vp_avatar_layout`); the chosen clip is not restored on a later session.

## 4. Long-form scene pacing

### Current path
`index.html:1506-1526` three chips → `dashboard.js:464-533` maps `1/2/0` to fast/dynamic/whole sentence and sets `image_pacing` → `desktop-adapter.js:168` payload → `localPipelineWorker.js:772-848,2091-2143` prompts and local scene split.

### Verified breaks
- No UI appears above 25 minutes; no payload key, no pipeline branch, no stock-video cap.
- `localPipelineWorker.js:2069-2081` converts source strings but never checks a scene’s time position.
- Reference has `VPM_MIN=4` (`pacing.ts:28`) but **not** the user’s exact 25-minute rule; closest rule is `manualInterval()` 7s → 15s → 60s at minutes 3 and 11. The 25-minute/4-per-minute rule is new VidPulse behaviour, not a verbatim copy.

## 5. Harnesses / screenshots
Baseline captured with `VP_UI_PHASE=before env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-shot-template-ui.js` → `screenshots/before/shot-templates/` (16 PNGs, 18/18 checks, manual “Use” still present). New round harness `scripts/qa-round23-wiring.js` captures advanced visual sources, channel detail, step 3, avatar panel and long-script state at 1440/768/375.

## ROUND 24 — network-only visual sources (traced 2026-11-29)

### Real path today (D:\Downloads\Vidpluse)
```
Create Video step 3 cards (#visual-source-cards, hidden #image-source-select)
  -> dashboard.js:1152-1228 paint/toggle (adds #stock-key-status)
  -> dashboard.js:2751 payload.image_source
  -> desktop-adapter.js payload -> localPipelineWorker.js:2098 mediaSources()
  -> localPipelineWorker.js:1398 attachStockMedia()
       web       -> main.js:1174 WebSearchEngine.searchWeb() -> Bing + DuckDuckGo HTML scrape
       stock_*   -> main.js:1180 stockMediaEngine.search() -> Pexels/Pixabay with stored keys
  -> project.json:imageSource + per-scene visual_source/media_source
  -> ffmpegRenderer.js scene.localAssetPath
Settings card #stock-keys-* -> dashboard.js StockKeysUI -> preload stockMediaKeysGet/Save
  -> main.js:924-925 -> stockMediaEngine key file in userData
Autopilot: ap-home.js VISUAL_SOURCES(4) + ap-variety.js VISUAL_MODES(9 legacy)
  -> autopilotEngine.js:473-485 normalizes legacy modes -> channel.visualMode
  -> ap-home.js:620-629 writes Create Video hidden input/cards
```

### Source reference (E:\...\a-b-v4) — verified, not assumed
- `Brain/vids_media/google_vids_stock.py:181-203` POST `docs.google.com/picker/v2/query` with **captured cookies + xtoken + x-client-pctx**. Not keyless.
- `Brain/scrapers/serper_search.py`, `pexels_scraper.py`, `pixabay_scraper.py` require API keys.
- Genuinely keyless plain-HTTP sources in that repo: `wikimedia_scraper.py` (Commons `api.php`), `nasa_scraper.py` (`images-api.nasa.gov`), `archive_scraper.py` (`archive.org/advancedsearch.php`), `innertube_search.py` (YouTube public Innertube key scraped from homepage).
- User decision 2026-11-29: **truly keyless** for Vidpluse — no keys, no cookies, no browser automation.

### Baseline evidence
`scripts/qa-round24-media-sources.js` before pass: 9 PNGs in `screenshots/before/round24-media/` at 1440/768/375. Measured state: 5 Create Video cards, no web-provider toggle, settings key card present, Autopilot legacy `visualMode` present.

### Target wiring after the fix (verified)
```
Create Video cards → #image-source-select → payload.image_source
  → localPipelineWorker.mediaSources() → attachStockMedia()
      web         → main.js media-search → Keyless.searchWeb()
                    ├─ Bing HTML scraper (enabled by default)
                    └─ Google Images keyless HTML parse → Commons/NASA fallback + warning
      stock_*     → stockMediaEngine facade → Keyless.searchStock()
                    ├─ photos: Wikimedia Commons → NASA
                    └─ videos: Wikimedia Commons → Archive.org
  → project.json:imageSource / per-scene visual_source → ffmpegRenderer
Settings "Visual sources" → VisualSourcesUI.load()
  → preload.visualProviderPrefsGet/Save → main.js handlers → visual-provider-prefs.json
Autopilot Analyze + Variety → the same five source values → autopilotEngine.normalizeVisualMode()
  → channel.visualMode → ap-home openCreateVideo() → Create Video cards
Removed: stock-media-keys-get/save IPC, StockKeysUI, key card, all Pexels/Pixabay key reads.
```
Verified with `scripts/test-stock-media.js` (16/16), `scripts/qa-round24-media-sources.js` (15/15), `scripts/qa-round24-live-media.js` (6/6 live providers, Google via labelled stock fallback).

## ROUND 27 — keyless Google Vids addition
```
videosprint reference (read-only)
  src/lib/vids-stock.server.ts + vids-stock-data.ts
        | port (no cookies/keys/sign-in)
        v
Vidpluse src/engine/gvidsStockEngine.js + gvids-stock-config.json
        v
keylessMediaEngine.searchWeb/searchStock/fetchSceneAssets
        ^                         |
        | prefs                   v
VisualSourcesUI nested chips -> visual-provider-prefs.json -> main.js IPC
        v
localPipelineWorker -> FlowImageEngine / ffmpegRenderer -> project.json
```
Removed from this round: manual-only Flow start; shared provider strip; letter-only style placeholders; long-form pacing paragraph; key-based wording in editor.

## ROUND 28B — pacing button and lock independence
```
#long-form-badge button -> #long-form-pacing-enabled -> localStorage -> generateVideo payload
-> desktop-adapter.js payload -> localPipelineWorker.applyLongFormPacing -> project.json
```
```
Visual style lock -> styleDetails(payload).style -> Flow style UI + "Visual direction:" prompt line
Character lock -> characterLockPrompt + payload.character_lock -> FlowImageEngine.generate({character})
                 -> #ccToggle ON + Character 01 input via CDP objectId -> Flow generation
```
The two locks are independent: style OFF does not disable character, character OFF does not attach a portrait, and neither switch gates the other.

## ROUND 29C — exact per-provider download path
```
Create Video source chips -> visual-provider-prefs.json -> main.js media-search
  web          -> Keyless.searchWeb   -> Bing proxy URLs | Google Picker images
  stock_images -> Keyless.searchStock -> Google Vids | Commons route ladder | NASA
  videos       -> Keyless.searchStock -> Google Vids | Commons 480p transcodes | Archive.org
        -> Keyless.download (allow-list + redirect re-check + attribution)
        -> real files on disk -> project.json / ffmpegRenderer
```
Commons route ladder: `en.wikipedia.org` MediaWiki API → `api.wikimedia.org` gateway → legacy `commons.wikimedia.org` → verified Commons CDN fallback index with a visible warning. Archive candidates are ranged-probed and sorted smallest-first before download. Evidence: `scripts/qa-round29-live-downloads.js` → `screenshots/after/round29-live-downloads/evidence.json` (8/8 jobs, 26/26 files).

## ROUND 31 — aspect-ratio wiring
```
Autopilot channel aspectRatio -> ap-home openCreateVideo -> Create Video ratio button
   -> #selected-aspect-ratio-input / Dashboard.selectedRatio
Create Video ratio button -> dashboard.js payload.aspect_ratio
   -> desktop-adapter.js payload.aspect_ratio -> main.js media-search ratio
   -> Keyless.searchWeb/searchStock aspectRatio -> media selection filter
   -> localPipelineWorker.fetchSceneAssets aspectRatio -> AssetManager -> ffmpegRenderer
```
Strict 16:9 path: known dimensions are ratio-checked; unknown images are range-probed via `probe_url`; Bing proxy URLs are frame-sized but qualified against the unsized thumbnail; Google Vids video clips carry the Picker's own 16:9 guarantee; non-matching assets are skipped with a warning. 9:16 and 1:1 stay permissive and are normalized by the renderer.

## ROUND 32 — installed-app Gmail OAuth client wiring (traced 2026-11-30)
### Pre-fix broken path (traced; now fixed)
```
Settings / Connect Accounts
  -> "Gmail / YouTube accounts" card ("Add Gmail" / "Connect Gmail")
  -> src/app/assets/js/antigravity.js:631-640 connectYouTubeAccount()
  -> window.electronAPI.youtubeOAuthStart({ destinationId })   // no clientJson, no setup field
  -> preload.js:157 -> main.js:1032 -> youtubePublishEngine.startOAuth()
  -> loadClient() -> readEncryptedJson('client')
  -> <storageDir>/youtube-oauth-client.enc
```
`storageDir()` is `VIDPULSE_YOUTUBE_DIR` / `VIDPULSE_SETTINGS_DIR` when set, otherwise Electron `app.getPath('userData')`, otherwise `~/.vidpulse-studio` (`youtubePublishEngine.js:115-123`). `bootstrap.js:31` always runs bundled code (`ota/updater.js:59-69`), so the failure is not an OTA code-root switch; it is a missing client in the launching app's storage folder. With no client, `startOAuth()` returns `no-oauth-client` at `youtubePublishEngine.js:514`, and the renderer shows "Save an installed-app OAuth client JSON first."

### Pre-fix broken save path (now fixed)
`youtubePublishEngine.saveOAuthClient()` exists at `:480-503`, and `youtube-publishing.js:660-683` calls `api.youtubeSaveClient({ clientJson })`, but before this fix:
- `preload.js` did not expose `youtubeSaveClient`;
- `main.js` did not register `youtube-save-client`;
- the Connect Accounts modal had no client-JSON field, so a fresh installed app could not save a client at the point of failure.

The YouTube Publishing modal worked around the missing channel by passing `clientJson` inline to `youtubeOAuthStart()` (`:698-702` → engine `:505-512`), which is why the profile-based working location could succeed once a JSON was pasted there.

### Implemented path (verified locally)
```
Connect Accounts -> Add Gmail
  -> youtubeStatus() -> enabled === false
  -> show installed-app OAuth client JSON field in #ag-ytc-client-modal
  -> youtubeSaveClient({ clientJson })
       -> main.js youtube-save-client -> engine.saveOAuthClient()
       -> safeStorage-encrypted youtube-oauth-client.enc
  -> youtubeOAuthStart({ destinationId })
  -> consent URL -> authorization code -> youtubeOAuthComplete()
  -> encrypted account entry -> Gmail card / YouTube Channels registry
```
Existing clients keep the current one-click path. Storage root, app identity, channel registry, account IDs, and upload logic are unchanged. The existing account under `E:\MAIN\YT Automate Work` is not copied, read, edited, or migrated.

## ROUND 34 — one-from-each provider path (verified)
```
qa-round32-one-from-all.js
  -> Keyless.searchWeb/searchStock (no stubs, no keys, no cookies, no cached result)
  -> provider identity assertion (Bing | Google Images | Google Vids Stock |
     Wikimedia Commons | NASA | Archive.org)
  -> Keyless.download (allow-list + redirect recheck + 429 retry + magic-byte validation)
  -> screenshots/after/round32-one-from-all/files/<job>/asset.<ext>
  -> evidence.json (8/8 jobs, 8/8 files)
```
Autopilot -> Create Video now dispatches the source `change` event, so `#image-source-select` and `AiImages.refreshPanel()` stay in sync. YouTube Channels form drafts and selected upload job/title are synchronized before every re-render. Strict 16:9 remains a production filter; 9:16/1:1 stay permissive for renderer scaling.

## ROUND 33 — user correction: network-only Gmail, no OAuth client JSON (traced 2026-11-30)
The user rejected the ROUND 32 client-JSON UX. The requested path is the one used in `E:\MAIN\YT Automate Work`: sign in once through YouTube/Google in a real window, capture the session, discover the Gmail from YouTube's own `account/account_menu` response, and show the Gmail in Connect Accounts / YouTube Channels. No user-supplied OAuth client JSON, no YouTube Data API key, and no cookie-file import.

### Reference facts (read-only from `E:\MAIN\YT Automate Work`)
- `NETWORK_ONLY_YOUTUBE_GUIDE.md:9-32`: network-only means HTTPS requests with cookies and captured request bodies; a mutation is applied by HTTP, not UI clicks.
- `:69-92`: the working account uses a persistent Chrome profile and domain-filtered YouTube cookies; duplicate `google.com*` SIDs caused 401 and were filtered out.
- `:122-148`: the working session is the saved profile plus cookies exported from the same context; YouTube's own Innertube key comes from all `ytcfg.set()` blocks in the Studio page (`:50-67`), not from Google Cloud.
- `channel_branding/research/account_menu.json:88-115`: `account/account_menu` returns `activeAccountHeaderRenderer.accountName` and `.email.simpleText`.
- `yt_channel_creator.py` and `Channel info/channel_info.py` use the same session + Innertube pattern for channel creation and reports.

### Current app gap
- `youtubeChannelManager.js:322-343` lists only OAuth destinations from `publisher.getStatus()`; a session-only Gmail has no registry/listed identity.
- `youtubeChannelManager.js:467-526` can capture a YouTube session but requires an existing email and never creates a Gmail account row.
- `antigravity.js` ROUND 32 asks for OAuth client JSON, which the user explicitly removed from the target UX.

### Target path
```text
Connect Accounts → Connect Gmail
  → ytcNetworkConnect() → ytc-network-connect IPC
  → connectNetworkAccount(): visible YouTube/Google sign-in window in an Electron partition
  → domain-filtered SID/SAPISID captured from that same session
  → HTTPS account/account_menu with YouTube's own page-derived Innertube key
  → Gmail email + name discovered, no user API key
  → encrypted ytc-sessions.enc + network account row in ytc-channels.json
  → ytcAccounts() shows the Gmail immediately in Connect Accounts / YouTube Channels
```

### Verified wiring after resumed close-out
- `src/app/assets/js/antigravity.js` — Connect Gmail calls `ytcNetworkConnect()` with no arguments and shows Toast progress/error; disconnect routes only `authMode:'network'` rows through `ytcNetworkDisconnect(payload)` and leaves OAuth rows on the existing path.
- `preload.js` / `main.js` — `ytcNetworkConnect` → `ytc-network-connect` and `ytcNetworkDisconnect(payload)` → `ytc-network-disconnect` remain the only new renderer/main channels for this flow.
- `src/engine/youtubeChannelManager.js` — network state is stored under `networkSessionKey(email)` (`network:<sessionKey(email)>`); `connectNetworkAccount()`, network account listing, network `getInfo()`, `bootstrap()` and `disconnectNetworkAccount()` all use that namespace. `disconnectNetworkAccount()` refuses non-network ids and only deletes the matching network registry row, network session and partition data.
- Regression coverage: `test-youtube-network-connect.js` 17/0 proves creator-session preservation and OAuth-row protection; `test-youtube-oauth-client.js` 13/0 and `qa-youtube-oauth-client.js` 18/0 prove the stale ROUND 32 UX is gone; Electron network 16/0 and channels 25/0 prove the real button → row → disconnect path.


### ROUND 37 — corrected network-only channel flow
```text
Connect Accounts → Connect Gmail
  → ytcNetworkConnect() → ytc-network-connect
  → visible Google/YouTube sign-in, continue=https://www.youtube.com/ (NOT Studio)
  → SID/SAPISID from the same Electron partition → encrypted ytc-sessions.enc
  → account/account_menu with YouTube's page-derived Innertube key
  → Gmail row in ytc-channels.json with authMode:'network'
  → Connect Accounts count + left sidebar YouTube Channels badge update

YouTube Channels (left taskbar item → showView('ytchannels'))
  → Info network    : ytcInfo → account_menu + creator/get_creator_channels
                      + channel_edit/get_channel_page_settings
                      + creator/list_creator_videos + public browse
  → Create network  : one or more rows → ytcNetworkCreateChannels()
                      → ytc-network-create-channels → get_channel_creation_form
                      → validate_channel_handle (suggestions/fallback)
                      → channel/create_channel → registry channels
  → Upload network  : selectVideoFile() → ytcNetworkUpload()
                      → ytc-network-upload → upload.youtube.com resumable start
                      → streamed finalize → studio upload/createvideo
                      → video_manager/metadata_update → registry uploads
```
All calls reuse `networkSessionKey(email)`. No OAuth client JSON, no YouTube Data API key, no Playwright/cookie import, no first-party VidPulse host.

## ROUND 39 — motion ↔ visual-source wiring (target map)
```text
Create Video step 3
  Camera motion cards (#anim-picker -> #animation-select)  --+
  Apply shot templates (#shot-templates-enabled) ------------+--> payload
  AI motion suggestions (#ai-motion-enabled, opt-in) ---------+
        |
        v
src/app/js/desktop-adapter.js  /  dashboard.js generateVideo()
        |  animation_effect + shot_templates_enabled + ai_motion_enabled
        v
main.js jobs-enqueue -> jobQueue.js -> LocalPipelineWorker.prepareStoryboard()
        |
        +-- planWithAi(): writes narration, search_terms, image_prompt, suggested motion
        +-- ShotTemplateEngine.resolveScenes(): template_ids, shot_direction, motion, film_look,
        |     motion_source (template | ai | manual)
        +-- makeAiImages(): image_prompt + motion cue -> Gemini / Flow
        +-- attachStockMedia(): search_terms (+ motion-aware retry query) -> keyless web / stock
        v
project.json (scenes frozen) -> FfmpegRenderer.buildVideoFilter()
        |  scene.motion wins over project animation_effect
        v
rendered MP4
```
Autopilot hands the same payload fields into Create Video via `ap-home.js openCreateVideo()`;
it has no separate camera-motion value. AI videos are absent (`apiClient.js` local-only rejection)
and are excluded from this map.

## ROUND 40 — traced TODAY (read-only scouts + lead verification)
```
Connect Accounts screen
  antigravity.js:391-421  Groq card (pattern to copy)
  antigravity.js:484-620  loadGroqKeyStatus / saveGroqKey / clearGroqKey / testGroqKey
  main.js:874-908          groq-key-status / -save / -test via groqKeyStore
  preload.js:69-71         groqKeyStatus / groqKeySave / groqKeyTest
  groqKeyStore.js          safeStorage, masked status, fail-closed
  => NO YouTube Data API key card, IPC channel or store exists today.

Autopilot control room
  ap-home.js:258-295      Analyze a YouTube channel form (#ap2-home-source)
  ap-home.js:548-616      analyze: channels-add -> channels-research -> angles-suggest
                          -> niche-pick -> ideas-generate -> template-save
  ap-channels.js:503-517  separate channel add form (#ap2-ch-source)
  autopilotEngine.js:651-670  channels-add stores display channel only
  autopilotEngine.js:719-738  channels-research uses local heuristics; no Data API
  autopilotEngine.js:952-996  run-start creates DISPLAY jobs with status:'queued'
  ap-ops.js:332,365       "Start run" -> helpers.action('run-start')
  => run-start never calls jobQueue.enqueue(); no MP4 is produced. testMode is a dead flag.

Real render path (exists but not reached by Autopilot)
  desktop-adapter.js:104-129,416  generate-btn -> enqueueJob(payload)
  preload.js:54 -> main.js:848 jobs-enqueue -> jobQueue.enqueue()
  jobQueue.js:203-223      prepares then renders via LocalPipelineWorker
  localPipelineWorker.js   planWithAi -> ShotTemplateEngine.resolveScenes ->
                           makeAiImages (Flow/Gemini) -> attachStockMedia ->
                           project.json -> FfmpegRenderer -> MP4
  keylessMediaEngine.js:471-529   web = Bing + Google Images in parallel;
                           stock fallback only when no web items; providers recorded.

Antigravity / Flow
  antigravity.js:424-476   AI engine + provider account cards, model routing
  localPipelineWorker.js:1953-1995 FlowImageEngine.generate for AI images
  main.js:913-921          flow-status/accounts/login/cookies IPC
  => accounts exist, but there is no dedicated thumbnail-generation call from Autopilot.

Quality checks
  autopilotEngine.js angles/ideas use heuristic scores; no idea/script/metadata/
  thumbnail quality report reaches the user or the run record.
```
The four scout reports agreed on the two High gaps above; lead re-read the cited lines to confirm them before writing this map.

## ROUND 38 wiring — recover and rename
```
Connect Accounts → Recover saved sign-in
  → ytcNetworkRecover() → ytc-network-recover → recoverNetworkAccount()
  → read cookies from persist:ytc-network-connect → persistNetworkIdentity()
  → account/account_menu → encrypted ytc-sessions.enc + authMode:'network' row in ytc-channels.json
  → listAccounts() → Connect Accounts count + YouTube Channels selector/badge

Connect Accounts → pencil rename
  → ytcRenameAccount({destinationId,name}) → ytc-rename-account → renameNetworkAccount()
  → registry row name → Connect Accounts row + YouTube Channels `Name — email` option
```
