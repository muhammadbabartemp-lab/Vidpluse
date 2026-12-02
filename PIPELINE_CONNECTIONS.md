# PIPELINE_CONNECTIONS.md — How the pieces connect today, and how to connect them

## Executive summary

- The Autopilot Control Room and the real video engine are two separate systems that never talk to each other today.
- "Start run" only writes bookkeeping rows into `autopilot-state.json`; it creates no video and starts no upload.
- A working, crash-resumable video pipeline already exists, but only the manual Create Video form reaches it.
- This document maps all four current flows arrow by arrow, then gives six concrete repairs (PIPE-01 to PIPE-06) with evidence, trade-offs and done-when checks.
- This is advice only: no product code was changed during this audit.

## Table of contents

1. [Current flow](#1-current-flow)
   - [1a. Channel setup](#1a-channel-setup)
   - [1b. Start run](#1b-start-run)
   - [1c. Real video creation](#1c-real-video-creation-manual)
   - [1d. YouTube upload](#1d-youtube-upload-manual)
   - [1e. The dead end](#1e-the-dead-end)
2. [Recommended flow](#2-recommended-flow)
3. [Step table](#3-step-table)
4. [Parallel vs serial](#4-parallel-vs-serial)
5. [Pipe repairs](#5-pipe-repairs)
   - [PIPE-01](#pipe-01-autopilot-run---jobqueue-bridge--p0)
   - [PIPE-02](#pipe-02-one-click-setup-with-parallel-lanes--p1)
   - [PIPE-03](#pipe-03-daily-run-pipeline-with-checkpoints-and-serialization--p0)
   - [PIPE-04](#pipe-04-titletemplate-propagation-through-render-and-publish--p0)
   - [PIPE-05](#pipe-05-scheduler-persistence-and-idempotency--p0)
   - [PIPE-06](#pipe-06-cache-keys-retry-caps-and-quota-spread--p1)

## Cycle 1 critic corrections (authoritative — overrides conflicting text below)

- **PIPE-01 seam:** `main.js:868-869` is only the renderer->main `autopilot-action` IPC, not the engine->queue link. The real seam is two main-process setters — `autopilotEngine.setSubmitJob(fn)` and `autopilotEngine.setJobStatus(fn)` — wired in `initRound9()` beside `ap.setEmitter(...)` (`main.js:361-363`). The scheduler requires the same singleton so it inherits them. No renderer polling.
- **submitJob payload:** `{topic: idea.title + '. ' + idea.summary, title: idea.title, voice_id/style/aspect_ratio: channel defaults or videoSettings defaults}`; `jobQueue.js:190` must honour `payload.title`.
- **Canonical dedupe key:** `autopilotJobId + destinationId`, checked inside `youtubePublishEngine.publish()` against `queued/uploading/done` rows. `videoPath + destinationId` and `publishing_id` are not used.
- **Approval gate:** one `requestPublishApproval` invoke/event pair in `main.js` + `preload.js`; main awaits one boolean per run+destination; no queue row before approval; public visibility is never the default.
- **Volume:** use `channel.schedule.videosPerDay` (no 1-video/day cap); merge the other two paths (`autopilotStore.js:120`, `ap-ops.js:537`) without a `SCHEMA_VERSION` bump; test 10+ channels.
- **Crash recovery:** on launch call `jobQueue.retry(vpJobId)` for mapped interrupted jobs; ideas become `used` only on terminal success.
- **Quota:** one `videos.insert` costs ~1600 units of 10,000/day; the run stops with a visible "quota exhausted" state.
- **PIPE-06 scope:** limited to removing `videoId` from `assetCacheKey` (keep sha256), capping session voice retries at 3 (`SESSION_RETRY_DEFAULT` at `voiceEngine.js:35`, not `:32-34`), and the quota ledger. The eight other cache schemes and global 3-try caps were dropped as overengineering.
- **DONE WHEN observability:** "cached" labels and offline success replace "no new network call"; retry counts in per-job logs and per-day upload counts replace "remaining quota budget".

---

## 1. Current flow

Read the diagrams like a road map. Each arrow says what happens and cites the real file and line that does it. A plain-language warning: two JSON files are central here. `autopilot-state.json` is the Autopilot notebook — it stores channels, ideas, fake research and job-like rows. `jobs.json` is the video engine's notebook — it stores real `vp_*` jobs that can actually become MP4 files. The whole problem is that nothing carries a row from the first notebook to the second.

### 1a. Channel setup

```
User pastes competitor URL into tab 1 (Add Variety) or tab 9 (Channel creation)
  -> action variety-add / channels-add                    [ap-variety.js:163-232; ap-channels.js:503-673]
  -> a regular expression pulls the @handle out of the URL [autopilotEngine.js:99-109,630-650]
  -> a channel row is written to autopilot-state.json     [autopilotStore.js:215-237]
  -> NO network call, NO transcript, NO research happens here
  -> user must click again in tab 2: channels-research    [ap-research.js:365-366]
       -> buildResearch() invents 8 titles, hashed view counts,
          canned transcripts and canned insights          [autopilotEngine.js:175-243]
       -> the invented result is cached in channel.research [autopilotEngine.js:692-695]
  -> user then clicks, one at a time:
       transcripts-select                                 [ap-research.js:227]
       angles-suggest, niche-pick                         [ap-channels.js:210-253]
       brand-generate x4, brand-create                    [ap-channels.js:503-673]
       ideas-generate, approve ideas                      [ap-content.js:272-291,406-424]
       template-save, metadata-save, thumbnails-save      [ap-content.js:510-528,581-592,867-869,914-921]
       schedule setup                                     [ap-ops.js:662-709]
  -> a real YouTube analyser exists but is never called    [a-b-v4 Brain/Autopilot/youtube_analyzer.py:235]
```

In beginner terms: adding a channel saves a name. "Research" is a local recipe that makes numbers up, so the ideas that follow are based on fiction, not on the competitor channel the user pasted.

### 1b. Start run

```
User clicks "Start run" in tab 10 (Jobs)
  -> IPC autopilot-action('run-start', {})                 [ap-ops.js:228-335; main.js:868-869]
  -> autopilotEngine handles run-start                     [autopilotEngine.js:922-956]
       pick channels whose auto flag is not false          [autopilotEngine.js:922-956]
       read channel.schedule.videosPerDay, NOT the top-level videosPerDay
                                                           [autopilotEngine.js:932]
       pick top ideas, approved ones first, up to perDay   [autopilotEngine.js:922-956]
       push {id, channelId, title, status:'queued', stage:'script'}
         into state.jobs                                   [autopilotEngine.js:922-956]
       mark those ideas as 'used'                          [autopilotEngine.js:946]
       call finalizeRun('idle', {jobs}) immediately        [autopilotEngine.js:953]
  -> state.run.status becomes 'idle', finishedAt is set,
     history and daily rows are written                    [autopilotEngine.js:953]
  -> NO call to jobQueue.enqueue                           [autopilotEngine.js:922-956 vs main.js:724]
  -> NO video, NO render, NO upload
  -> Pause / Resume / Stop only flip those bookkeeping rows [autopilotEngine.js:958-992]
  -> the scheduler ticks every 60 seconds, handles one channel per tick,
     and calls this same inert run-start                    [autopilotScheduler.js:59-109]
  -> stopping a run can leave ideas marked 'used' and lost  [autopilotEngine.js:946,985]
```

The single line to remember is `[autopilotEngine.js:953]`: "Queueing is the whole run." The code believes that writing a row named `queued` is the same as queueing a real job. It is not. The real video engine never sees the row.

### 1c. Real video creation (manual)

```
Create Video form
  -> desktop-adapter builds a payload:
     topic or script, voice, style, aspect ratio           [dashboard.js:2658-2676]
  -> in Paste Script mode there is no title field;
     payload.topic is the first 100 characters up to punctuation
                                                           [dashboard.js:2786-2792]
  -> enqueueJob IPC                                        [main.js:724]
  -> jobQueue.enqueue                                      [jobQueue.js:187-207]
       creates job {id:'vp_*', title from payload.topic,
                    task:'prepare', status:'queued'}
  -> jobQueue.kick -> runPrepare                           [jobQueue.js:577-655]
  -> localPipelineWorker.prepareStoryboard                 [localPipelineWorker.js:192-284]
       script -> scene split -> local job authorization (credits are fake/unlimited)
       -> AI scene planning (Antigravity or local fallback, 2 tries per chunk)
       -> YouTube details/title (AI may overwrite the chosen title)
                                                           [localPipelineWorker.js:339-345,547-548]
       -> voice synthesis (VoiceEngine.synthesizeAll)
       -> speech-to-text alignment (failure is tolerated)
       -> AI images/videos or stock media (Stock.fetchSceneAssets)
       -> captions (SubtitleGenerator.generateAss)
       -> thumbnail + project.json
       -> a checkpoint.json is written at each stage       [localPipelineWorker.js:1548-1562]
  -> status becomes 'ready', the user renders -> runRender  [jobQueue.js:619-688]
  -> FfmpegRenderer.renderVideo                            [localPipelineWorker.js:1447-1546]
  -> status becomes 'completed' with a videoPath in jobs.json
                                                           [jobQueue.js:725-737]
  -> after a crash, JobQueue.init marks interrupted prepares 'failed'
     ("Press Retry") and interrupted renders back to 'ready' [jobQueue.js:43-68]
```

This is the good news: a real, resumable pipeline already exists. It has checkpoints, a retry path, and a clear state machine. It simply is not connected to Autopilot.

### 1d. YouTube upload (manual)

```
User opens YouTube Publishing
  -> selects a completed vp_* job                          [youtube-publishing.js:849-859,911-932]
  -> types the title again, or falls back to job.title -> 'Untitled video'
                                                           [youtubePublishEngine.js:287]
  -> youtubePublish({jobId, destinationId, metadata})
  -> publish() pushes a row into youtube-queue.json and starts a 30 second timer
                                                           [youtubePublishEngine.js:36]
  -> processQueue -> getAccessToken -> uploadVideo (resumable, 4 MB chunks)
  -> the row ends as done with a youtubeUrl; failures become failed/cancelled
  -> resolveJob requires a real jobQueue job with status === 'completed'
                                                           [youtubePublishEngine.js:688-708]
  -> an Autopilot job-* row can therefore never be uploaded
  -> publishing.enabled is stored but never read by any engine
                                                           [autopilotEngine.js:460-464]
  -> stale upload rows and duplicate uploads are possible  [youtubePublishEngine.js:991-995,1027-1031]
```

### 1e. The dead end

```
  autopilot-state.json                              jobs.json
  +------------------------+                        +------------------------+
  | channels               |                        | vp_* jobs              |
  | ideas                  |                        | status: queued         |
  | research (invented)    |                        |        ready           |
  | state.jobs (job-* rows)|   X  NO ARROW AT ALL   |        completed       |
  | run / history / daily  |  <----------------->   | videoPath              |
  +------------------------+                        +------------------------+
          |                                                   |
          +-- run-control flips row flags only                +-- render -> MP4
          +-- scheduler ticks one channel per 60s             +-- YouTube Publishing
                 [autopilotScheduler.js:59-109]                   [youtubePublishEngine.js:688-708]
```

There is no arrow between `autopilot-state.json` and `jobs.json`, and no arrow from a finished render to the YouTube publish queue. The user sees three separate islands: setup, video-making and upload. Bridging those islands is the job of PIPE-01 through PIPE-06.

---

## 2. Recommended flow

This is the target. It is one continuous road from a pasted competitor URL to a video on YouTube, with four visible checkpoints, three caches, two queues and two human gates. Markers used below: `[GATE]` means a human must approve, `[CP]` means a checkpoint is written to disk, `[CACHE]` means a saved result that is reused, `[Q]` means a queue with durable state.

```mermaid
flowchart TD
    A[Competitor channel URL] --> B[One-click setup]
    B --> L1[Lane 1: video list + stats]
    B --> L2[Lane 2: transcripts]
    B --> L3[Lane 3: thumbnails + titles]
    L1 --> C1[(CACHE: channelId|videoId)]
    L2 --> C1
    L3 --> C1
    C1 --> S[AI synthesis: niche, angles, ideas, templates]
    S --> G1{GATE 1: approve templates + ideas}
    G1 -->|rejected| S
    G1 -->|approved| D[Daily Start button]
    D --> LEDGER[[Q: per-day ledger channelId+date+slot]]
    LEDGER --> R[Sequential channel runner: one channel at a time]
    R --> Q1[[Q: jobQueue.enqueue -> jobs.json]]
    Q1 --> SC[Script from approved idea + filled templates]
    SC --> CP1{{CP: script}}
    CP1 --> VN[Scenes / storyboard]
    VN --> CP2{{CP: scenes}}
    CP2 --> AS[Assets: stock/AI images, captions, thumbnail]
    AS --> C2[(CACHE: assets by prompt+style+seed)]
    C2 --> VO[Voice]
    VO --> CP3{{CP: voice + assets}}
    CP3 --> RD[Render: concurrency 1-2]
    RD --> CP4{{CP: videoPath in jobs.json}}
    CP4 --> G2{GATE 2: one approval per run + destination}
    G2 -->|declined| DONE[Terminal: no upload row, MP4s kept, no re-render]
    G2 -->|approved| YQ[[Q: youtube-queue.json]]
    YQ --> YP[YouTube publish: one upload per 30s]
    YP --> H[status + history + daily ledger]
```

### Plain-text version with evidence anchors

```
[Start of setup]
Competitor URL
  -> one-click setup (instead of 14 tabs + 8 forced fields)   PIPE-02
  -> LANE 1: video list + view/like stats                     [a-b-v4 youtube_analyzer.py:117-289]
  -> LANE 2: transcripts, with 30/60/120s backoff             [a-b-v4 youtube_analyzer.py:63-315]
  -> LANE 3: thumbnails + real titles
  -> [CACHE] every lane result keyed channelId|videoId        PIPE-02 / PIPE-06
  -> all lanes must finish -> AI synthesis: niche, angles,
     ideas, script/visual/thumbnail templates                 [autopilotEngine.js:182-207 replaced]
  -> [GATE 1] human approves templates and ideas              [ap-content.js:272-291,406-424]

[Start of daily production]
"Daily Start" button (new, in tab 13 or tab 10)
  -> [Q] per-day ledger check: channelId + date + slot        [a-b-v4 day_run.py:38]
  -> sequential channel runner: channel 1, then 2, then 3    [a-b-v4 autopilot.py:9806-9850;
                                                              videosprint queue-runner.ts:1-59]
  -> for each idea: jobQueue.enqueue -> vp_* job in jobs.json [jobQueue.js:187-207]
  -> autopilotJobId <-> vpJobId mapping saved                 PIPE-01
  -> idea marked 'used' only AFTER the real job exists        PIPE-01 (fixes autopilotEngine.js:946)

[Inside one real job]
script + filled templates -> project.json                     PIPE-04 / videosprint autopilot.server.ts:366-367
  -> [CP] checkpoint.json after script
  -> scenes / storyboard
  -> [CP] checkpoint.json after scenes
  -> assets: stock/AI images, captions, thumbnail
  -> [CACHE] assets by search terms + style + ratio           PIPE-06 (fixes stockMediaEngine.js:513-593)
  -> voice, capped retries                                    PIPE-06 (fixes voiceEngine.js:35)
  -> [CP] checkpoint.json after voice + assets
  -> render with concurrency cap 1-2                          PIPE-03 (fixes localPipelineWorker.js:1548-1562)
  -> [CP] videoPath written into jobs.json                    [jobQueue.js:725-737]

[Finish]
  -> [GATE 2] one approval per run + destination, listing destination, visibility and final title
  -> [Q] youtube-queue.json row with that exact title         PIPE-04 (fixes youtubePublishEngine.js:287)
  -> YouTube publish, one upload per 30s, quota ledger        PIPE-06 (fixes youtubePublishEngine.js:36)
  -> status mirrored back to the autopilot job row            PIPE-01
  -> history + daily rows + per-day ledger marked complete    PIPE-05
```

The two gates are deliberate. The first stops bad research from turning into ten bad videos. The second stops a wrong title or a bad render from being published permanently. Everything between the gates is automatic and can be resumed from the last `[CP]` after a crash.

---

## 3. Step table

Every step of the recommended flow is listed below. "Retry" means what happens when something goes wrong. "Status" means what the user actually sees in the app.

| Step | Input | Output | What can fail | Retry / resume behaviour | How the user sees status |
|---|---|---|---|---|---|
| Capture competitor URL | Pasted channel URL | Channel row in `autopilot-state.json` | Malformed URL, missing @handle, duplicate channel | Validation rejects bad URLs before saving; duplicates are ignored, not added twice | Add Variety list shows the channel name and a "research needed" badge |
| Real research lane 1: video list + stats | Channel URL / ID | Ranked video list with real view/like counts | Network error, rate limit, private channel | Up to 3 tries with 30/60/120s backoff; partial list is cached and resumed | Lane row shows "stats: 12 of 20 videos" with its own progress bar |
| Real research lane 2: transcripts | Video IDs | Transcript text per video | Missing captions, download timeout, bot block | Same capped backoff; a video with no transcript is flagged, not fatal to the lane | Lane row shows "transcripts: 8 ready, 2 skipped" |
| Real research lane 3: thumbnails + titles | Video IDs | Thumbnail files and real titles | Missing thumbnail, bad image data | Cached per `channelId|videoId`; failed items retried within cap | Lane row shows "thumbnails: 20 ready" |
| `[CACHE]` research results | Raw lane results | Reusable entries keyed `channelId|videoId` | Cache file corrupt or unreadable | Rebuild only the missing entry; never re-download a cached one | Small "cached" label on each lane row |
| AI synthesis | All three lane results | Niche, angles, ideas, filled templates | AI unavailable, malformed response | Re-run synthesis only; cached lane results stay intact | "Analysing: writing ideas and templates" with a spinner |
| `[GATE 1]` approve templates + ideas | Synthesised ideas and templates | Approved idea set, chosen title and templates | User rejects everything | Return to synthesis with extra user instructions; nothing is queued until approval | Approval screen lists ideas with Approve / Reject / Edit |
| Daily Start | Approved ideas, enabled channels | A run record in the per-day ledger | Double click, empty schedule, past slot | Ledger makes the second click a no-op; empty schedule shows a warning | Button changes to "Running — channel 1 of N" |
| Per-day ledger check | `channelId + date + slot` | "already fired" or "new" flag | Ledger file unreadable | Treat as unfired but log loudly; never silently skip | Run history shows which slots ran and which were skipped |
| Sequential channel runner | Enabled channels in order | One channel processed at a time | Channel crash, stuck job | Move to next channel only after current video reaches a final state | Progress line "Channel 2 of 5 — Script" |
| `jobQueue.enqueue` | Approved idea + title + templates | Real `vp_*` job in `jobs.json` | Disk write failure, duplicate enqueue | Mapping check prevents a second job for the same idea | Jobs tab shows a real `vp_*` ID next to the autopilot row |
| `[CP]` script checkpoint | Idea + filled templates | `project.json` with title and script | AI overwrite of the chosen title | AI only fills empty fields; checkpoint lets a retry restart at script | Stage badge "Script done" |
| Scenes / storyboard | Script | Scene list | Scene split produces zero scenes | Re-run scene planning up to 2 tries, as today | Stage badge "Scenes done (12 scenes)" |
| `[CP]` scenes checkpoint | Scene list | Saved scene plan | Checkpoint write failure | Rebuild scenes from the script, not from scratch video | Stage badge stays at "Scenes" until saved |
| Assets: images, captions, thumbnail | Scene list | Image/video files, ASS captions, thumbnail | Stock API error, generation timeout | Cached by search terms + style + ratio; retry within cap | Stage badge "Assets: 9 of 12 scenes" |
| Voice | Script text + voice id | Voice-over audio file | TTS timeout, permanent auth error | Max 3 tries with backoff, then mark job failed with reason | Stage badge "Voice done" or "Voice failed — Retry" |
| `[CP]` voice/assets checkpoint | Voice + assets | Saved stage flags in `checkpoint.json` | Crash during write | `JobQueue.init` restores prepare state from checkpoint | Failed prepares show "Press Retry" |
| Render | Ready job, `concurrency 1-2` | MP4 file and `videoPath` | ffmpeg error, disk full, GPU contention | Interrupted renders return to `ready` on restart | Stage badge "Rendering 42%" then "Ready to approve" |
| `[CP]` render checkpoint | MP4 file | `videoPath` in `jobs.json` | `jobs.json` write failure | Job stays `completed` only after the path is saved | Jobs tab shows a Download link |
| `[GATE 2]` final approval | All run MP4s + final titles + destination | ONE publish permission for the run+destination | User declines, or destination not connected | Nothing is uploaded; completed videos stay on disk; no re-render | One dialog listing destination, visibility and titles; public needs a second explicit confirmation |
| `[Q]` youtube-queue.json | Approved video + exact title | Queued upload row with `autopilotJobId + destinationId` | Duplicate row, stale row | `publish()` rejects a second `queued/uploading/done` row with the canonical key | Publishing view shows one row per video |
| YouTube publish | Queued row + OAuth token | `youtubeUrl` on the row | OAuth expired, quota exceeded, network drop | One upload per 30s; resumable 4 MB chunks; quota ledger records the attempt | Row state: queued -> uploading -> done / failed |
| Status + history mirror | Real job state + publish state | Autopilot job row, history, daily rows | Mapping lost, stale status | Mapping from PIPE-01 is the single lookup; missing mapping is shown as "unknown" | Jobs tab status matches the `vp_*` job status |

---

## 4. Parallel vs serial

The rule in plain language: fetching independent facts can happen at the same time because the answers do not depend on each other. Making decisions and producing video cannot, because each step needs the previous step's result and because the machine has one GPU, one disk and one YouTube quota bucket.

| Step | Parallel or serial? | Why | Evidence / pipe |
|---|---|---|---|
| Research lane 1: video stats | Parallel with lanes 2 and 3 | Stats do not depend on transcripts or thumbnails | `youtube_analyzer.py:117-289`; PIPE-02 |
| Research lane 2: transcripts | Parallel across videos, with 30/60/120s backoff | Each transcript is independent; backoff stops a rate-limit storm | `youtube_analyzer.py:63-315`; PIPE-06 |
| Research lane 3: thumbnails + titles | Parallel with lanes 1 and 2 | Independent reads from the same video list | PIPE-02 |
| Research across different channels during setup | Parallel is safe | Setup is read-only and cached; no render or quota is used | PIPE-02 cache key `channelId|videoId` |
| AI synthesis | Must wait for all three lanes | It needs real stats, transcripts and titles before it can write ideas | `autopilotEngine.js:182-207`; PIPE-02 |
| `[GATE 1]` idea/template approval | Must wait for synthesis, and blocks everything after it | Human decision defines what the whole run will make | `ap-content.js:272-291,406-424` |
| Sequential channel runner | Serial — one channel at a time, `channel.schedule.videosPerDay` videos per channel | Both real reference implementations deliberately do one at a time; a 60s one-channel tick is far too slow at 10x volume | `a-b-v4 autopilot.py:9806-9850`; `videosprint queue-runner.ts:1-59`; PIPE-03, PIPE-05 |
| Script writing per job | Serial within a channel | Depends on the approved idea and filled templates | PIPE-04 |
| Assets within one video | Can be parallel per scene after scenes exist; not done today | Scene images do not depend on each other, but all depend on the scene plan | `localPipelineWorker.js:192-284`; PIPE-06 cache |
| Voice vs assets | Can overlap after scenes exist; not done today | Both consume scenes, neither consumes the other's output | `localPipelineWorker.js:192-284` |
| Render | Serialised, concurrency cap 1-2 | One GPU and one disk; the crash recovery assumes a small number of active renders | `jobQueue.js:619-688`; `localPipelineWorker.js:1548-1562`; PIPE-03 |
| YouTube upload | Serial — one upload per 30s | A single publish timer and a shared daily quota | `youtubePublishEngine.js:36`; PIPE-06 |
| Status / history writes | Serial with the job they describe | History must reflect the final real job state, not an assumed one | PIPE-01, PIPE-05 |

---

## 5. Pipe repairs

### PIPE-01 Autopilot run -> jobQueue bridge — P0

- **EVIDENCE**: `autopilotEngine.js:922-956`; `jobQueue.js:187-207,577-617`; `main.js:724,868-869`; a-b-v4 `queue_submitter` at `server.py:17308-17318`.
- **USER PROBLEM**: The user clicks Start run and nothing is ever made, because the run writes bookkeeping rows that no video engine reads.
- **THE FIX**: Add `autopilotEngine.setSubmitJob(fn)` and `setJobStatus(fn)` in the main process, wired in `initRound9()` beside `ap.setEmitter(...)`; call `submitJob({autopilotJobId, payload})` from `run-start`, where payload is `{topic: idea.title + '. ' + idea.summary, title: idea.title, voice/style/ratio from channel defaults}`. Save an `autopilotJobId <-> vpJobId` mapping and mirror real status back via `jobQueue.onChange -> setJobStatus` in `initRound9()` (one call per terminal transition). On launch, call `jobQueue.retry(vpJobId)` for mapped interrupted jobs; mark an idea `used` only on terminal success. Stop halts the runner and cancels only unmapped rows; an in-flight mapped render finishes. Pause/resume may forward to real `vp_*` jobs.
- **WHY THIS WAY**: The alternative is to let `jobQueue` poll `autopilot-state.json` for queued rows. That was rejected because polling creates a second source of truth and a delay; the same-singleton callback follows the bridge pattern proven in a-b-v4 `server.py:17308-17318`. `main.js:868-869` is only the renderer entry point, not the bridge.
- **IMPACT / EFFORT / PRIORITY**: Impact very high — one click finally produces videos. Effort small-to-medium: one callback, one mapping field, one status mirror. Priority P0, because without this bridge no other pipe can produce a video.
- **CONNECTIONS**: Feeds the serial runner in PIPE-03; needs the title and template payload from PIPE-04; depends on the ledger in PIPE-05 to avoid double enqueue; gives the publish step a real `vp_*` job to upload.
- **DONE WHEN**: Clicking Start run creates one `vp_*` job in `jobs.json` per approved idea with the chosen title; an idea keeps its prior `approved` or `new` status if enqueue fails or the job is still running; each autopilot job row shows its matching `vpJobId` and live status; Stop cancels only unmapped rows; a restart resumes mapped interrupted jobs through `jobQueue.retry`.

### PIPE-02 One-click setup with parallel lanes — P1

- **EVIDENCE**: `buildResearch` at `autopilotEngine.js:182-207`; a-b-v4 `Brain/Autopilot/youtube_analyzer.py:117-289`.
- **USER PROBLEM**: The user must click through many tabs to add one channel, and the "research" the app shows is invented locally instead of describing the channel they pasted.
- **THE FIX**: Replace the eight-field add form with URL plus an optional video count. One setup action fires three lanes — real video list and stats, transcripts, thumbnails and titles — through a NEW `channelResearch.js` adapter: stage (a) metadata via the existing Google OAuth/Data API path, stage (b) transcript fetching as a separately justified bundled fetcher with 30/60/120 s backoff. Reuse named algorithms from a-b-v4, not its Python runtime or analyser file. When all available lanes finish (a partial stage (b) is labelled "transcripts pending"), AI synthesis produces niche, angles, ideas and filled templates. The eight old add-form fields are not deleted: REM-01 keeps them as optional Advanced overrides; only the URL is required. Cache every result under `channelId|videoId`. Show one progress line per lane so the user knows what is still working.
- **WHY THIS WAY**: The alternative is to keep the single fake `buildResearch` call and simply show more fields. That was rejected because invented data cannot produce correct titles, templates or ideas, so the rest of the pipeline would still make the wrong videos even if the screens looked fuller.
- **IMPACT / EFFORT / PRIORITY**: Impact high — removes forced fields and replaces fiction with real channel facts. Effort medium: adapt analyser calls and cache storage. Priority P1, because PIPE-01 can deliver value with today's ideas first.
- **CONNECTIONS**: Supplies real source titles to PIPE-04; defines the cache entries managed by PIPE-06; produces the approved idea set consumed by the Daily Start flow in the recommended diagram.
- **DONE WHEN**: Pasting one URL produces real stats and thumbnails in a single action; with stage (b) included, transcripts are also real; without it the lane is labelled "transcripts pending" and the setup is marked partial. Each lane shows independent progress; a second call for the same `channelId|videoId` shows "cached" labels and succeeds with the network unplugged (a network-log harness can also verify zero requests).

### PIPE-03 Daily run pipeline with checkpoints and serialization — P0

- **EVIDENCE**: `jobQueue.js:43-68,619-688`; `localPipelineWorker.js:1548-1562`; a-b-v4 `_run_multi_channel_worker` at `Brain/Autopilot/autopilot.py:9806-9850`; videosprint `src/lib/queue-runner.ts:1-59`.
- **USER PROBLEM**: There is no single daily Start that makes videos for every channel, and the existing 60-second scheduler handles one channel per tick, which is far too slow when the user runs ten channels.
- **THE FIX**: Add one Daily Start button that calls a channel runner. The runner walks channels in order, enqueues `channel.schedule.videosPerDay` videos per channel (NO 1-video/day cap), waits until each reaches a final state, then moves to the next channel. The missing trigger is explicit: after `runPrepare` sets a mapped job to `ready` (`jobQueue.js:619-655`), `jobQueue.kick()` must call `runRender` (`jobQueue.js:657-688`) automatically for mapped autopilot jobs — today the user clicks Render in My Jobs. Cap render concurrency at 1-2. Reuse `checkpoint.json`; on startup call `jobQueue.retry(vpJobId)` for mapped interrupted jobs (`jobQueue.js:43-68,209-212`) and keep ideas `new` until terminal success. Stop must leave completed videos untouched. Show a per-channel summary at the end.
- **WHY THIS WAY**: The alternative is to run all channels at once in parallel. That was rejected because renders and uploads share one GPU, one disk and one YouTube quota, and both reference implementations — a-b-v4's worker and videosprint's queue-runner — deliberately process one video at a time.
- **IMPACT / EFFORT / PRIORITY**: Impact very high — the intended daily workflow exists for the first time. Effort medium: one runner, one button, one concurrency setting. Priority P0, paired with PIPE-01 and PIPE-05.
- **CONNECTIONS**: Uses the bridge from PIPE-01; needs the on-disk ledger from PIPE-05 so a restart does not repeat the day; needs the title and template payload from PIPE-04 so each channel renders with its own identity; applies the render caps from PIPE-06.
- **DONE WHEN**: One Daily Start with channel A at 2/day and channel B at 1/day produces three MP4s with real `videoPath` values in A,A,B order with ZERO manual Render clicks; 10+ channels all appear in the runner with no added cap; a crash mid-run resumes from the last checkpoint via startup retry; the active render count never exceeds the configured cap; the run ends with a per-channel summary.

### PIPE-04 Title/template propagation through render and publish — P0

- **EVIDENCE**: `dashboard.js:2658-2676` has no title key; AI overwrite at `localPipelineWorker.js:339-345,547-548`; title fallback at `youtubePublishEngine.js:287`; templates unused at `autopilotEngine.js:911-920`; videosprint `src/lib/autopilot.server.ts:366-367` uses `fill()`.
- **USER PROBLEM**: The title the user chooses can be silently overwritten by AI metadata and is typed again at upload time, while the templates the user saved are never actually filled into the video.
- **THE FIX**: Add a real title field to Paste Script mode. Carry the chosen title plus filled script, description, tags and thumbnail templates from the approved idea into `project.json` and into the YouTube metadata object. Let AI fill only empty fields, never replace a chosen title. Show the final title at `[GATE 2]` and reuse that exact value for the upload row, so the user types it once. Follow the `fill()` behaviour of videosprint `autopilot.server.ts:366-367`.
- **WHY THIS WAY**: The alternative is to infer the title from the script at upload time, as `youtubePublishEngine.js:287` does today. That was rejected because an inferred title can disagree with the approved idea and with the rendered video, and the user cannot see the mismatch until after publishing.
- **IMPACT / EFFORT / PRIORITY**: Impact high — the user's choice survives from idea to YouTube. Effort medium: form field, payload field, `project.json` field, publish payload field. Priority P0, because publishing a wrong title is not reversible.
- **CONNECTIONS**: Required by the PIPE-01 job payload and the PIPE-03 runner; supplies `[GATE 2]` in the recommended flow; pairs with PIPE-02 for real competitor titles; shares cache keys with PIPE-06 for template fills.
- **DONE WHEN**: The chosen or approved title appears unchanged in `project.json`, in the rendered job's state, in the YouTube queue row and on YouTube; editing a template before approval changes the generated script.

### PIPE-05 Scheduler persistence and idempotency — P0

- **EVIDENCE**: in-memory `fired` Set at `autopilotScheduler.js:12`; empty days/times skip at `autopilotScheduler.js:77`; defaults at `autopilotStore.js:149-166`; per-day on-disk ledger and a-b-v4 `Brain/Autopilot/day_run.py:38` `day_plan`.
- **USER PROBLEM**: A scheduled run can be silently skipped when days and times are empty, or repeated after a restart because the record of "already fired" lived only in memory.
- **THE FIX**: Write a per-day on-disk ledger keyed by `channelId + date + slot`, similar to a-b-v4's `day_plan`. A fired slot survives restart. Treat empty days/times as a visible warning instead of a silent skip. Make Daily Start check the ledger before enqueueing, so a double click cannot make two videos for the same slot. Show the ledger in Run history so the user can see which slots ran.
- **WHY THIS WAY**: The alternative is to keep the in-memory `fired` Set and clear it at midnight. That was rejected because a restart just before midnight would still re-fire the slot, and an in-memory flag cannot be inspected by the user when they wonder whether a run happened.
- **IMPACT / EFFORT / PRIORITY**: Impact high — the user can trust that each slot runs once. Effort small-to-medium: one JSON ledger plus two checks. Priority P0, because it prevents duplicate videos and duplicate uploads.
- **CONNECTIONS**: Works with the PIPE-03 runner and the PIPE-01 bridge; the ledger is one of the durable queues in the recommended diagram; shares the status area with PIPE-06's quota counts.
- **DONE WHEN**: Restarting the app does not repeat an already-fired slot; an empty schedule shows a visible warning; clicking Daily Start twice for the same channel and day produces one video.

### PIPE-06 Cache keys, retry caps and quota spread — P1

- **EVIDENCE**: `stockMediaEngine.js:513-593` hashes its cache key with sha256 but includes `videoId`, so a new video misses even for identical terms; `SESSION_RETRY_DEFAULT = 20` at `voiceEngine.js:35` (while `ATTEMPTS_PER_ENGINE = 2` is at `:32`); `localPipelineWorker.js:24-47,1942-1960`; one upload per 30s and no quota ledger at `youtubePublishEngine.js:36`.
- **USER PROBLEM**: The app can pay twice for the same assets, retry a voice call twenty times, and upload without keeping a visible record of the ~1600-unit-per-upload quota.
- **THE FIX**: Keep sha256 hashing but remove `videoId` from `assetCacheKey` (`stockMediaEngine.js:513-523`). Cap session voice retries at 3. Keep render concurrency at 1-2 and one upload per 30 seconds. Count each successful `videos.insert` as ~1600 units against a 10,000/day budget, stop the run visibly at "quota exhausted", and show per-day upload and retry counts in the status area. Per-channel volume is `channel.schedule.videosPerDay`, not a 1-video cap.

  **Default caps**: 3 session voice retries; 1-2 renders at once; 1 upload per 30s; quota stop at remaining budget; `videosPerDay` per channel.

  **What is cached so nothing is paid for twice (PIPE-06 scope only)**:
  - channel research keyed by `channelId|videoId` (from PIPE-02)
  - stock media keyed by search terms + style + aspect ratio (sha256, WITHOUT `videoId`)
  - generated voice keyed by exact text + voice id (existing worker behaviour)
  - upload results keyed by `autopilotJobId + destinationId`

  The other cache families (scene images, template fills, thumbnail analysis) already exist or are out of scope for PIPE-06; adding eight new schemes was rejected as overengineering.
- **WHY THIS WAY**: The alternative is to raise retry counts until failures stop appearing. That was rejected because twenty `VoiceEngine` session retries (`SESSION_RETRY_DEFAULT`, `voiceEngine.js:35`) can spend quota on a permanent error and hide the real cause from the user, whereas a capped retry reports a clear failure that the user can act on.
- **IMPACT / EFFORT / PRIORITY**: Impact medium — lower cost and clearer failures. Effort small-to-medium: cache key changes, retry constants, one ledger. Priority P1, after the P0 connection repairs.
- **CONNECTIONS**: Defines the caches in PIPE-02; supplies the render caps in PIPE-03; gives PIPE-04 template fills a stable cache key; shares the status area with PIPE-05's ledger display.
- **DONE WHEN**: Repeating a video shows "cached" on the reused assets and succeeds with the network unplugged; the per-job log never shows more than 3 session voice retries; the status area shows the per-day upload count and a visible "quota exhausted" state when the 10,000-unit/day budget is spent (~1600 per successful upload).
