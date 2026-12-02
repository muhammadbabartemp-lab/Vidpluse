# ROADMAP.md — VidPulse AI Studio: from isolated tabs to one-click channels and one daily Start

## Executive summary
- Today's "Start run" writes bookkeeping rows into `autopilot-state.json` and calls no render queue, so one click produces zero videos and zero uploads (`autopilotEngine.js:922-956`, `:953`).
- Competitor research is fabricated locally with hashed view counts and canned transcripts, and "add channel" requires eight forced fields plus a dozen manual tab visits (`autopilotEngine.js:175-243`, `ap-variety.js:163-232`).
- The real render engine, publish queue, and scheduler exist but are disconnected; the scheduler's fired set is memory-only and can silently skip or double-fire after restart (`autopilotScheduler.js:12,59-109`).
- This roadmap orders the canonical P0–P2 items so one validated URL yields a researched channel and one daily Start yields one real `vp_*` render and one upload per channel, sequentially and idempotently.
- P3 is empty for the user's goal; the Python monolith, cookie/anti-bot tooling, 1,348 variants, dead cron, and first-party server are explicitly deferred with reasons.

**One-sentence goal:** One click to add a competitor channel, one daily Start to create and upload videos for every channel.

## Cycle 1 critic corrections (authoritative — overrides conflicting text below)
- **Aliases, not separate builds:** ADD-01 = MISS-01 (research); ADD-02 = MISS-03 = PIPE-03 (runner); ADD-03 = MISS-05 = PIPE-04 (title/template propagation); ADD-05 = MISS-06 (templates). All IDs stay for document interoperability, but each cluster has one dependency chain and one DONE WHEN.
- **Wave 0 now includes REM-05** (replace the false "Publishing is On" text now) and **Wave 1 includes REM-03 before ADD-02** (merge all three `videosPerDay` paths, including `settings.schedule.videosPerDay` at `ap-ops.js:537`, without a `SCHEMA_VERSION` bump).
- **Main-process seams:** PIPE-01 means `autopilotEngine.setSubmitJob(fn)` + `setJobStatus(fn)`, wired in `initRound9()` beside `ap.setEmitter`; submit payload is `{topic: idea.title + '. ' + idea.summary, title: idea.title, voice/style/ratio from channel defaults}`. The renderer IPC is only the entry point.
- **Approval + dedupe + quota:** one `requestPublishApproval` invoke/event pair; `publish()` rejects a duplicate `autopilotJobId + destinationId`; a `videos.insert` costs ~1600 of 10,000 daily units and the run stops visibly at the budget.
- **Restart recovery:** call `jobQueue.retry(vpJobId)` for mapped interrupted jobs on launch; an idea becomes `used` only on terminal success.
- **Volume:** per channel use `channel.schedule.videosPerDay` (no 1-video/day cap); test 10+ channels; MISS-07 adds a per-channel daily target and "daily goal reached" state.
- **Minimal status is P0 in Wave 2**, not P2: completed/failed/uploaded per channel and uploadsToday. Charts and quota analytics remain P2.
- **ADD-01 is High effort**: (a) metadata via existing OAuth first; (b) transcript fetcher separately justified. REM-02 depends on (a) only. Videosprint extraction is limited to pure functions/data; `runAllChannels` is reimplemented against `jobQueue`.
- **REM-06** is now only "remove legacy `autopilot.js` at `index.html:2504` after a verification build"; there is no duplicate desktop-adapter tag (`index.html:15` is the only one). Copy buttons at `ap-research.js:501-503,739-740` work and are kept.

