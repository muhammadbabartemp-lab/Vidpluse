# MISSING_FEATURES.md — What is missing or half-working in VidPulse AI Studio

## Executive summary
- Best-in-class channel tools fetch real competitor data, set up a channel in one press, render a day's videos sequentially, and hand finished videos to upload; this app does none of the four.
- "Start run" writes bookkeeping rows and finalizes immediately (`autopilotEngine.js:922-956`); no `jobQueue.enqueue`, render or upload follows.
- Research is fabricated (`autopilotEngine.js:175-243`), the Publishing "On" label is false (`ap-ops.js:399-413`), and saved templates are never read by the pipeline (`autopilotEngine.js:911-920`).
- Two external trees hold working implementations of the missing behaviour, but they are evidence for named extracts, not code to vendor wholesale.
- Gaps are ordered by whether they block the daily workflow; the working checkpoint, upload queue, stock cache and gallery preview are listed at the end and must not be rebuilt.

## Table of contents
1. [MISS-01 Real competitor research — P0](#miss-01-real-competitor-research--p0)
2. [MISS-02 One-click full setup — P0](#miss-02-one-click-full-setup--p0)
3. [MISS-03 Sequential multi-channel daily runner that produces videos — P0](#miss-03-sequential-multi-channel-daily-runner-that-produces-videos--p0)
4. [MISS-04 Auto-upload after completion — P0](#miss-04-auto-upload-after-completion--p0)
5. [MISS-05 Title capture and propagation — P0](#miss-05-title-capture-and-propagation--p0)
6. [MISS-06 Templates actually consumed by the pipeline — P1](#miss-06-templates-actually-consumed-by-the-pipeline--p1)
7. [MISS-07 Persistent daily schedule with resume — P0](#miss-07-persistent-daily-schedule-with-resume--p0)
8. [MISS-08 Cost/quota visibility — P2](#miss-08-costquota-visibility--p2)
9. [MISS-09 Per-step failure visibility and retry for autopilot jobs — P1](#miss-09-per-step-failure-visibility-and-retry-for-autopilot-jobs--p1)
10. [MISS-10 Safe URL and template-import validation — P1](#miss-10-safe-url-and-template-import-validation--p1)
11. [Already present, do not rebuild](#already-present-do-not-rebuild)

---

## MISS-01 Real competitor research — P0

A best-in-class product answers "what is this channel doing?" with fetched video IDs, view counts and real transcripts. Here the Research tab invents them.

- **EVIDENCE** — `autopilotEngine.js:175-243` `buildResearch()` maps `TITLE_PATTERNS` into eight fabricated titles, derives views with `hashInt` at `:184` and writes canned transcripts at `:199-207`; `confidence` at `:218` is computed from those invented rows. `channels-add` stores the URL only (`autopilotEngine.js:630-650`) and `sourceText()` at `:99-109` merely regexes an @handle; no network call occurs. Source: `a-b-v4 Brain/Autopilot/youtube_analyzer.py:235` `analyze_channel()` resolves the channel with a YouTube Data API key, fetches video IDs and details, ranks by `view_count` and downloads transcripts; `APP_UNDERSTANDING.md:110` records that this app never calls it.
- **USER PROBLEM** — The "Analyze channel" button returns invented titles and view counts that cannot support a content decision.
- **THE FIX** — Split into (a) metadata via the existing Google OAuth/Data API path: resolve URL/@handle to a channel, fetch video IDs and details, store real IDs, stats and per-step status in `channel.research`; (b) transcript fetching as a separately justified, bundled fetcher with 30/60/120 s backoff. DELETE the `buildResearch()` fake branch when (a) lands (REM-02); there is no "offline demo" toggle.
- **WHY THIS WAY** — Alternative: keep the local generator but label rows "illustrative". Rejected because angles, ideas, metadata and thumbnail prompts all derive from this research, so fake inputs reach every video; a label does not stop bad data flowing downstream.
- **IMPACT / EFFORT / PRIORITY** — P0. High impact: all downstream tabs depend on it. HIGH effort (cycle 1 correction): `a-b-v4/requirements.txt` needs Python 3.11, Flask, yt-dlp, Playwright, Selenium and API keys, none of which this Electron app ships; stage (a) is a bounded JS adapter, stage (b) needs a separate decision. Google APIs are already allowed (`APP_UNDERSTANDING.md:188`).
- **CONNECTIONS** — Feeds MISS-02, MISS-03, MISS-06 and MISS-09. REM-02 depends on stage (a) only.
- **DONE WHEN** — Pasting a real URL and pressing Analyze stores real video IDs and view counts from the YouTube API; a repeat press refreshes rather than re-hashing; with the network blocked the Research tab shows a clear error, not invented numbers. With stage (b) shipped, transcript status becomes ready/failed with real transcript text; until stage (b) is funded the UI shows "transcripts pending" and the one-click setup is explicitly labelled partial.

## MISS-02 One-click full setup — P0

A best-in-class product takes a channel URL and returns a ready-to-run channel. Here fourteen tabs require a forced march through most of them.

- **EVIDENCE** — `autopilot-v2.js:11-15` defines fourteen tabs. Add Variety alone asks for source, scope, transcripts, count, voice mode, gender, visual mode, avatar and unique-voice switches (`ap-variety.js:163-232`). Adding is followed by separate clicks for research, transcript selection, angles, niche, four brand fields, ideas, approval, template, metadata and thumbnails (`APP_UNDERSTANDING.md:104-108`). Source: `a-b-v4 Brain/Autopilot/autopilot.py:5101-5125` `_analyze_all()` chains research → ensure transcripts → phase1/2/3 → template approval → thumbnail template, writing progress and stopping on a failed phase.
- **USER PROBLEM** — Adding one channel takes seven or more tab visits before any usable setup material exists.
- **THE FIX** — Add one "Set up this channel" action that invokes the existing dispatch actions in that order, writes a per-step ledger on the channel, and halts at the named failing step. Reuse MISS-01 for research and keep existing per-step overrides as the ledger's inputs.
- **WHY THIS WAY** — Alternative: replace the tabs with a wizard. Rejected because operators with a tuned channel would lose per-step control, and it is a larger change than sequencing handlers that already exist.
- **IMPACT / EFFORT / PRIORITY** — P0. High impact: removes the main onboarding cost per channel. Medium effort: orchestration plus ledger persistence.
- **CONNECTIONS** — Consumes MISS-01; supplies MISS-03 and MISS-06; needs MISS-09 for step errors.
- **DONE WHEN** — One press yields a channel with fetched research, an approved angle, brand, template, ideas and thumbnail template; with stage (b) included, transcripts are also fetched; otherwise the ledger marks that step "transcripts pending" and the setup is labelled partial. The ledger shows the exact step where a forced failure (fault injection — harness-only) stopped the chain.

## MISS-03 Sequential multi-channel daily runner that produces videos — P0

A best-in-class product has one daily Start that queues every channel in order and produces completed videos. Here Start is a dead end.

- **EVIDENCE** — `autopilotEngine.js:922-956` `run-start` marks ideas `used`, pushes `job-*` rows with `status:'queued'`, then calls `finalizeRun('idle', {jobs})` at `:953` with the comment "Queueing is the whole run". There is no `jobQueue.enqueue`; `APP_UNDERSTANDING.md:124-125` states no video, render or upload follows, and `run-control` at `:958-992` only flips those rows. Source: `a-b-v4 Brain/Autopilot/autopilot.py:9806-9850` `/api/run/start-multi` starts a sequential worker with ordered `channel_ids`, `current_index`, `total`, `errors` and stale-placeholder cleanup; `videosprint .../src/routes/_authenticated/autopilot.tsx:781-836` `runAllChannels` loops ids, holds `busy`, persists the queue and skips a failing channel.
- **USER PROBLEM** — The daily Start button reports a completed run while producing zero videos.
- **THE FIX** — Add main-process seams `autopilotEngine.setSubmitJob(fn)` and `setJobStatus(fn)` wired in `initRound9()`; submit `{topic: idea.title + '. ' + idea.summary, title: idea.title, voice/style/ratio from channel defaults}` to `jobQueue.enqueue`. Process channels strictly one at a time, `channel.schedule.videosPerDay` videos per channel (no 1-video cap), with a persisted `channelIds/index/errors/currentJobId` ledger; advance only when the video reaches `completed`; add one Start button in the Control Room. On launch, call `jobQueue.retry(vpJobId)` for mapped interrupted jobs.
- **WHY THIS WAY** — Alternative: let the `parallelism` setting start all channels at once. Rejected because one desktop cannot render several videos simultaneously and both source products serialize the work; serialization also makes MISS-04 deterministic.
- **IMPACT / EFFORT / PRIORITY** — P0. Highest impact: the app's central promise. Medium-high effort: queue bridge, ledger, one button; `localPipelineWorker.js` already renders.
- **CONNECTIONS** — Unblocks MISS-04 and MISS-09; consumes MISS-01, MISS-02, MISS-05 and MISS-07.
- **DONE WHEN** — One Start with channel A (2 videos/day) and channel B (1 video/day) produces three completed `vp_*` videos with real `videoPath` values in A,A,B order and ZERO manual Render clicks; 10+ added channels all appear in the runner with no new cap; a restart resumes at the current channel without re-rendering finished ones; a failed channel is named and the rest still run.

## MISS-04 Auto-upload after completion — P0

A best-in-class product treats upload as the last stage of the same run. Here it is a separate manual form, and the UI says otherwise.

- **EVIDENCE** — `ap-ops.js:399-413` renders "Publishing is On: completed runs are queued for upload", but `state.publishing.enabled` is only stored (`autopilotEngine.js:460-464`) and read by no engine. `youtubePublishEngine.js:688-708` `resolveJob()` requires a real `jobQueue` job with `status === 'completed'`, so an Autopilot `job-*` row can never be uploaded; `publish()` at `:901-941` always pushes a row with no dedupe check; `APP_UNDERSTANDING.md:162-175` records the missing arrow. Source: `a-b-v4 Brain/Autopilot/autopilot.py:5938-5980` `_publish_finished_job()` checks publishing plus destination, enqueues once under a guard, then starts the worker unless review hold or manual mode.
- **USER PROBLEM** — A completed video still needs a separate visit to YouTube Publishing and a retyped title.
- **THE FIX** — Add one `requestPublishApproval` invoke/event pair in `main.js`/`preload.js`; main awaits one boolean per run + destination and stores it in `publishing.approvedRuns`. On the `completed` transition, resolve the PIPE-01 `autopilotJobId <-> vpJobId` mapping and call `publish()` with `jobId: vpJobId`, `autopilotJobId`, destination and generation-time metadata. Add a guard at the TOP of `publish()`, before any row push, that rejects a second `autopilotJobId + destinationId` row in `queued/uploading/done`. Never default to `public`; a second explicit confirmation is required for public visibility. Show completed/failed/uploaded per channel and uploadsToday from the Wave 2 minimum counters.
- **WHY THIS WAY** — Alternative: auto-select the first connected account and upload everything on completion with no gate. Rejected because it removes the destination choice and review hold the source product keeps, and a public upload mistake is costly; the existing queue still supports scheduling and cancellation.
- **IMPACT / EFFORT / PRIORITY** — P0. High impact: the daily run still ends in manual work. Low-medium effort: the resumable queue exists.
- **CONNECTIONS** — Follows MISS-03; consumes MISS-05; needs MISS-09 for stale recovery; shares the quota ledger with PIPE-06.
- **DONE WHEN** — With publishing on and a destination set, the run asks once for approval; after approval, completed videos appear as queued rows in `youtube-queue.json` and finish `done` with a `youtubeUrl`; declining approval creates no row; with publishing off, no row is created and the UI says so; repeating the run produces exactly one upload per job.

## MISS-05 Title capture and propagation — P0

A best-in-class product carries the chosen title from input to render to upload. Here it is guessed and may be overwritten.

- **EVIDENCE** — `index.html:1073-1093` shows Paste Narration Script contains only `#script-input`. `dashboard.js:2658-2676` builds a payload with no `title` key, and `:2786-2792` sets `payload.topic` from `user_script.slice(0,100)` up to the first punctuation mark. `localPipelineWorker.js:339-345,547-548` lets AI metadata replace that derived title. Source: `videosprint .../src/lib/video.functions.ts:27-68` `createProject` accepts an optional `title` even for pasted scripts and persists it at `:63`.
- **USER PROBLEM** — The intended title of a pasted script is guessed from its first sentence and can be silently replaced.
- **THE FIX** — Add a title input to script mode, include `title` in the payload, set the `vp_*` job title from it, lock it for video and YouTube metadata, and show the same string in YouTube Publishing; make AI generation an explicit button.
- **WHY THIS WAY** — Alternative: derive a stronger title from the script with AI. Rejected because the operator already knows the title and a generated replacement discards intent; the source product's optional field is the minimal shape.
- **IMPACT / EFFORT / PRIORITY** — P0. High impact: wrong titles reach the audience. Low effort: one field, one key, one lock check.
- **CONNECTIONS** — Used by MISS-03 (job title), MISS-04 (upload title), MISS-06 (`{VIDEO_TITLE}`).
- **DONE WHEN** — A typed title yields a job whose title, metadata and upload title all match, and no AI step changes it unless the button is pressed.

## MISS-06 Templates actually consumed by the pipeline — P1

A best-in-class product turns saved templates into the real script, description and thumbnail prompts. Here the tabs store text nothing reads.

- **EVIDENCE** — `autopilotEngine.js:911-920` handles `template-save`, `metadata-save` and `thumbnails-save` by assigning `channel[key] = Object.assign(...)`; `APP_UNDERSTANDING.md:224` records that greps of `localPipelineWorker.js` find only `caption_template`. Source: `videosprint .../src/lib/autopilot.server.ts:366-367` `fill()` substitutes `{VIDEO_TITLE}`, `{VIDEO_SUMMARY}` and `{SPECIFIC_QUOTATIONS}`; `.../src/lib/autopilot.functions.ts:510-626` uses the channel's own filled template in script prompts; `a-b-v4 Brain/Autopilot/template_studio.py:95-152` folds every editable labelled section into the thumbnail prompt.
- **USER PROBLEM** — Time spent editing the Script Template, Metadata and Thumbnail Template tabs has no effect on the video.
- **THE FIX** — Before prompt assembly, fill saved templates into the script prompt, description and tags, and the thumbnail template into the thumbnail prompt; validate required placeholders; use a child channel's own template, never its parent's; log the template used on the job.
- **WHY THIS WAY** — Alternative: build a separate template engine and editor. Rejected because templates are already stored and editable; the gap is consumption, so a fill-and-validate step is the smallest change.
- **IMPACT / EFFORT / PRIORITY** — P1. Medium-high impact: makes existing user work matter. Medium effort.
- **CONNECTIONS** — Produced by MISS-02; consumed by MISS-03 and MISS-05; imports constrained by MISS-10.
- **DONE WHEN** — Editing a saved template reproducibly changes the next script, metadata and thumbnail; a job log line names it; a missing template raises a clear error instead of a silent fallback.

## MISS-07 Persistent daily schedule with resume — P0

A best-in-class product runs a saved daily plan and resumes it after a restart. Here the scheduler can silently do nothing or repeat a slot.

- **EVIDENCE** — `autopilotScheduler.js:12` keeps `fired` as an in-memory `Set`, cleared at `:61` past 500 entries; `:59-109` requires a day/time match at `:77` and dedupes at `:78-79`, then calls the inert `run-start`. `autopilotStore.js:149-166` defaults `days` and `times` to empty arrays, so new channels normally never fire. `autopilotEngine.js:932` reads `channel.schedule.videosPerDay` though a second field exists at `autopilotStore.js:120`. Source: `a-b-v4 Brain/Autopilot/day_run.py:38` `day_plan()` returns ordered, skipped and planned rows with reasons; `:55-64` adds quiet hours.
- **USER PROBLEM** — The app silently skips scheduled days and can repeat the same slot after a restart.
- **THE FIX** — Persist fired slots and the day plan in `autopilot-state.json` keyed by channel, date and time; seed non-empty defaults or block enabling with a visible warning when days/times are empty; unify all three `videosPerDay` paths (including `ap-ops.js:537`) without a `SCHEMA_VERSION` bump; on startup call `jobQueue.retry(vpJobId)` for mapped interrupted jobs before accepting new slots. Add a configurable per-channel daily target and a persisted "daily goal reached" state shown in the Control Room when completed+uploaded equals the target.
- **WHY THIS WAY** — Alternative: keep the in-memory Set and clear it less often. Rejected because a desktop app is restarted daily and any in-memory marker dies with the process.
- **IMPACT / EFFORT / PRIORITY** — P0. High impact: scheduled runs are unreliable. Medium effort: store extension plus startup recovery.
- **CONNECTIONS** — Drives MISS-03; relies on MISS-04 and MISS-09; shares the canonical `autopilotJobId + destinationId` key with MISS-04.
- **DONE WHEN** — A saved schedule fires once per slot across restarts, empty days/times show a blocking warning, a restart mid-day resumes remaining videos without repeats, and a channel with a daily target of 2 shows "daily goal reached" after two completed-and-uploaded videos.

## MISS-08 Cost/quota visibility — P2

A best-in-class product validates an upload before sending it and explains quota or authorization failures. Here the app reports a fake unlimited plan and only queue counts.

- **EVIDENCE** — `apiClient.js:70-77` `startDesktopJob()` returns `credits_remaining: 999999` and `plan: {name:'Unlimited', daily_video_limit:0,...}`; `youtubePublishEngine.js:851-867` `getStatus()` exposes accounts, destinations and six queue counts but no quota units or failure reasons. Source: `a-b-v4 Brain/Autopilot/youtube_publishing.py:308-317` classifies quota, authorization, transient, validation and session errors; `videosprint .../src/lib/youtube-upload.ts:104-120` `preflight()` checks title length, description, video bytes/type and thumbnail type before upload.
- **USER PROBLEM** — The operator cannot tell whether a failure came from quota, an invalid file or a disconnected account.
- **THE FIX** — Replace the fake unlimited response with honest local counters (jobs attempted, uploads attempted, bytes sent, failures by class) in the Publishing view; preflight before enqueue; map quota, 401 and 429 to a plain reason and next action on the row.
- **WHY THIS WAY** — Alternative: display a live account balance. Rejected because first-party endpoints are blocked (`config.js:11-15`, `localOnly.js:14-28`) and there is no billing service; local counters are truthful.
- **IMPACT / EFFORT / PRIORITY** — P2. Medium impact on diagnosis, not blocked output. Low-medium effort.
- **CONNECTIONS** — Supports MISS-04 and MISS-09; shares the error taxonomy with the upload handoff.
- **DONE WHEN** — Publishing shows real attempted, succeeded and failed counts with quota/authorization reasons, and an invalid title or file is rejected before a row is created.

## MISS-09 Per-step failure visibility and retry for autopilot jobs — P1

A best-in-class product records each failed step and resumes from it. Here logs vanish, ideas are consumed early and uploads can be left stale.

- **EVIDENCE** — `autopilotEngine.js:153-166` `emitLog()` only calls an optional emitter; `persist()` saves state but never log entries; `:946` marks an idea `used` before any video exists and `:985` `stop` flips rows to `stopped` without restoring ideas. `youtubePublishEngine.js:1027-1031` sets a row to `uploading` with no age check. Source: `a-b-v4 Brain/Autopilot/youtube_publishing.py:294-306` `recover_stale()` confirms already-accepted videos rather than re-uploading, `:308-317` `classify_error()`, `:319-321` `clear_upload_session()` and `:329-333` capped backoff.
- **USER PROBLEM** — A failed or stopped run leaves no durable record of which step failed or how to retry it.
- **THE FIX** — Persist a per-job step log with stage, error code and timestamp; return ideas to `approved` on failure or stop; add retry from the failed stage with an idempotency key; add stale-upload recovery that confirms accepted videos before resending.
- **WHY THIS WAY** — Alternative: one global "retry all". Rejected because it re-renders finished videos and re-uploads accepted ones; stage-level retry plus confirm-before-resend is what the source product does.
- **IMPACT / EFFORT / PRIORITY** — P1. High impact on unattended runs. Medium effort.
- **CONNECTIONS** — Covers MISS-02, MISS-03, MISS-04, MISS-07; uses MISS-08 error classes.
- **DONE WHEN** — A forced failure at script, render or upload leaves a named error visible in the UI, Retry continues from that stage, stopped jobs show their ideas back in the approved pool, and a harness-injected duplicate upload attempt produces exactly one YouTube video per `autopilotJobId + destinationId`.

## MISS-10 Safe URL and template-import validation — P1

A best-in-class product accepts channel URLs and template imports only after checking them. Here both are arbitrary text.

- **EVIDENCE** — `autopilotEngine.js:99-109` extracts text from any scheme; `:630-649` stores `url: source` unchanged; `:507-527` `extractSources()` parses up to 20,000 characters and arbitrary JSON shapes with no length or count limit; `:656-666` assigns `plain(patch[key])` without shape checks. `BUGS.md:153` records RRES-004: because `ap-research.js:221` only HTML-escapes `channel.url`, a `javascript:` source becomes an executable href. The two external trees must not be a source of secrets: `a-b-v4/saved_settings/api_keys.json`, `a-b-v4/saved_settings/*cookies.json`, `a-b-v4/gcloud_auth.py`, and videosprint `AGENTS.md:18` (verbatim third-party `rea/` tree) are the real files to keep out.
- **USER PROBLEM** — A pasted malicious URL or oversized template import can execute in the renderer or stall the app.
- **THE FIX** — Allowlist `https` YouTube URL forms, @handles and channel IDs in `channels-add` and `variety-add`, reject other schemes before storing, cap import text and array lengths, validate imported template JSON against the stored shape, and call one shared validator from renderer and engine.
- **WHY THIS WAY** — Alternative: escape only at render time. Rejected because the same stored `url` is reused by exports and links; validating at the boundary removes the bad value once.
- **IMPACT / EFFORT / PRIORITY** — P1. Medium-high impact: renderer execution path. Low-medium effort.
- **CONNECTIONS** — Guards the paste in MISS-02, the import in MISS-06 and log rendering in MISS-09.
- **DONE WHEN** — A `javascript:`, `file:` or malformed URL is rejected with a clear message, an oversized or wrong-shaped import is rejected, and no stored URL can become an executable href.

---

## Already present, do not rebuild

- **Checkpoint/resume for local video production** — `localPipelineWorker.js:1548-1562` `loadCheckpoint()` / `saveCheckpoint()` read and write `checkpoint.json` per stage, stripping `liveScenes`; MISS-03 and MISS-09 should call this path, not replace it.
- **30-second resumable YouTube upload queue** — `youtubePublishEngine.js:36` sets `SCHEDULER_MS = 30000`, and `:1022-1046` `processQueue()` takes one eligible row, sets `uploading`, resolves the job and streams the upload; MISS-04 should enqueue here.
- **sha256-keyed stock media cache** — `stockMediaEngine.js:514` builds its cache key with `crypto.createHash('sha256')`; keep the hashing but remove `videoId` from `assetCacheKey` (`stockMediaEngine.js:513-523`) so identical queries are reused across videos (PIPE-06). Do not rebuild the cache.
- **Template gallery preview pattern in videosprint** — `TemplateGallery.tsx:90-181` has category tabs, click-to-preview, "Suggestions for this line", Use/Selected and a ★ pin, with nothing playing until Preview is pressed. Port this interaction pattern into the existing template tab in plain HTML/CSS/JS; do not port the React code, the 1,348 variants or competitor-derived wording and logos.
