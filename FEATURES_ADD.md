# FEATURES_ADD.md — Advise-only feature recommendations (Writer A)

## Executive summary

- The Autopilot Control Room and the real video/YouTube engines are two separate systems that never talk to each other.
- Four P0 items close that gap: real competitor research, a daily Start that enqueues real jobs, a title that survives the whole pipeline, and auto-upload behind an approval gate.
- Two more P0/P1 items stop the run from losing work: a persistent ledger with idempotency keys, and validation at the input boundary.
- The remaining items add parallel research lanes, a template gallery that is actually used, and title-quality helpers.
- This is advice only: no product code was changed; every claim below cites a real file and line in this app or in a named source tree.

## Table of contents

1. [ADD-01 Real competitor research and one-click channel onboarding — P0](#add-01-real-competitor-research-and-one-click-channel-onboarding--p0)
2. [ADD-02 One daily Start: sequential multi-channel runner that enqueues real jobs — P0](#add-02-one-daily-start-sequential-multi-channel-runner-that-enqueues-real-jobs--p0)
3. [ADD-03 Title field in Create Video plus end-to-end propagation — P0](#add-03-title-field-in-create-video-plus-end-to-end-propagation--p0)
4. [ADD-04 Auto-publish on job completion with approval gate and preflight — P0](#add-04-auto-publish-on-job-completion-with-approval-gate-and-preflight--p0)
5. [ADD-05 Template gallery with preview/pick and fill-into-pipeline — P1](#add-05-template-gallery-with-previewpick-and-fill-into-pipeline--p1)
6. [ADD-06 Persistent run ledger, idempotency keys and idea recovery — P0](#add-06-persistent-run-ledger-idempotency-keys-and-idea-recovery--p0)
7. [ADD-07 Status/cost/quota counters for the daily run — P2](#add-07-statuscostquota-counters-for-the-daily-run--p2)
8. [ADD-08 URL validation and template-import schema allowlist — P1](#add-08-url-validation-and-template-import-schema-allowlist--p1)
9. [ADD-09 Parallel research lanes with shared cache — P1](#add-09-parallel-research-lanes-with-shared-cache--p1)
10. [ADD-10 Title-quality helpers — P2](#add-10-title-quality-helpers--p2)
11. [Dependencies between these items](#dependencies-between-these-items)

---

## ADD-01 Real competitor research and one-click channel onboarding — P0

- **EVIDENCE** `src/engine/autopilotEngine.js:175-243` — `buildResearch()` builds 8 fake titles, hash-based view counts and canned transcripts from the channel name only. `src/engine/autopilotEngine.js:630-650` — `channels-add` stores name/URL/handle and returns, with no network call. Real fetchers exist but are unused: `a-b-v4/Brain/Autopilot/youtube_analyzer.py:235` resolves a URL/@handle and downloads stats and transcripts; `a-b-v4/Brain/Autopilot/autopilot.py:5101-5125` `_analyze_all` chains research → transcripts → phases.
- **USER PROBLEM** The user pastes a competitor link and gets invented numbers instead of what that channel actually posted.
- **THE FIX**
  - Replace the body of `buildResearch(channel, force)` in `autopilotEngine.js` with a call to a new `fetchChannelResearch(source, scope, transcriptLimit)` in a new `src/engine/channelResearch.js`.
  - Port the URL/@handle/channel-ID resolver and yt-dlp transcript download from `youtube_analyzer.py:63-315` (including 30/60/120 s backoff). Do **not** port the anti-bot/cookie machinery.
  - Keep `channels-add` (`autopilotEngine.js:630-650`) storing the channel, then call the existing `autopilotAction('channels-research', {id})` once, so one click means added + researched. Store real `research[].videoId`, `views`, `publishedAt` and real `channel.transcripts[]`.
  - Add `research.error`, `research.fetchedAt`, `research.source` fields so the UI can say "real data, fetched at X" or show a clear failure.
  - Delete the `buildResearch()` fake branch when stage (a) lands; there is no "offline sample" toggle. `TITLE_PATTERNS` may survive only as a labelled prompt aid outside `channel.research`.
- **WHY THIS WAY** Alternative: delete the fake research path and leave the button empty (REM-02). Rejected — the user still needs working research. REM-02 is COMPLEMENTARY, not superseded: ADD-01 supplies the real producer and REM-02 deletes the fake branch in the same change.
- **IMPACT / EFFORT / PRIORITY** Impact: High; Effort: **High** (cycle 1 correction — `a-b-v4/requirements.txt` needs Python 3.11, Flask, yt-dlp, Playwright, Selenium and API keys that this Electron app does not ship); Priority: P0. Split into (a) metadata via the existing Google OAuth/Data API path and (b) transcript fetching as a separately justified bundled fetcher.
- **CONNECTIONS** Uses the ROUND 9 allowed hosts (`www.googleapis.com`, `youtube.googleapis.com`) and safeStorage for any token. Feeds ADD-02 (ideas come from real research), ADD-09 (lanes) and ADD-10 (titles). REM-02 depends on stage (a) only.
- **DONE WHEN** Paste a real public channel URL, click Add channel once, and `autopilot-state.json` shows research rows whose titles and view counts match that channel's public uploads; with stage (b) shipped, transcript rows are real and marked ready/failed; without it the UI says "transcripts pending" and the setup is labelled partial; with the network blocked, the Research tab shows a clear error, not invented numbers.

---

## ADD-02 One daily Start: sequential multi-channel runner that enqueues real jobs — P0

- **EVIDENCE** `src/engine/autopilotEngine.js:922-956` — `run-start` only creates `state.jobs` rows and calls `finalizeRun('idle', {jobs})` at `:953`; no `jobQueue.enqueue` is called. `src/app/assets/js/ap-ops.js:332` — the only Start button calls `run-start` with `{}`. Real sequential patterns: `a-b-v4/Brain/Autopilot/autopilot.py:9806-9850` `/api/run/start-multi` runs channels one after another; `videosprint-final-stage-v1-main/src/routes/_authenticated/autopilot.tsx:781-836` `runAllChannels` uses a persisted sequential queue.
- **USER PROBLEM** Clicking Start produces bookkeeping rows, not videos.
- **THE FIX**
  - Add main-process seams: `autopilotEngine.setSubmitJob(fn)` and `autopilotEngine.setJobStatus(fn)`, wired in `initRound9()` beside `ap.setEmitter(...)` (`main.js:361-363`). `main.js:868-869` is only the renderer entry point, not the bridge; the scheduler shares the same singleton so it inherits the callback. No renderer polling.
  - Change `run-start` in `autopilotEngine.js`: after building the job list, call `submitJob({autopilotJobId, payload})`. Build the payload explicitly — `{topic: idea.title + '. ' + idea.summary, title: idea.title, voice_id/style/aspect_ratio: channel defaults or videoSettings defaults}` — because an idea has only title/summary/score/source/status (`autopilotEngine.js:856-886`). `jobQueue.js:190` must honour `payload.title` before deriving a title from `topic`. Store the returned `vp_*` id as `vpJobId`.
  - Run channels sequentially: enqueue one channel's `channel.schedule.videosPerDay` jobs (NO 1-video/day cap), wait for each `vp_*` job to reach `completed` or `failed` via `jobQueue` events in `main.js`, then move to the next channel. For mapped jobs, `runPrepare` reaching `ready` (`jobQueue.js:619-655`) must trigger `jobQueue.kick()` -> `runRender` (`jobQueue.js:657-688`) automatically; today a human clicks Render in My Jobs. On launch, call `jobQueue.retry(vpJobId)` for mapped interrupted jobs and continue the runner; mark an idea `used` only on terminal success.
  - Add one "Start daily run" button in `ap-ops.js` (or the Daily history tab) that calls `run-start` for all `auto !== false` channels. Keep the existing "Start run" label/action for compatibility.
  - Merge all three `videosPerDay` paths first (`autopilotStore.js:120,164` and `ap-ops.js:537` -> `state.settings.schedule`) into `channel.schedule.videosPerDay` without a `SCHEMA_VERSION` bump (REM-03, Wave 1).
  - `run-control`: pause/resume may forward to real `vp_*` jobs through `jobQueue`; Stop halts the runner and cancels only unmapped bookkeeping rows, letting an in-flight mapped render finish so no partially rendered video is destroyed. This is the same rule used by PIPE-01.
- **WHY THIS WAY** Alternative: run all channels in parallel with N workers. Rejected — the renderer already has one worker (`jobQueue.js:577-617`), and parallel runs multiply CPU/TTS/API contention; sequential is what both source trees do and is easier to debug.
- **IMPACT / EFFORT / PRIORITY** Impact: High; Effort: High; Priority: P0.
- **CONNECTIONS** Depends on the PIPE-01 bridge (`autopilotJobId` → `vpJobId`) and the ADD-06 ledger (slot keys, idempotency). Feeds ADD-04 (completion triggers upload) and ADD-07 (counters). Must not break the ROUND 11/12 `variety-*` actions — they only add channels.
- **DONE WHEN** With channel A at 2 videos/day and channel B at 1, one Start click creates three real `vp_*` jobs in `jobs.json` in A,A,B order and renders them into MP4s one after another with ZERO manual Render clicks; `autopilot-state.json` jobs show matching `vpJobId` and final statuses. Repeating one-click setup for 10+ channels shows all of them in the runner with no added cap. A restart resumes at the current channel without re-rendering finished ones.

---

## ADD-03 Title field in Create Video plus end-to-end propagation — P0

- **EVIDENCE** `src/app/index.html:1073-1093` — Paste Script mode has only `#script-input`; the one title-like field lives in the Thumbnail tab. `src/app/assets/js/dashboard.js:2658-2676` builds payload with no `title`; `:2786-2792` sets `payload.topic` to `user_script.slice(0,100)`. `src/engine/localPipelineWorker.js:339-345,547-548` lets AI YouTube details overwrite the title. `src/engine/youtubePublishEngine.js:287` re-derives the title if absent. `videosprint-final-stage-v1-main/src/lib/video.functions.ts:27-68` `createProject` accepts an optional `title` for pasted scripts.
- **USER PROBLEM** The title the user wants is guessed from the script and can be silently replaced by AI.
- **THE FIX**
  - Add `#video-title-input` to Paste Script mode in `src/app/index.html:1073-1093`; read it in `dashboard.js` and set `payload.title` in the object at `:2658-2676`.
  - Keep `payload.topic` as the subject only; do not make it a fallback for `payload.title`.
  - In `localPipelineWorker.prepareStoryboard` (`:339-345,547-548`), when `payload.title` is non-empty, set `videoTitle = payload.title` and skip the AI title overwrite; still allow AI description and tags.
  - Pass `title` into the queue so `jobQueue.enqueue` sets `job.title` from `payload.title`, and write it to `project.json` (`projectMeta.title` at `localPipelineWorker.js:551`) and to `jobs.json`.
  - In `youtubePublishEngine.normalizeMetadata` (`:280-296`), prefer `src.title`, then `job.title`. Callers (including ADD-04) must pass `metadata:{title: job.title}` into `publish()`.
- **WHY THIS WAY** Alternative: re-derive the title from the script at publish time. Rejected — that loses the user's intent and breaks the link between the rendered video and its upload; carrying one `title` field end to end is simpler and testable.
- **IMPACT / EFFORT / PRIORITY** Impact: High; Effort: Low; Priority: P0.
- **CONNECTIONS** Touches `index.html`, `dashboard.js`, `jobQueue.js`, `localPipelineWorker.js`, `youtubePublishEngine.js`. Needed by ADD-04 (publish metadata) and ADD-10 (suggestions must feed this field, not overwrite it).
- **DONE WHEN** Type "My exact title" in the new field, render, open `project.json` and `jobs.json` — both show "My exact title"; the YouTube queue row title is the same, and AI description generation does not change it.

---

## ADD-04 Auto-publish on job completion with approval gate and preflight — P0

- **EVIDENCE** `src/app/assets/js/ap-ops.js:399-413` displays "Publishing is On: completed runs are queued for upload", but `publishing.enabled` is never read by an engine. `src/engine/youtubePublishEngine.js:688-708` `resolveJob` requires a real completed `vp_*` job; `:901-941` `publish()` only queues when explicitly called. Real patterns: `a-b-v4/Brain/Autopilot/autopilot.py:5938-5980` `_publish_finished_job` uploads on completion; `videosprint-final-stage-v1-main/src/lib/youtube-upload.ts:104-120` preflight checks title ≤100, description ≤5000 and category 22.
- **USER PROBLEM** The app claims publishing is on, yet nothing ever uploads by itself.
- **THE FIX**
  - In `main.js`, listen for a `jobQueue` "completed" event; resolve the PIPE-01 mapping to obtain `autopilotJobId` (the real `vp_*` job only knows `vpJobId`), check publishing is enabled for that channel, run preflight, ask for approval, then call `youtubePublish({jobId: vpJobId, destinationId, autopilotJobId, metadata:{title: job.title, ...}})`. `publish()` must check the canonical key at the top of the function, BEFORE any row push.
  - Approval seam: add one `requestPublishApproval` invoke/event pair in `main.js` and `preload.js`; main awaits ONE boolean per run + destination (no renderer polling) and persists it in `publishing.approvedRuns` before enqueueing.
  - Add a guard INSIDE `youtubePublishEngine.publish()` (`:901-941`): reject a second `autopilotJobId + destinationId` row in `queued/uploading/done`. A completed-event listener fires more than once; recording the key alone is not a dedupe.
  - Quota: a `videos.insert` costs about 1600 units against a 10,000/day default (~6 uploads/day). Count units in the ledger and stop the run with a visible "quota exhausted" state rather than repeatedly hitting 403.
  - Approval gate: one confirmation per run per destination, shown once. The dialog lists destination, visibility (`private`/`unlisted`/`public`) and title. Public visibility needs an extra explicit checkbox — never default to public.
  - Preflight (mirror `youtube-upload.ts:104-120`): title ≤100 chars, description ≤5000, numeric `categoryId` (22), connected destination, and a non-empty video file that exists. On failure, leave the job completed and write a clear error; never delete the video.
  - Replace the false text at `ap-ops.js:399-413` with the real state: "Off — no uploads" or "On — uploads after your approval for this run".
  - Keep `publishing.enabled` as the master switch; add `publishing.approvedRuns` to record approvals per run.
- **WHY THIS WAY** Alternative: auto-upload everything with no prompt. Rejected — a wrong title or accidental `public` visibility is hard to undo; one approval per run keeps the daily flow fast while preventing a bad batch.
- **IMPACT / EFFORT / PRIORITY** Impact: High; Effort: Med; Priority: P0.
- **CONNECTIONS** Depends on ADD-02 (real jobs) and ADD-03 (`job.title`); uses the ROUND 9 `youtube-publish` IPC and `onYoutubeProgress` events plus the new `requestPublishApproval` pair. REM-05 is COMPLEMENTARY: it replaces the false text now with honest manual-handoff copy, and ADD-04 updates that copy when the gated path exists.
- **DONE WHEN** With publishing On, one approval and visibility `unlisted`, a completed job appears in `youtube-queue.json` and uploads; declining approval creates no row; repeating the run produces exactly one upload per `autopilotJobId + destinationId`; when daily quota is insufficient the run stops with a visible "quota exhausted" message. Minimal status (completed/failed/uploaded per channel, uploadsToday) is visible in-app.

---

## ADD-05 Template gallery with preview/pick and fill-into-pipeline — P1

- **EVIDENCE** `src/engine/autopilotEngine.js:911-920` — `template-save`/`metadata-save`/`thumbnails-save` only merge patches into `channel[key]`; nothing reads them back. `videosprint-final-stage-v1-main/src/components/TemplateGallery.tsx:90-181` previews and picks templates; `autopilot.server.ts:366-367` actually fills stored templates into the script prompt, description and thumbnail prompt. `a-b-v4/Brain/Autopilot/template_studio.py:6-152` defines `autopilot-template-v1` JSON with preview/import/export.
- **USER PROBLEM** Users save script and thumbnail templates that never affect any video.
- **THE FIX**
  - Add a gallery card to the Script template and Thumbnail Template tabs that previews a base and lets the user pick one; store `channel.template.baseId` and `channel.thumbnails.baseId`.
  - Import format: `autopilot-template-v1` JSON — `{schemaVersion:1, kind:'script'|'visual'|'thumbnail', bases:[{id, name, body, placeholders:[...]}]}`. Cap imports at **30–60 bases per kind** and reject larger files with a clear message; do not vendor the 1,348-style catalogue.
  - Consume the picked base: in `localPipelineWorker.prepareStoryboard`, substitute `channel.template.body` into the scene-planning prompt (like `fill()` in `autopilot.server.ts:366-367`); pass `channel.thumbnails.body` into thumbnail generation. Missing placeholders → skip with an error line, never crash.
  - Reuse the small `parseTemplate`/`fillThumbnailTemplate` idea from `videosprint-final-stage-v1-main/src/lib/thumbnail-template.ts:5-143` (write a local copy; do not vendor the tree).
- **WHY THIS WAY** Alternative: keep templates as free-text patches and hope users paste them into prompts. Rejected — that is exactly today's dead setting; a picked base that is read at render time is the only version a beginner can trust.
- **IMPACT / EFFORT / PRIORITY** Impact: Med; Effort: Med; Priority: P1.
- **CONNECTIONS** Touches `autopilotEngine.js` (gallery actions), `localPipelineWorker.js` (consumption) and the renderer template tabs. Must be actually consumed by the pipeline — do not create another dead setting. Feeds ADD-10 (title variants can use a template base).
- **DONE WHEN** Pick a base, run a job, and `project.json` shows the template's text in the scene/thumbnail prompt; importing a 61-base file fails with a cap message, and removing the pick returns to the normal prompt.

---

## ADD-06 Persistent run ledger, idempotency keys and idea recovery — P0

- **EVIDENCE** `src/engine/autopilotScheduler.js:12` — `fired = new Set()` is memory-only, so a restart can repeat a slot. `src/engine/autopilotEngine.js:946` marks ideas `used` at queue time; `:985` marks jobs `stopped` without returning ideas. `src/engine/youtubePublishEngine.js:991-995` retry clears ids but has no idempotency key. `a-b-v4/Brain/Autopilot/youtube_publishing.py:294-333` `recover_stale`/`classify_error` recovers stuck uploads.
- **USER PROBLEM** A crash or Stop loses ideas and can create duplicate jobs or uploads.
- **THE FIX**
  - Add a persisted `ledger` object to `autopilot-state.json`: `slots: {"<channelId>|<YYYY-MM-DD>|<HH:mm>": {autopilotJobId, vpJobId, state}}`, keyed by the same slot string used at `autopilotScheduler.js:78`.
  - Idempotency: `autopilotJobId` is the key for enqueue dedupe — `submitJob` (PIPE-01) refuses a second enqueue when `vpJobId` already exists. Publish dedupe uses the canonical `autopilotJobId + destinationId` pair, checked inside `publish()` before any row push, so a retry cannot upload the same video twice.
  - `run-control stop` (`autopilotEngine.js:982-989`) must return ideas whose jobs never started: set `idea.status` back to `approved` (or `new`) when the matching autopilot job is `stopped` and `vpJobId` is empty.
  - Replace the in-memory `fired` Set with reads/writes to `ledger.slots`; on startup, slots with a terminal `vpJobId` count as fired.
  - On startup, recover stale uploads: queue rows stuck in `uploading` past a timeout get classified as retryable or permanent, like `recover_stale`.
- **WHY THIS WAY** Alternative: keep the in-memory Set and add a separate "processed" file. Rejected — two stores drift apart; one ledger keyed by job id is easier to inspect and makes restart behaviour predictable.
- **IMPACT / EFFORT / PRIORITY** Impact: High; Effort: Med; Priority: P0.
- **CONNECTIONS** Required by ADD-02 (slot keys) and ADD-04 (publish idempotency). Touches `autopilotScheduler.js`, `autopilotEngine.js`, `youtubePublishEngine.js` and `autopilotStore.js` (add fields to `defaultState`; do **not** bump `SCHEMA_VERSION`, per ROUND 11).
- **DONE WHEN** Stop a run and confirm ideas return to `approved`; restart the app and confirm the same slot is not re-fired; enqueue the same `autopilotJobId` twice and only one `vp_*` job and one upload row exist.

---

## ADD-07 Status/cost/quota counters for the daily run — P2 (charts/analytics; the P0 minimum ships with ADD-04 in Wave 2)

- **EVIDENCE** `src/engine/apiClient.js:70-77` — `startDesktopJob()` returns fixed `credits_remaining: 999999` and plan `Unlimited`. `src/engine/youtubePublishEngine.js:851-860` — `queueCounts` only counts queue states. `src/engine/jobQueue.js:577-617` runs one job at a time with no per-channel totals.
- **USER PROBLEM** The user cannot tell how many videos finished, failed or uploaded today, or whether limits were hit.
- **THE FIX**
  - Add a `counters` object to `autopilot-state.json`, updated from real events: `completed`, `failed`, `uploaded` per `channelId`; `uploadsToday` (date-scoped); `retries` (from per-job logs). A `stockCacheHitRate` metric was considered and dropped (no hit/miss counter exists today). The minimal counters are built in Wave 2; ADD-04's DONE WHEN reads them in Wave 3. Charts and quota analytics stay P2.
  - Source counts only from real systems: `jobQueue` status changes, `youtube-progress` events and stock cache hits. Replace the fake `credits_remaining: 999999` display with "Local run — no credits charged".
  - Show the counters in the Daily history tab as a small table. No new IPC is needed — they ride on the existing `autopilot-state` events.
- **WHY THIS WAY** Alternative: show a live spend chart. Rejected — there is no billing in the local build; honest event-based counts answer the real question ("did today's run work?") without inventing numbers.
- **IMPACT / EFFORT / PRIORITY** Impact: Low; Effort: Low; Priority: P2.
- **CONNECTIONS** Depends on ADD-02/ADD-04/ADD-06 events; reads the ROUND 9 `stockMediaEngine` cache. Must not reintroduce fake credit or plan values.
- **DONE WHEN** After a run, Daily history shows completed/failed/uploaded per channel equal to the actual `jobs.json` and `youtube-queue.json` rows, and `uploadsToday` resets on a new local date.

---

## ADD-08 URL validation and template-import schema allowlist — P1

- **EVIDENCE** `src/engine/autopilotEngine.js:99-109` — `sourceText()` accepts `http[s]://<any host>/...`; `:507-527` `extractSources()` parses arbitrary JSON text into sources; `:630-649` `channels-add` takes any string and only strips the scheme with a regex; `:656-660` `channels-update` allows arbitrary `url`/`handle` values.
- **USER PROBLEM** Bad or hostile URLs and oversized imports are accepted silently and stored as channels.
- **THE FIX**
  - Add `normalizeChannelSource(raw)` used by `channels-add`, `variety-add` and `channels-update`: require `https`; host must be `youtube.com`, `www.youtube.com`, `m.youtube.com` or `youtu.be`; accept `@handle` and bare channel IDs; reject other hosts with `invalid-source`.
  - Strip credentials: reject any URL containing `user:pass@` or a token before the host; keep only paths `/@handle`, `/watch?v=` or `/channel/<id>`.
  - Handle regex safely: replace the ad-hoc regex at `:105` with `new URL()` parsing plus the allowlist check; never pass raw text to a command shell.
  - Template-import allowlist: accepted JSON keys are `schemaVersion`, `kind`, `bases[].{id,name,body,placeholders}`. Reject any file containing `settings`, `publishing`, `destinations`, `enabled` or IPC channel names. Enforce the 30–60 base cap from ADD-05.
  - Return `{ok:false, code:'invalid-source'|'invalid-import', error}` and show the error in the Add Variety form.
- **WHY THIS WAY** Alternative: accept the URL and let the research step fail. Rejected — that wastes a research call and stores junk rows; untrusted input should be checked at the boundary.
- **IMPACT / EFFORT / PRIORITY** Impact: Med; Effort: Low; Priority: P1.
- **CONNECTIONS** Touches `autopilotEngine.js` source helpers and all `variety-*` actions (ROUND 11 payloads stay byte-compatible). Feeds ADD-01 (research gets a valid source) and ADD-05 (import schema).
- **DONE WHEN** `http://evil.example/@x`, `https://user:pass@youtube.com/@x` and an import containing `"publishing"` are all rejected with a visible error; `https://www.youtube.com/@realchannel` and a valid 40-base template import succeed.

---

## ADD-09 Parallel research lanes with shared cache — P1

- **EVIDENCE** `src/engine/autopilotEngine.js:182-207` builds video titles and transcripts serially in one loop from fabricated patterns. `a-b-v4/Brain/Autopilot/youtube_analyzer.py:117-289` fetches stats, downloads transcripts and writes ranked results lane by lane.
- **USER PROBLEM** Research waits on a single slow lane even though the data is independent.
- **THE FIX**
  - In `channelResearch.js` (from ADD-01), run three lanes with `Promise.all`: (1) video stats list, (2) transcripts for the top-N videos, (3) thumbnails for the top 4 videos. Each lane writes into a shared in-memory cache keyed by `videoId`, so a video fetched twice is fetched once.
  - Keep a small disk cache under `%APPDATA%/vidpulse-ai-studio/research-cache/` keyed by `channelId|scope|date`, so repeated clicks reuse the same day's data.
  - Start AI synthesis (insights, hooks, topics) only after `Promise.all` resolves. If one lane fails, still synthesize from the others and mark the missing lane in `research.errors`.
  - Expose lane progress through the existing `autopilot-event`/`log` events so the Research tab can show "stats 8/8, transcripts 2/3, thumbnails 4/4".
- **WHY THIS WAY** Alternative: one big sequential fetch loop. Rejected — the three lanes do not depend on each other's output, so waiting for each in turn makes the one-click flow feel stuck; a shared cache also avoids duplicate download work.
- **IMPACT / EFFORT / PRIORITY** Impact: Med; Effort: Med; Priority: P1.
- **CONNECTIONS** Depends on ADD-01 (real fetcher) and ADD-08 (valid source). Feeds ADD-10 (title helpers use real titles). Uses only ROUND 9 allowed hosts.
- **DONE WHEN** Researching a channel shows all three lane counters reaching their targets; a second click within the day shows "cached" on each lane row and succeeds with the network cable unplugged (a network-log harness may also verify zero requests), and one failing lane still produces research with an errors list.

---

## ADD-10 Title-quality helpers — P2 (deferred; not on the Wave 2-3 critical path)

- **EVIDENCE** `a-b-v4/Brain/Autopilot/niche_angle.py:268-315` defines `title_formulas`/`title_quality`; `a-b-v4/Brain/Autopilot/day_run.py:181` produces `title_variants`; `src/engine/autopilotEngine.js:873` builds idea titles from patterns only.
- **USER PROBLEM** Idea titles are formulaic and the user has no easy way to compare or choose a stronger one.
- **THE FIX**
  - Add `src/engine/titleHelpers.js` with `suggestVariants(title, niche)` (3–5 variants from the formulas) and `scoreTitle(title)` (length, clarity, hook-word checks), ported from `niche_angle.py:268-315`.
  - Expose an `ideas-titles` action through `autopilotAction` that returns variants for an idea; show them in the Video ideas tab as clickable suggestions.
  - User picks a variant → `ideas-update` writes the chosen `idea.title`. Never overwrite silently; ADD-03 already stops AI overwrite in the video pipeline.
  - Optionally feed the chosen title into the "Open Create Video" handoff instead of regenerating it there.
- **WHY THIS WAY** Alternative: auto-replace every idea title with the highest-scoring variant. Rejected — scoring is a heuristic, not truth; a beginner should see and choose the wording that fits their channel.
- **IMPACT / EFFORT / PRIORITY** Impact: Low; Effort: Low; Priority: P2.
- **CONNECTIONS** Depends on ADD-01/ADD-09 (real research titles) and ADD-03 (chosen title propagates). Touches `autopilotEngine.js`, the renderer ideas tab and `titleHelpers.js`.
- **DONE WHEN** For an idea, "Suggest titles" returns 3–5 variants with scores; clicking one changes only that idea's title, and the rendered video uses the picked title.

---

## Dependencies between these items

```
ADD-08 validate -> ADD-01 research -> ADD-09 lanes -> ADD-10 titles
                        |                              |
                        v                              v
                 ADD-06 ledger -> ADD-02 daily Start -> ADD-03 title
                                          |
                                          v
                                   ADD-04 publish (approval)
                                          |
                                          v
                                    ADD-07 counters

ADD-05 templates feed ADD-02 jobs (must be consumed at render time)
```

| Item | Depends on | Notes / conflicts resolved |
|---|---|---|
| ADD-01 | ROUND 9 allowed hosts | Complementary with REM-02: ADD-01 supplies the real producer, REM-02 deletes the fake branch in the same change (after stage (a)). |
| ADD-02 | PIPE-01 bridge + ADD-06 ledger + REM-03 + PIPE-04 | Sequential runner; enqueues real `vp_*` jobs only; one canonical cluster with MISS-03 and PIPE-03. |
| ADD-03 | ADD-05 fill operation | One canonical cluster with MISS-05 and PIPE-04; required by ADD-04 and ADD-10. |
| ADD-04 | ADD-02 + ADD-03 | Complementary with REM-05: REM-05 replaces the false copy in Wave 0, ADD-04 updates it in Wave 3; one approval per run. |
| ADD-05 | ADD-08 | One canonical cluster with MISS-06; must be consumed by the pipeline; cap 30–60 bases, not 1,348. |
| ADD-06 | PIPE-01 bridge | Ledger, idempotency key, ideas returned on stop. |
| ADD-07 | ADD-02 / ADD-04 / ADD-06 | Honest event-based counters; no fake credits. |
| ADD-08 | — | Validation for ADD-01 and ADD-05 imports. |
| ADD-09 | ADD-01 + ADD-08 | Parallel lanes + shared cache; AI synthesis waits for all. |
| ADD-10 | ADD-01 / ADD-09 + ADD-03 | Suggest variants; user picks; never silent overwrite. |
