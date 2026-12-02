# APP_UNDERSTANDING.md — VidPulse AI Studio as it exists today

## Executive summary
- VidPulse AI Studio is a local-only Electron desktop app that turns a topic or pasted script into a rendered MP4 and, separately, uploads it to YouTube.
- The Autopilot Control Room is a 14-tab dashboard; adding a competitor channel only stores a name, and "research" is fabricated locally with hashes and templates.
- The daily "Start run" button writes bookkeeping rows into `autopilot-state.json`; it does **not** start the real video job queue, so no video is created and no upload happens.
- Create Video has a script field but no title field in Paste Script mode; a chosen title is derived from the first 100 characters of the script and can be overwritten by AI-generated metadata.
- Two external source trees (`a-b-v4`, `videosprint-final-stage-v1-main`) contain real implementations and template systems that can be extracted, but none are wired into this app yet.

## Table of contents
1. [What the app is and who uses it](#1-what-the-app-is-and-who-uses-it)
2. [Tech stack and entry points](#2-tech-stack-and-entry-points)
3. [Every user-facing feature today](#3-every-user-facing-feature-today)
4. [Pipelines and flows as they work today](#4-pipelines-and-flows-as-they-work-today)
5. [Data, state, and integrations](#5-data-state-and-integrations)
6. [The two external source trees](#6-the-two-external-source-trees)
7. [Known pain points, with evidence](#7-known-pain-points-with-evidence)
8. [Assumptions and scope of this audit](#8-assumptions-and-scope-of-this-audit)

---

## 1. What the app is and who uses it

VidPulse AI Studio is a Windows Electron desktop application for making faceless/automated YouTube-style videos without a first-party server. A user writes or pastes a narration script, chooses a voice and visual style, and the app builds a storyboard, voice-over, captions and an MP4. The user can then connect a YouTube account and upload the finished file.

The intended user in this audit is a channel operator who wants to study competitor YouTube channels and run many of their own channels daily with as few clicks as possible. That operator's desired workflow is:

```
paste competitor channel URL
  -> one click: full channel research + setup
  -> repeat for unlimited channels
  -> one daily Start button: create videos for each channel, one by one
  -> finished videos uploaded to YouTube automatically
```

**This workflow does not exist today.** The closest existing pieces are the Add Variety tab, the Research tab, the Jobs tab's "Start run", the Create Video form, and the YouTube Publishing view. They are separate systems.

## 2. Tech stack and entry points

| Area | Reality today | Evidence |
|---|---|---|
| Shell | Electron 33, `package.json` `main: bootstrap.js`, version 1.1.54 | `package.json:3,5,27-31` |
| Code root | `bootstrap.js` requires `ota/updater.pickCodeRoot()`; updater is local-only and always returns the bundled folder, so dev and installed app both use this working tree/asar | `bootstrap.js:31-35`, `ota/updater.js:58-69,105-125` |
| Renderer | Plain HTML/CSS/JS, no framework/bundler; `src/app/index.html` loaded by `main.js:264-266`; Lucide icons from CDN | `src/app/index.html:9,2471-2511`, `main.js:264-266` |
| Main process | `main.js` owns IPC, windows, engine instances; `preload.js` exposes `window.electronAPI` via `contextBridge` with `contextIsolation:true`, `sandbox:true` | `main.js:185-203`, `preload.js:8` |
| Engines | Plain CommonJS in `src/engine/`: job queue, local pipeline worker, ffmpeg renderer, voice engine, stock media, autopilot, YouTube publishing | `src/engine/` |
| Media tools | Bundled `bin/ffmpeg.exe`, `ffprobe.exe`, whisper-cli, Vosk model, proxy, Python helpers | `package.json:81-107`, `src/utils/binaries.js:14-29` |
| Network policy | Local-only: `config.apiBaseUrl = 'local://offline'`, first-party host blocked, third-party Google/Pexels/Pixabay/TTS allowed | `config.js:11-15`, `localOnly.js:14-28`, `apiClient.js:70-103` |
| Tests/harnesses | Plain Node scripts under `scripts/` plus real-Electron visual harness `scripts/qa-autopilot-visual.js`; no `npm test` script | `package.json:8-16`, `scripts/qa-autopilot-visual.js:10-12` |
| Build | electron-builder NSIS + portable 1.1.54 artifacts in `dist/` | `build-new-version.cmd:104-120`, `dist/` |

Run locally with `npm start` or `run.cmd` (`npx electron . --dev`). The app opens the Studio with a local offline session. Screenshots of the real UI were captured by the scout under `screenshots/audit-tmp/` (Autopilot Add Variety, Jobs, Research, Settings, Create Video script mode and JSON mode). The visual harness produced 42 shots but logged `STALE FRAME` and five zero-byte desktop PNGs, so the key screens were recaptured with an isolated Electron harness; the harness output is evidence of the UI, but its stale-frame behaviour is a QA issue in the harness itself.

## 3. Every user-facing feature today

### 3.1 Sidebar views (`src/app/index.html:839-878`)
Create Video (`generate`), Autopilot Control Room (`autopilot`), History, Jobs, Tools, Updates, YouTube Publishing (`youtube`), Settings, Antigravity, Help. `showView(name)` hides every `[id^="view-"]`, shows one pane, and calls per-view loaders (`index.html:2517-2587`).

### 3.2 Create Video (`index.html:1073-1093`, `dashboard.js`)
- **AI Topic mode:** user types a topic; `payload.topic` is sent, the worker generates a script.
- **Paste Narration Script mode:** only `#script-input` exists. `dashboard.js:2786-2792` sets `payload.topic` to `user_script.slice(0,100)` up to the first punctuation mark. There is no `title` key in the payload (`dashboard.js:2658-2676`).
- **JSON Input mode:** `#json-title-input` ("Video Title or Topic *") maps to `payload.topic` (`dashboard.js:2745-2746`); this is the only place a title-like value is typed.
- Voice, visual style, aspect ratio and other settings are chosen in the same form; submission calls `enqueueJob` via the desktop adapter, creating a real `vp_*` job.

### 3.3 Autopilot Control Room (`src/app/assets/js/autopilot-v2.js:11-15`, `index.html:2070-2088`)
Fourteen numbered tabs, in order:

| # | Tab | What it actually does today |
|---|---|---|
| 1 | Add Variety | Adds channels with `variety-add`; form asks for URL plus videos to study, transcripts, voice mode, gender, visual mode, avatar and unique voice; bulk add/import, unique voices, test mode, delete/restore all use `variety-*` actions (`ap-variety.js:163-232,490-571`). Research is **not** started. |
| 2 | Research | "Analyze channel" → `channels-research{id}` (`ap-research.js:365-366`). Result is locally synthesized. Wipe data / Test source / Export CSV reply "not available in this build" (`ap-research.js:505-507`). |
| 3 | Transcripts | Select top 3 → `transcripts-select`; retry → `channels-research`; Copy URL and Copy transcript work via clipboard (`ap-research.js:501-503,739-740`); CSV export is not wired (`ap-research.js:505-507`). |
| 4 | Niche choice | Suggest angles → `angles-suggest`; use selected angle → `niche-pick`, optionally create a child channel (`ap-channels.js:210-253`). |
| 5 | Script template | Save raw prompt patch → `template-save` (`ap-content.js`/`ap-channels.js`). |
| 6 | Video ideas | Generate ideas → `ideas-generate`; approve/reject/archive → `ideas-update`; "Open Create Video" is a handoff to `showView('generate')`; "Run in this order" calls `run-start` (`ap-content.js:272-291,406-424,752-769`). |
| 7 | Metadata | "Generate metadata" says it is not wired in this view; save patch via `metadata-save` (`ap-content.js:867-869,510-528`). |
| 8 | Thumbnail Template | Save patch via `thumbnails-save`; "Run connection tests" → `test-all`; one-off "Video title" field belongs to this tab, not Create Video (`ap-content.js:581-592,914-921`). |
| 9 | Channel creation | `channels-add`, `channels-research`, brand name/description/logo/banner generation via `brand-generate` (deterministic text), `brand-create`, `channels-delete` (`ap-channels.js:503-673`). |
| 10 | Jobs | "Start run" → `run-start`; Pause/Resume/Stop → `run-control`; retry/remove use job bridges with IDs that never match autopilot rows. Claim: "Publishing is On: completed runs are queued for upload" (`ap-ops.js:228-335,365-369,399-428`). |
| 11 | Publishing | Read-only link to the separate YouTube Publishing view; `bind` is empty (`ap-ops.js:392-431`). |
| 12 | Run history | Refresh → `run-history`. |
| 13 | Daily history | Date + Refresh → `daily-history`; no daily Start button. |
| 14 | Settings | Save settings → `settings-update`; connection tests → `test-all`; export channel → `export-channel` (`ap-ops.js:662-709`). |

There is no "one daily Start" button in the Autopilot Control Room. The only Start button is inside tab 10 and calls `run-start{}` with no channel iteration.

### 3.4 YouTube Publishing (`youtube-publishing.js`, `youtubePublishEngine.js`)
User saves an installed-app OAuth client JSON, connects a Google account, adds a destination, selects a **completed** job, types a title (again), and clicks "Add to queue" (`youtube-publishing.js:849-859,911-932`). A 30-second timer uploads one queued row at a time via resumable upload.

### 3.5 Other views
History, Jobs, Tools, Settings, Antigravity and Help exist and are documented in `CONTRACT.md`; they are not part of the target flow except that My Jobs is where a real video is rendered and downloaded.

## 4. Pipelines and flows as they work today

### 4.1 Adding a competitor channel (today)
```
User pastes URL into tab 1 (or tab 9)
  -> variety-add / channels-add
  -> regex extracts @handle from URL (autopilotEngine.js:99-109,630-650)
  -> channel row pushed to autopilot-state.json
  -> NO network call, NO transcript, NO research
  -> separate manual click in tab 2: channels-research
       -> buildResearch() fabricates 8 titles, hashed view counts,
          canned transcripts and insights (autopilotEngine.js:175-243)
       -> cached in channel.research (autopilotEngine.js:692-695)
  -> further manual clicks: transcripts-select, angles-suggest, niche-pick,
     brand-generate x4, brand-create, ideas-generate, approve ideas,
     template-save, metadata-save, thumbnails-save, schedule setup
```
A real YouTube analyser exists in the external `a-b-v4` tree (`Brain/Autopilot/youtube_analyzer.py:235`) but is not called by this app.

### 4.2 "Start run" (today)
```
User clicks Start run in tab 10
  -> IPC autopilot-action('run-start', {})
  -> autopilotEngine.js:922-956:
       pick channels with auto !== false
       read channel.schedule.videosPerDay (NOT the top-level videosPerDay)
       pick top ideas (approved first) up to perDay
       push {id, channelId, title, status:'queued', stage:'script'} into state.jobs
       mark those ideas 'used'
       finalizeRun('idle', {jobs})   <-- immediately, at :953
  -> state.run.status = 'idle', finishedAt set, history/daily rows written
  -> NO call to jobQueue.enqueue
  -> NO video, NO render, NO upload
```
`run-control` pause/resume/stop only flips those bookkeeping rows (`autopilotEngine.js:958-992`). The scheduler (`autopilotScheduler.js:59-109`) ticks every 60 s, checks `state.enabled` plus `schedule.days/times`, and calls the same inert `run-start` for one channel per tick. Its `fired` Set is in memory only (`autopilotScheduler.js:12`), so a restart can repeat a slot. Default channels have empty `days`/`times` (`autopilotStore.js:149-166`), so scheduled runs normally never fire at all.

### 4.3 Real video creation (today, manual)
```
Create Video form
  -> desktop-adapter builds payload (topic/script, voice, style, ratio)
  -> enqueueJob IPC (main.js:724) -> jobQueue.enqueue (jobQueue.js:187-207)
       job {id:'vp_*', title from payload.topic, task:'prepare', status:'queued'}
  -> jobQueue.kick -> runPrepare (jobQueue.js:619-655)
  -> localPipelineWorker.prepareStoryboard (localPipelineWorker.js:192-284):
       script -> scene split -> local job authorization (credits fake/unlimited)
       -> AI scene planning (Antigravity/local fallback; 2 tries per chunk)
       -> YouTube details/title (AI may overwrite chosen title)
       -> voice synthesis (VoiceEngine.synthesizeAll)
       -> STT alignment (failure tolerated)
       -> AI images/videos or stock media (Stock.fetchSceneAssets)
       -> captions (SubtitleGenerator.generateAss)
       -> thumbnail + project.json
       -> checkpoint.json written per stage
  -> status 'ready' -> user renders -> runRender (jobQueue.js:657-688)
  -> FfmpegRenderer.renderVideo (localPipelineWorker.js:1447-1546)
  -> status 'completed' with videoPath in jobs.json
```
Retries/resume: `checkpoint.json` plus stage flags; on crash `JobQueue.init` marks interrupted prepares `failed` ("Press Retry") and interrupted renders back to `ready` (`jobQueue.js:43-68`). This is a working, resumable system — the problem is that Autopilot never calls it.

### 4.4 YouTube upload (today, manual)
```
User opens YouTube Publishing
  -> selects a completed vp_* job
  -> types the title again (or falls back to job.title -> 'Untitled video')
  -> youtubePublish({jobId, destinationId, metadata})
  -> publish() pushes row into youtube-queue.json and kicks 30s timer
  -> processQueue -> getAccessToken -> uploadVideo (resumable, 4MB chunks)
  -> row done with youtubeUrl; failures become failed/cancelled
```
`resolveJob` requires a real `jobQueue` job with `status === 'completed'` (`youtubePublishEngine.js:688-708`), so an Autopilot `job-*` row can never be uploaded. `publishing.enabled` is stored (`autopilotEngine.js:460-464`) but never read by any engine.

### 4.5 Connection graph today
```
Add Variety tab ──> autopilot-state.json (channels)
Research tab ─────> autopilot-state.json (fake research)
Ideas tab ────────> autopilot-state.json (ideas)
Jobs tab Start ───> autopilot-state.json (state.jobs)   ✗ dead end

Create Video ─────> jobQueue / jobs.json ──> localPipelineWorker ──> MP4
                                              │
YouTube Publishing ──(manual)────────────────┘ (completed jobs only)
```
There is no arrow between `autopilot-state.json` and `jobs.json`, and no arrow from a completed render to the YouTube publish queue.

## 5. Data, state, and integrations

| Store | File | Shape/behaviour |
|---|---|---|
| Autopilot | `autopilot-state.json` | `schemaVersion:1`, channels, deletedChannels, ideas, jobs, run, publishing, history, daily, prompts, settings. Atomic tmp+rename writes (`autopilotStore.js:215-237`). Any version mismatch or corrupt JSON resets to defaults (`autopilotStore.js:203-213`). |
| Real jobs | `jobs.json` | `vp_*` jobs, status/stage, videoPath, thumbnailPath. Plain `writeFileSync`, not atomic (`jobQueue.js:725-737`). |
| YouTube | `youtube-queue.json`, `youtube-destinations.json`, encrypted OAuth client/accounts | Queue states `queued/scheduled/uploading/done/failed/cancelled`; safeStorage fail-closed (`youtubePublishEngine.js:40-45,95-105`). |
| Stock keys | `stock-media-keys.json` | `enc:<base64(safeStorage)>`; booleans only to renderer (`stockMediaEngine.js:127-165`). |
| Licence/session | `license.json`, `auth.dat` | Local master-key HMAC; `auth.dat` has plaintext fallback when safeStorage unavailable (`main.js:617-634`). |
| Logging | `userData/logs/main-errors.log` (2 MB rotation), per-job logs in `jobs.json`, autopilot `log`/`state`/`run` events | Autopilot logs are emitted but not persisted (`autopilotEngine.js:153-166`); errors disappear on restart. |

Integrations allowed today: Google/YouTube OAuth and Data API v3, Pexels, Pixabay, TikTok/Google Vids/Speechma TTS, Antigravity local proxy. First-party VidPulse endpoints are blocked. Videosprint's Supabase and a-b-v4's anti-bot/cookie machinery are not present in this app.

## 6. The two external source trees

Both trees were added to scope by the user and were read-only audited. They are **not** part of the running app.

### 6.1 `E:/Muhammad Babar/DESKTOP-EGN72E6/Data/C/Users/Muhammad Babar/Documents/GitHub/a-b-v4` (also present as `D:/Downloads/a-b-v4`)
A large Python/Flask application. Relevant real implementations:

- `Brain/Autopilot/youtube_analyzer.py:63-315` — resolves URL/@handle/channel ID, fetches video ids/stats, downloads transcripts with yt-dlp and 30/60/120 s backoff, writes ranked analysis and upload timetable.
- `Brain/Autopilot/autopilot.py:5101-5125` `_analyze_all` — one-click research → transcripts → phase1/2/3 → template → thumbnail chain; `:9806-9850` `/api/run/start-multi` sequential multi-channel worker; `:2317-2318,8182` `queue_submitter` bridge to real render jobs; `:5938-5980` `_publish_finished_job` auto-upload on completion.
- `Brain/Autopilot/template_studio.py:6-152` + `template_routes.py:13-132` — versioned `autopilot-template-v1` JSON with script/visual/thumbnail kinds, preview and import/export. `data/autopilot.json` holds 43 thumbnail templates and 0 script/visual templates.
- `Brain/Autopilot/niche_angle.py:268-315` title formulas/quality; `day_run.py:38-181` day plan, research freshness, title variants; `output_package.py:52` writes title/description/tags into `metadata.md`.
- `Video Templates/data/presets.json` (57 rows), `style_presets.json` (6 style families), `catalog.json` (8 categories); `VISUAL TEMPLATE/*.txt` ~16 plaintext visual prompts.
- **Do not port:** `server.py` (1.2 MB monolith), `accounts/`, `saved_settings/*cookies.json`, `flow_accounts.json`, `ext_profiles.json`, `gcloud_auth.py`, `how-to/01-06` reCAPTCHA/cookie guides, generated videos and caches.

### 6.2 `D:/Downloads/videosprint-final-stage-v1-main (1)/videosprint-final-stage-v1-main`
A React 19 / TanStack Start / Vite TypeScript app with a local SQLite mode (`README.md:55-81`). Relevant real implementations:

- `src/lib/templates.ts:6-99,352-503` — 8 categories, ~10-31 bases each, `TEMPLATES` record, `pickForScene` scorer with favourites/locks/tags and an 800-entry cache, plus exact CSS `motionStyle`/`lookFilter` strings. `roadmap.md:174` claims 1,348 verified styles.
- `src/components/TemplateGallery.tsx:90-181` — click-to-preview, "Suggestions for this line", Use/Selected and ★ pin; `src/lib/template-favorites.ts:3-18` localStorage favourites.
- `src/lib/thumbnail-template.ts:5-143` — `ThumbTemplate` schema, labelled-text round trip, `fillThumbnailTemplate`, `parseTemplate` rejecting missing placeholders.
- `src/lib/autopilot.server.ts:366-367` and `src/lib/autopilot.functions.ts:510-626` — stored templates are actually filled into script prompts, `description_template`, tags and `thumbnail_prompt` during production. This is the exact behaviour Vidpluse's template tabs lack.
- `src/lib/video.functions.ts:27-68` `createProject` accepts an optional `title` even for pasted scripts; `src/lib/youtube-upload.ts:104-120` preflight (title ≤100, description ≤5000, category 22).
- `src/routes/_authenticated/autopilot.tsx:781-836` `runAllChannels` one-click sequential multi-channel run with persisted queue; `src/lib/queue-runner.ts:1-59` one video at a time.
- **No working daily scheduler** (only a dead `cron-auth.ts`). **Do not port:** `rea/` verbatim third-party tree (GPL/Apache/MIT bundles per `AGENTS.md:18`), the 1,348 variants, the Python `local/google-flow-vids/` tree, or competitor-derived wording/logos.

## 7. Known pain points, with evidence

| # | Pain point | Evidence |
|---|---|---|
| 1 | One Start click produces zero videos | `autopilotEngine.js:922-956`, especially `:953` "Queueing is the whole run"; no bridge in `main.js:868-869` |
| 2 | Competitor research is fabricated | `autopilotEngine.js:175-243` (`hashInt` view counts, canned transcripts) |
| 3 | 14 tabs and 8 forced add-channel fields | `autopilot-v2.js:11-15`, `ap-variety.js:163-232` |
| 4 | No title field in Paste Script mode; title can be overwritten | `index.html:1073-1093`, `dashboard.js:2658-2676,2786-2792`, `localPipelineWorker.js:339-345,547-548` |
| 5 | Publishing "On" text is false | `ap-ops.js:399-413`, `youtubePublishEngine.js:688-708` |
| 6 | Templates are stored but never read by the pipeline | `autopilotEngine.js:911-920`; greps of `localPipelineWorker.js` find only `caption_template` |
| 7 | Scheduler can silently skip (empty days/times) or duplicate after restart | `autopilotStore.js:149-166`, `autopilotScheduler.js:12,59-109` |
| 8 | State reset on schema mismatch; jobs.json non-atomic | `autopilotStore.js:203-213`, `jobQueue.js:725-737` |
| 9 | Ideas are lost when a run is stopped | `autopilotEngine.js:946,985` |
| 10 | No visibility into spend/quota/retries | `apiClient.js:70-77`, `youtubePublishEngine.js:855` |
| 11 | Visible buttons respond "not available in this build" | `ap-research.js:505-507`, `ap-content.js:867-869` |
| 12 | Two `videosPerDay` fields; the one users edit is ignored | `autopilotStore.js:120,164`, `autopilotEngine.js:932`, `autopilotScheduler.js:80` |
| 13 | Unvalidated channel URLs and unbounded template imports | `autopilotEngine.js:99-109,507-527,630-649,656-660` |
| 14 | Stale upload rows and duplicate uploads | `youtubePublishEngine.js:991-995,1027-1031` vs a-b-v4 `youtube_publishing.py:294-333` |

## 8. Assumptions and scope of this audit

- **Mode:** the MODE placeholder was not filled in, so this audit is **ADVISE ONLY**. No product files were changed by this audit; the working tree already contained uncommitted Add Variety visual work (`git status` at intake: modified `autopilot-v2.css`, `style.css`, `ap-channels.js`, `ap-content.js`, `ap-ops.js`, `ap-research.js`, `ap-variety.js`; untracked `UI_*.md`, `screenshots/`, `scripts/qa-autopilot-visual.js`). Those changes are treated as today's UI reality and are out of scope for modification here.
- **Scope:** the target is the Autopilot Control Room, Create Video title capture, daily multi-channel run + YouTube upload, and directly connected flows. Whole-app suggestions are included only where they connect to that target. The two external trees are evidence sources for extractable features/templates, not code to vendor wholesale.
- **Evidence standard:** every finding cites a real file and line in the app or in the named source trees. Where scouts disagreed on line numbers (a-b-v4 has version drift; locally it also exists at `D:/Downloads/a-b-v4`), function names are given alongside approximate lines.
- **Known doc drift:** `CONTRACT.md` describes Round 9-12 intended behaviour (e.g. `run-start` as a run, OTA updates) that the current code does not implement; `PLAN.md` references old sibling worktrees. Where docs and code disagree, this document follows the code.