## Table of contents
1. [Scope and how to read this roadmap](#1-scope-and-how-to-read-this-roadmap)
2. [Dependency resolution: the order chosen and why](#2-dependency-resolution-the-order-chosen-and-why)
3. [P0–P3 work items](#3-p0p3-work-items)
4. [Build order](#4-build-order)
5. [Definition of done for the roadmap](#5-definition-of-done-for-the-roadmap)
6. [Deferred by design (P3)](#6-deferred-by-design-p3)
7. [Removal safety](#7-removal-safety)

---

## 1. Scope and how to read this roadmap

This is an advise-only audit artifact. It changes no product code and commits to no dates. It sequences work already identified in `APP_UNDERSTANDING.md`, using only the canonical IDs and titles supplied for this audit. Every ID in the table below is drawn verbatim from that list; no new work item is invented.

The target is narrow and testable. The user wants to paste a competitor channel URL, click once, and receive a channel whose research came from a real source. They want to repeat that for an unlimited set of channels. They want one daily Start button that walks those channels one at a time, renders a real MP4 for each with a title they chose, queues each finished video for upload, and shows status. Everything in this roadmap is judged against that chain.

Three facts drive the ordering. First, there is no arrow between `autopilot-state.json` and `jobs.json`: Autopilot rows are `job-*` bookkeeping, while the render engine only understands real `vp_*` jobs (`youtubePublishEngine.js:688-708`). Second, the local pipeline worker is already a checkpointed, resumable system (`jobQueue.js:43-68`); Autopilot simply never calls it. Third, "chosen title" is illusory: Paste Script mode has no title field, the topic comes from the first 100 characters, and AI metadata can overwrite it (`dashboard.js:2658-2676,2786-2792`). Starting with interface cleanup would leave all three defects intact, so the order starts with bridges and identity, then input truth, then orchestration, then publication.

Two P1 items are deliberately pulled into the first build window: **ADD-08** (URL/import validation) and **ADD-05** (template gallery + fill). This is a dependency decision, not a reprioritisation of P1. ADD-01 cannot be called "real research" if its input is an unvalidated string from a regex extractor (`autopilotEngine.js:99-109,630-649`), and PIPE-04 cannot propagate templates until a fill operation exists. Their P1 labels stay unchanged; their early slots are stated below.

## 2. Dependency resolution: the order chosen and why

The following constraints are resolved in the build order rather than left implicit:

- **PIPE-01 before ADD-02 and MISS-03.** A runner without a bridge to `jobQueue.enqueue` is the current broken behaviour restated. PIPE-01 is a Wave 0 foundation.
- **ADD-06 before PIPE-03 and PIPE-05.** Checkpoints and scheduler persistence need a durable ledger; without idempotency keys and idea recovery, a checkpoint is another in-memory Set and a restart re-fires slots. ADD-06 is Wave 0.
- **ADD-01 before REM-02.** Synthetic research cannot be deleted while it is the only source; removing it first leaves the Research tab with no output. REM-02 follows ADD-01 in the same wave.
- **REM-05 has no dependency.** The "Publishing is On" text is false today (`ap-ops.js:399-413`); replace it with honest manual-handoff copy in Wave 0, and update the copy again when ADD-04 lands later. Delaying a one-line honesty fix would leave a false claim in the UI for three waves.
- **ADD-05 before the title cluster.** ADD-03, MISS-05 and PIPE-04 are one alias cluster with a single dependency (ADD-05) and one wave (Wave 1). Propagation needs a typed title and a fillable template; the fill operation is ADD-05 in Wave 0.
- **ADD-08 before ADD-01.** Validation is pulled forward because real research is only meaningful on a resolved channel identifier.
- **Title cluster before runner cluster.** The acceptance block requires six completed MP4s with chosen titles (three channels × two videos). A runner starting before propagation would submit titles that get overwritten downstream, forcing a redo. Propagation completes in Wave 1; the runner starts in Wave 2.

No cycle is introduced. The dependency chains are: `ADD-08 → ADD-05 → ADD-03/MISS-05/PIPE-04`; `PIPE-01 + ADD-06 + REM-03 + PIPE-04 → ADD-02/MISS-03/PIPE-03`; `ADD-08 → ADD-01/MISS-01`; `ADD-02 → ADD-04 → MISS-04`. Aliases inside a cluster never depend on each other; they share one dependency and one wave. The graph is acyclic and the waves below are a topological order.

## 3. P0–P3 work items

| ID | Title | Priority | Depends on | Why now |
|---|---|---|---|---|
| PIPE-01 | autopilot->jobQueue bridge | P0 | — | Without it no Autopilot click can reach the real render engine; this is the dead end at `main.js:868-869`. |
| ADD-06 | persistent ledger/idempotency/idea recovery | P0 | — | State resets on schema mismatch and ideas are lost on stop; every later checkpoint needs a durable base (`autopilotStore.js:203-213`, `autopilotEngine.js:946,985`). |
| ADD-03 | title field + propagation | P0 | ADD-05 | One canonical cluster with MISS-05 and PIPE-04, all Wave 1. Paste Script mode has no title field and AI metadata can overwrite the derived topic; chosen titles are a stated acceptance condition. |
| PIPE-03 | daily run checkpoints/serialization | P0 | PIPE-01, ADD-06, REM-03, PIPE-04 | Alias of ADD-02/MISS-03, all Wave 2: the daily run survives interruption and processes channels one by one. |
| PIPE-05 | scheduler persistence/idempotency | P0 | ADD-06 | The fired set is memory-only, so a restart can repeat a slot or skip one entirely. |
| ADD-01 | real research/onboarding | P0 | ADD-08 | Replaces fabricated hashes and canned transcripts with a resolved channel and real source data (`autopilotEngine.js:175-243`). |
| REM-02 | delete synthetic research after ADD-01 | P0 | ADD-01 | Removes the fake path only once a real path has replaced it, so the Research tab never goes blank. |
| MISS-01 | real research | P0 | ADD-08 | Alias of ADD-01, both Wave 1 with the same external dependency; names the user-visible outcome so completion is not inferred from a code merge. |
| MISS-02 | one-click setup | P0 | ADD-01 | The eight-field form and chained manual tab clicks must collapse into the single promised click. |
| PIPE-04 | title/template propagation | P0 | ADD-05 | Alias of ADD-03/MISS-05, all Wave 1. Stored templates are never read by the pipeline (`autopilotEngine.js:911-920`); chosen titles and templates must reach the render project. |
| ADD-02 | daily Start sequential runner | P0 | PIPE-01, ADD-06, REM-03, PIPE-04 | One canonical cluster with MISS-03 and PIPE-03, all Wave 2. The only Start today finalises bookkeeping at `:953`; this is the actual one-click, one-channel-at-a-time runner. |
| MISS-03 | sequential runner | P0 | PIPE-01, ADD-06, REM-03, PIPE-04 | Alias of ADD-02/PIPE-03, all Wave 2: user-visible proof that channels are processed in order rather than queued as inert rows. |
| MISS-07 | persistent schedule | P0 | PIPE-05 | Daily scheduling must survive restart without duplicate or skipped slots. |
| ADD-04 | auto-publish with approval gate | P0 | PIPE-01, ADD-06 | Completed renders must reach the publish queue, with explicit approval and no duplicate uploads. |
| MISS-04 | auto-upload | P0 | ADD-04 | User-visible outcome: a finished MP4 appears as an upload queue row after the ADD-04 approval, not by a second manual workflow. |
| MISS-05 | title | P0 | ADD-05 | Alias of ADD-03/PIPE-04, all Wave 1: the typed title is the one on the MP4 and the upload row. |
| REM-05 | remove false publishing text | P0 | — | The "Publishing is On" claim is untrue today; replace it with honest copy in Wave 0, then update again when ADD-04 lands. |
| ADD-08 | URL/import validation | P1 | — | Pulled into Wave 0: ADD-01 needs validated inputs; imports are currently unbounded and regex-based. |
| ADD-05 | template gallery + fill | P1 | ADD-08 | Pulled into Wave 0: PIPE-04 needs a real fill operation; the external trees show the missing behaviour (`autopilot.functions.ts:510-626`). |
| PIPE-02 | setup parallel lanes | P1 | PIPE-01 | Research lanes can be parallel once the render queue bridge is stable; render execution stays serial. |
| ADD-09 | parallel research lanes | P1 | ADD-01, PIPE-02 | Multiple channels should be researched concurrently while production remains ordered. |
| MISS-06 | templates consumed | P1 | ADD-08 | Alias of ADD-05, both Wave 0: verifies templates are actually filled into prompts, descriptions, tags, and thumbnail prompts, not just stored. |
| MISS-09 | failure visibility/retry | P1 | ADD-06, PIPE-03 | Autopilot logs are emitted but not persisted, so errors vanish on restart (`autopilotEngine.js:153-166`). |
| MISS-10 | safe validation | P1 | ADD-08 | User-visible counterpart to ADD-08: invalid URLs and imports fail clearly instead of silently storing junk. |
| REM-01 | collapse 14 tabs | P1 | ADD-02, ADD-04 | The 14-tab dashboard can be reduced only after the flow it scattered is working end to end. |
| REM-03 | merge videosPerDay | P1 | — | Three paths exist (`autopilotStore.js:120,164`, `ap-ops.js:537`) and the one users edit is ignored (`autopilotEngine.js:932`); merge before ADD-02, not after. |
| REM-04 | remove dead controls | P1 | ADD-01, ADD-02 | Buttons answering "not available in this build" are removed once their real replacements exist. |
| REM-07 | no 1348-variant/cookie imports | P1 | ADD-08, ADD-05 | A guard on import scope so validation and gallery work are not undone by bulk variant imports. |
| ADD-07 | status/cost/quota counters | P2 | ADD-02, ADD-04 | Counters are meaningful only once real jobs and real uploads generate the events to count. |
| ADD-10 | title-quality helpers | P2 | ADD-03, PIPE-04 | Title guidance is useful only after the title field and propagation path are reliable. |
| REM-06 | remove legacy `autopilot.js` tag | P2 | — | `index.html:2504` loads a second UI layer (`AutopilotUI`); ship one verification build with the tag disabled, then remove it. The adapter at `index.html:15` stays. |
| REM-08 | hide display-only parallelism | P2 | PIPE-02, ADD-09 | Once real parallel research lanes exist, display-only parallelism is no longer needed as a stand-in. |
| MISS-08 | cost/quota visibility | P2 | ADD-07 | User-visible counterpart to ADD-07; grouped with P2 because it follows real activity. |
| P3 | none required for the user's goal | P3 | — | See [Deferred by design](#6-deferred-by-design-p3); no P3 item is on the critical path. |

## 4. Build order

**Wave 0 — foundations.** Build PIPE-01 (main-process `setSubmitJob`/`setJobStatus` bridge), ADD-06 (persistent ledger/idempotency/idea recovery), ADD-08 (URL/import validation), ADD-05 + MISS-06 (template gallery, fill and verification — one cluster), and REM-05 (replace false publishing text now). The bridge and ledger are the missing pieces of every later flow. Validation precedes the gallery because template imports need the same boundary checks as channel URLs; the gallery precedes propagation because it supplies the fill operation.

**Wave 1 — input truth and propagation.** Build ADD-01 (real research/onboarding) on ADD-08, then REM-02 (delete synthetic research after ADD-01), MISS-01 (real research) and MISS-02 (one-click setup). Alongside that chain, build REM-03 (merge all three `videosPerDay` paths) and PIPE-05 (scheduler persistence/idempotency) on ADD-06. Build the title/template cluster ADD-03 + MISS-05 + PIPE-04 on ADD-05 — one dependency, one wave, one DONE WHEN. No runner starts in this wave.

**Wave 2 — the daily run.** Build the single runner cluster ADD-02 + MISS-03 + PIPE-03 after PIPE-01, ADD-06, REM-03 and PIPE-04 are present; this is where one Start submits real `vp_*` jobs with chosen titles, `channel.schedule.videosPerDay` videos per channel, one channel at a time. Then MISS-07 (persistent schedule + daily goal target from PIPE-05), and the minimal in-app status counts (completed/failed/uploaded per channel, uploadsToday). Stop and resume must be tested here, with startup `jobQueue.retry(vpJobId)` recovery and ideas returned to `new` until terminal success. Test 10+ channels.

**Wave 3 — publishing and clean room.** With REM-05 already honest from Wave 0, build ADD-04 (auto-publish with `requestPublishApproval` IPC and `publish()` dedupe) on PIPE-01 and ADD-06: completed jobs become upload rows only after approval, the canonical key prevents double submission, and the ~1600-unit quota ledger stops the run visibly at the budget. Then MISS-04 (auto-upload) and REM-01 (collapse 14 tabs around Add channel -> Approve ideas/templates -> Daily Start with an inline final-title preview), so the cleaned room ships with the met goal. The ONE `requestPublishApproval` boolean appears when the run completes, once per run+destination, never at Start and never per video. At the end of Wave 3 the user's goal is met; everything after is consolidation. YouTube's ~10,000-unit daily quota caps this at roughly six uploads/day, so "unlimited channels" means no app-side cap, not unlimited same-day uploads.

**Wave 4 — consolidation (P1).** Build PIPE-02 (setup parallel lanes), ADD-09 (parallel research lanes), MISS-09 (failure visibility/retry), MISS-10 (safe validation), REM-04 (remove only genuinely dead controls — copy buttons at `ap-research.js:501-503,739-740` work and stay), and REM-07 (no 1348-variant/cookie imports). Research may fan out here; video production stays serial.

**Wave 5 — instrumentation and pruning (P2).** Build ADD-07 (charts/analytics counters beyond the Wave 2 minimum) and ADD-10 (title-quality helpers), then REM-06 (remove legacy `autopilot.js` after a verification build), REM-08 (hide display-only parallelism), and MISS-08 (cost/quota detail view). These follow real activity rather than enable it.

## 5. Definition of done for the roadmap

Done when all of the following hold in a real Electron run, not in a harness:

1. **One URL → one researched channel.** Pasting a single competitor URL and clicking once produces a channel row whose research came from ADD-01's real source, with no synthetic hashed view counts or canned transcripts remaining (REM-02).
2. **Three channels × two videos → one Start → six real jobs.** Adding three channels with `videosPerDay = 2` and clicking the single daily Start creates six real `vp_*` jobs in `jobs.json`, submitted one channel at a time through PIPE-01, with no `job-*` bookkeeping rows substituted for them. Repeating one-click setup for 10+ channels shows all of them in the runner with no new cap.
3. **Six completed MP4s with chosen titles.** All six jobs reach `completed` with a real `videoPath`, and each title is the value the user typed — captured by ADD-03, MISS-05 and PIPE-04 (one canonical cluster) without downstream overwrite.
4. **Six upload queue rows.** After the ADD-04 approval (requestPublishApproval invoke/event, public visibility explicitly confirmed separately), six rows appear in the YouTube publish queue, each resolving to a completed real job, deduped by `autopilotJobId + destinationId`, with status visible in the UI from the Wave 2 minimum counters.
5. **Status is visible throughout.** Research, render, title, and upload states are observable during the run, with completed/failed/uploaded per channel and uploadsToday visible in-app; failures remain visible after a restart through ADD-06 and MISS-09.
6. **Restart mid-run resumes without duplicates.** Killing the app after the first of three channels and relaunching resumes at the second channel using startup `jobQueue.retry(vpJobId)`; the first is neither re-researched, re-rendered, nor re-uploaded; no scheduler slot fires twice; ideas keep their prior `approved`/`new` status until terminal success; the run stops with "quota exhausted" if remaining units are insufficient (ADD-06, PIPE-03, PIPE-05, PIPE-06, MISS-07).
7. **No new feature depends on a removed one.** REM-02, REM-05, REM-01, REM-03, REM-04, REM-07, REM-06, and REM-08 are each verified by grep and UI walkthrough to have no live caller relying on the behaviour they remove; the dependency column above is the authority for what must exist first.

## 6. Deferred by design (P3)

No P3 item is required for the user's goal. The following are explicitly out of scope, with one-line reasons:

- **1,348 templates** — unverified bulk data, not a prerequisite for the small real template set PIPE-04 consumes; REM-07 guards against importing them.
- **Python `server.py`** — a 1.2 MB monolith whose analyser, runner, and publish bridge are better extracted as small pieces than ported wholesale into a local-only Electron app.
- **Cookie/anti-bot tools** — `saved_settings/*cookies.json`, `flow_accounts.json`, `ext_profiles.json`, and the reCAPTCHA guides are out of scope for research built on the allowed YouTube Data API and documented OAuth.
- **Videosprint's dead cron** — only a dead `cron-auth.ts` exists, so there is no working scheduler to copy; PIPE-05 supplies persistence.
- **First-party server revival** — `config.apiBaseUrl = 'local://offline'` is a deliberate product constraint; a server would change the architecture, not complete the workflow.

## 7. Removal safety

Every removal is gated by a dependency in the table. Synthetic research goes after ADD-01 stage (a); false publishing text is replaced in Wave 0 with honest manual-handoff copy and updated again when ADD-04 lands; the 14 tabs collapse in Wave 3 after ADD-02 and ADD-04; all three `videosPerDay` paths merge in Wave 1 before ADD-02; dead controls go after ADD-01 and ADD-02; variant/cookie imports are blocked after ADD-08 and ADD-05; the legacy `autopilot.js` tag needs a verification build (no adapter duplication exists); display-only parallelism waits for PIPE-02/ADD-09. Acceptance statement 7 makes the absence of reverse dependencies an explicit release check, so no UI is deleted while it still has a job to do.
