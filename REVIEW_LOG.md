# REVIEW_LOG.md — VidPulse AI Studio critic ledger

## Executive summary
- This file is the running record of critic review for the Phase 4 advisory audit. No product code changed.
- The app is a local-only Electron desktop tool; the two external source trees are evidence, not code to vendor.
- The central gap is that Autopilot "Start run" writes bookkeeping rows and never calls the real video queue.
- Cycle 1 critic pass ran and FAILED the first draft; the authoritative corrections are in section 5.
- Every accepted recommendation must carry seven fields and cite a real file and line before it can close.

## Table of contents
1. [Review state](#1-review-state)
2. [Standing evidence rules](#2-standing-evidence-rules)
3. [Pre-emptively rejected suggestions](#3-pre-emptively-rejected-suggestions)
4. [Known evidence corrections from scouts](#4-known-evidence-corrections-from-scouts)
5. [Critic findings](#5-critic-findings)

---

## 1. Review state

| Cycle | Stage | Critic pass | Notes |
|---|---|---|---|
| 0 | Documents drafted | Done | Evidence collected; seven documents written. |
| 1 | Three critics attacked all documents | FAIL -> fixes applied | 27 MUST FIX findings (Critic 1: 13, Critic 2: 11, Critic 3: 4 with overlaps). Fixes listed in section 5. |
| 2 | Re-review after cycle 1 fixes | FAIL -> fixes applied | Two critics found 12 MUST FIX items (stale "supersedes", duplicate-adapter premise, split alias waves, Stop semantics, publish key hand-wave, transcript deferral contradiction, stale PIPE-06 list, wrong voice line). |
| 3 | Re-review after cycle 2 fixes | FAIL -> fixes applied | Two critics found 4 MUST FIX items (stale "3 MP4s", alias self-dependencies, three approval models, missing auto-render trigger). |
| 4 | Final re-review after cycle 3 fixes | FAIL -> last allowed cycle | Two critics found 3 residual MUST FIX stale-text items (inline publish approval at Start, GATE 2 reject-to-script diagram edge, MISS-01 self-dependency). Safety limit reached: fixes applied below, NO further critic cycle run. |

Cycle 0 held only scouted evidence. Cycle 1 was a real critic pass, not a pre-filled status.

## 2. Standing evidence rules

These rules bind every critic and every recommendation in this ledger. A recommendation that fails any rule is rejected without further debate.

1. **Seven required fields.** Every recommendation must state all seven: **EVIDENCE**, **USER PROBLEM**, **THE FIX**, **WHY THIS WAY**, **IMPACT / EFFORT / PRIORITY**, **CONNECTIONS**, **DONE WHEN**. The critic-findings table in section 5 uses different columns because it records reviews, not recommendations. A recommendation missing any of the seven is rejected.
2. **Evidence lives in the finding.** The `finding` field must name at least one real file and line (or a named function when line numbers drift). "The code seems to..." is not evidence. Claims without a file and line are rejected.
3. **Generic advice is rejected.** No recommendation may be a stock platitude about speed, feature count, user feel, or metrics. Each recommendation must name the specific gap, the specific file, and the specific change.
4. **No contradiction across files.** A recommendation may not contradict `APP_UNDERSTANDING.md`, `CONTRACT.md` where it matches code, or any other accepted row in this ledger. Where docs and code disagree, code wins, as recorded in `APP_UNDERSTANDING.md` section 8. If two critics disagree, both rows stay open with opposing verdicts until a later cycle resolves them.
5. **No overengineering.** Recommend the smallest change that closes the gap. Do not propose a new framework, a rewrite, a new service, or a wholesale port when a local edit will do. A recommendation that adds layers unrelated to the named gap is rejected.
6. **Uncommitted working-tree UI changes are out of scope.** At intake the tree already held uncommitted Add Variety visual work: modified `autopilot-v2.css`, `style.css`, `ap-channels.js`, `ap-content.js`, `ap-ops.js`, `ap-research.js`, `ap-variety.js`, plus untracked `UI_*.md`, `screenshots/`, and `scripts/qa-autopilot-visual.js`. Critics treat these as today's UI reality and do not propose editing them.
7. **Advisory only.** This audit produces recommendations, not commits. No product file is edited by any critic. A recommendation that requires this audit to change product code is rejected.

Additional scope rule: the target is the Autopilot Control Room, Create Video title capture, the daily multi-channel run and YouTube upload, and directly connected flows. Whole-app suggestions are accepted only where they connect to that target.

## 3. Pre-emptively rejected suggestions

These were raised during scouting or are predictable from the two external trees. They are rejected before critic cycles begin so no later row re-litigates them.

| Suggestion | Why rejected | Source of suggestion | Status |
|---|---|---|---|
| Vendor all 1,348 videosprint template variants into the app | Pure clutter; it doubles the 14-tab problem documented at `autopilot-v2.js:11-15`. Users cannot choose among 1,348 styles. Port 30-60 curated bases instead, using `templates.ts:6-99,352-503` as the extraction target. | videosprint scout (`roadmap.md:174`) | Rejected |
| Port a-b-v4 `server.py` monolith | It is 1.2 MB and the wrong stack: Python/Flask, while this app is plain Electron CommonJS. Extract named functions instead of copying the file. | a-b-v4 scout (`APP_UNDERSTANDING.md` section 6.1) | Rejected |
| Port cookie / reCAPTCHA / anti-bot helpers and `gcloud_auth.py` | Credential and evasion risk. The real files `a-b-v4/accounts/`, `a-b-v4/saved_settings/*cookies.json`, `a-b-v4/saved_settings/api_keys.json`, `a-b-v4/gcloud_auth.py` and `a-b-v4/how-to/01-06` exist to defeat sign-in and bot checks; they have no place in a local-only desktop app. | a-b-v4 scout (paths above) | Rejected |
| Revive the first-party VidPulse server | Violates the local-only contract: `config.apiBaseUrl = 'local://offline'` and the first-party host is blocked (`config.js:11-15`, `localOnly.js:14-28`, `apiClient.js:70-103`). | Derived from a-b-v4 / videosprint server architecture | Rejected |
| Port videosprint's dead cron scheduler | No route consumes `cron-auth.ts`; there is no working daily scheduler to copy. A port would import dead code, not behaviour. | videosprint scout (`APP_UNDERSTANDING.md` section 6.2) | Rejected |
| Keep first-party cloud AI endpoints | Violates the same local-only contract. First-party endpoints are blocked; third-party Google, Pexels, Pixabay and TTS are allowed today (`config.js:11-15`, `localOnly.js:14-28`). | Derived from external trees' server endpoints | Rejected |
| Bump autopilot `SCHEMA_VERSION` to migrate fields | Any version mismatch resets state to defaults and wipes channels, ideas and jobs (`autopilotStore.js:203-213`). A migration-by-bump is data loss, not a fix. | Derived from `autopilotStore.js:203-213` | Rejected |
| Show "Publishing is On" text before ADD-04 exists | The claim is false: the upload engine accepts only real `vp_*` jobs with `status === 'completed'` (`youtubePublishEngine.js:688-708`), so an Autopilot run can never be uploaded. The text appears at `ap-ops.js:399-413`. | Derived from `ap-ops.js:399-413` | Rejected |
| Treat the legacy OTA updater as active | `ota/updater.js:58-69` is a local-only no-op that always returns the bundled folder; `bootstrap.js:31-35` relies on that. It is not an update path. | Derived from `ota/updater.js:58-69` | Rejected |
| Copy competitor-derived template wording or logos | Licensing and provenance risk. The videosprint tree bundles third-party material under mixed licences (`AGENTS.md:18`), and the thumbnail template carries sourced text (`thumbnail-template.ts:33-40`). Extract behaviour, not wording or marks. | videosprint scout (`AGENTS.md:18`, `thumbnail-template.ts:33-40`) | Rejected |

A future critic may not reopen any of these rows unless it supplies new file-and-line evidence that the stated condition no longer holds. Reopening requires a new ID and an explicit `verdict` of `revisit`.

## 4. Known evidence corrections from scouts

Scouts disagreed on several line references. These corrections are authoritative for this audit. Where a function is named, use the function as the stable reference.

1. **a-b-v4 line numbers drift by roughly 3 to 150 lines.** The tree exists in two places, `E:/Muhammad Babar/DESKTOP-EGN72E6/Data/C/Users/Muhammad Babar/Documents/GitHub/a-b-v4` and a local checkout at `D:/Downloads/a-b-v4`, and versions differ. Cite the function name alongside any approximate line from that tree.
2. **`autopilotScheduler` fired Set is line 12, not line 61.** The in-memory `fired` Set at `autopilotScheduler.js:12` is why a restart can repeat a schedule slot; line 61 is the tick body, not the declaration.
3. **`/api/run/start-multi` is around `autopilot.py:9806`, not 9957.** The scout's 9957 reference was from a different checkout. The sequential multi-channel worker is the block near 9806-9850.
4. **The visual harness logged `STALE FRAME` and five zero-byte PNGs.** `scripts/qa-autopilot-visual.js` produced 42 shots but some frames were stale. The key screens (Autopilot Add Variety, Jobs, Research, Settings, Create Video script and JSON modes) were recaptured with an isolated Electron harness under `screenshots/audit-tmp/`. The recaptured shots are the UI evidence; the stale-frame output is a defect in the harness, not in the app UI.

These corrections do not change any finding in `APP_UNDERSTANDING.md`; they only fix where the evidence is pointed.

## 5. Critic findings and cycle 1 corrections

Three critics ran in cycle 1: evidence/consistency, engineering judgment, and target alignment/safety. All three returned FAIL. Their MUST FIX findings were accepted; OPTIONAL findings were recorded and only applied where they removed contradiction or overengineering. The corrections below are **authoritative** and override any conflicting sentence elsewhere in the seven documents.

| cycle | critic | ID / area | Finding | Verdict | Action taken | Status |
|---|---|---|---|---|---|---|
| 1 | evidence | REVIEW-RULE | The ledger defined seven review columns as if they were the recommendation fields, rejecting every recommendation it governs. | MUST FIX | Rule 1 in section 2 now names the correct seven fields. | fixed |
| 1 | evidence | ADD-01 / REM-02 | "Supersedes" conflicted with the roadmap keeping REM-02 as a dependent P0 item. | MUST FIX | They are complementary: ADD-01 supplies the real producer, REM-02 removes the fake branch in the same change. | fixed |
| 1 | evidence | MISS-01 | An "offline demo" toggle would keep synthetic rows that REM-02 deletes. | MUST FIX | Toggle removed from MISS-01; synthetic rows are deleted when ADD-01 lands. | fixed |
| 1 | evidence + target | MISS-04 | "Without extra clicks" contradicted ADD-04's approval gate. | MUST FIX | MISS-04 now requires the ADD-04 approval; no queue row before approval; public never default. | fixed |
| 1 | evidence + engineering | upload idempotency | Three keys were proposed: `autopilotJobId`, `videoPath + destinationId`, `publishing_id`. | MUST FIX | One canonical key: `autopilotJobId` + `destinationId`, checked inside `publish()`. | fixed |
| 1 | evidence | MISS-05 | Referenced in Wave 1 but absent from the P0 table. | MUST FIX | Added to roadmap P0 table as the user-visible title alias. | fixed |
| 1 | evidence + engineering | REM-06 | False premise: two adapter tags. `index.html:15` has one; `src/app/js/desktop-adapter.js` is unreferenced. Legacy `autopilot.js` at `:2504` defines `AutopilotUI`, not `AutopilotUI2`, and binds at `:166-168`; it is not inert. | MUST FIX | REM-06 rewritten to remove only the legacy tag after a build with it disabled proves nothing depends on it. No adapter-duplication claim remains. | fixed |
| 1 | evidence | copy no-op | `ap-research.js:227` is input validation; copy works at `:501-503` and `:739-740`. | MUST FIX | Corrected in APP_UNDERSTANDING and REM-04; copy controls are kept. | fixed |
| 1 | evidence | SEC F-xx citations | "analyst SEC F-03/F-08" referred to a report not in the doc set. | MUST FIX | Replaced with real file paths: `videosprint AGENTS.md:18`, `a-b-v4 saved_settings/*cookies.json`, `gcloud_auth.py`, `how-to/01-06`. | fixed |
| 1 | evidence | REM-05 | P0 honesty fix was deferred to Wave 3 on a false dependency. | MUST FIX | Moved to Wave 0; the text is false today and touches no queue logic. | fixed |
| 1 | evidence | REM-03 | Broken setting left broken until Wave 4; a third path exists at `ap-ops.js:537` -> `state.settings.schedule`. | MUST FIX | Moved to Wave 1 before ADD-02; all three paths merged; no `SCHEMA_VERSION` bump. | fixed |
| 1 | evidence | duplicate clusters | ADD/PIPE/MISS clusters described one change with different waves and dependencies. | MUST FIX | Roadmap now has one canonical work-item row per cluster with explicit aliases. | fixed |
| 1 | evidence | stock cache | "Keep the cache" vs "the cache is keyed by videoId" gave opposite orders. | MUST FIX | One policy: keep sha256 hashing, remove `videoId` from `assetCacheKey`. | fixed |
| 1 | engineering | PIPE-01 seam | `main.js:868-869` is renderer->main IPC, not the engine->queue link. Missing: `setSubmitJob(fn)` on the engine and a `jobQueue.onChange -> setJobStatus(fn)` mirror, wired in `initRound9()` by `ap.setEmitter`. | MUST FIX | Added as the authoritative seam in section 6. | fixed |
| 1 | engineering | PIPE-01 payload | An idea has no voice/style/ratio; "enqueue one job per idea" was not executable. | MUST FIX | Payload specified: topic from idea title + summary, `title: idea.title`, voice/style/ratio from channel defaults. | fixed |
| 1 | engineering | ADD-04 gate | No IPC seam for main to await renderer approval. | MUST FIX | One `requestPublishApproval` invoke/event pair in `main.js` + `preload.js`; one boolean per run + destination. | fixed |
| 1 | engineering | publish() | `publish()` always pushes a row; a completed-event listener would re-publish. | MUST FIX | Guard added inside `publish()` against any queued/uploading/done row with the same canonical key. | fixed |
| 1 | engineering + target | quota | No document mentioned ~1600 units per `videos.insert` against a 10,000/day default (~6 uploads/day). | MUST FIX | Quota ledger added to PIPE-06; run stops with a visible "quota exhausted" state. | fixed |
| 1 | engineering | crash resume | Interrupted prepares are `failed` with "Press Retry"; checkpoints do not auto-resume. | MUST FIX | Startup recovery added: call `jobQueue.retry(vpJobId)` for mapped interrupted jobs; ideas stay `new` until terminal success. | fixed |
| 1 | engineering | ADD-01 effort | Python/Flask + yt-dlp + API keys are not a Med-effort port into Electron. | MUST FIX | Re-rated High; split into (a) metadata via existing OAuth, (b) separately justified transcript fetcher. MISS-01/REM-02 depend on (a) only. | fixed |
| 1 | engineering | ADD-07 / MISS-08 | Minimal status was P2 but the roadmap exit required visible status in Wave 3. | MUST FIX | Minimal counters (completed/failed/uploaded per channel, uploadsToday) promoted to Wave 2 in ADD-04/MISS-04; charts stay P2. | fixed |
| 1 | engineering | videosprint extraction | `queue-runner.ts`, `autopilot.server.ts`, `autopilot.tsx` are Supabase-backed. | MUST FIX | Extraction limited to pure functions/data; `runAllChannels` reimplemented against main-process `jobQueue`. | fixed |
| 1 | engineering | REM-01 | Three steps omitted the idea/template approval gate and publish approval. | MUST FIX | Steps are now Add channel -> Review/approve ideas + templates -> Daily Start with inline final-title/publish approval. | fixed |
| 1 | target | daily goal | No ID defined a daily target or "goal reached" state. | MUST FIX | MISS-07 extended with a per-channel daily target and persisted goal state. | fixed |
| 1 | target | multi-video per day | Docs capped at 1 video/channel/day, contradicting the user's explicit ask. | MUST FIX | Caps removed; runner uses `channel.schedule.videosPerDay` (3 channels x 2 videos in the DoD). | fixed |
| 1 | target | unlimited channels | No DONE WHEN tested 10+ channels. | MUST FIX | ADD-02 and roadmap DoD now test 10+ channels with no added cap. | fixed |
| 1 | target | DONE WHEN observability | "No new network call", "remaining quota budget", "kill the upload process" are not human-observable. | MUST FIX | Reworded to visible "cached" labels, retry counts in per-job logs, per-day upload counts; fault-injection checks marked as harness-only. | fixed |
| 1 | evidence | PIPE-06 scope | Eight cache schemes and global 3-try caps were overengineering for one worker. | OPTIONAL (accepted) | PIPE-06 limited to stock cache key, voice retry cap, quota ledger. | fixed |
| 1 | evidence | ADD-10 | P2 title scoring does not unblock the goal. | OPTIONAL (accepted) | Marked deferred, not in the Wave 2-3 critical path. | fixed |
| 1 | evidence | ADD-07 metric | `stockCacheHitRate` invented without a counter. | OPTIONAL (accepted) | Metric dropped. | fixed |

### 6. Authoritative cycle 1 corrections (override conflicting text below)

1. **Main-process seams for PIPE-01:** add `autopilotEngine.setSubmitJob(fn)` and `autopilotEngine.setJobStatus(fn)`; wire them in `initRound9()` beside `ap.setEmitter(...)` (`main.js:361-363`). The renderer IPC `autopilot-action` at `main.js:868-869` is only the entry point, not the bridge. The scheduler requires the same module singleton (`autopilotScheduler.js:7`) and inherits the callback. No renderer polling.
2. **submitJob payload:** `{ topic: idea.title + '. ' + idea.summary, title: idea.title, voice_id/style/aspect_ratio: channel defaults or videoSettings defaults }`; `jobQueue.js:190` must honour `payload.title` before deriving from `topic`.
3. **Approval gate:** one `requestPublishApproval` invoke + event pair in `main.js`/`preload.js`; main awaits one boolean per run+destination; persist approval in `publishing.approvedRuns` before enqueueing; `publish()` must reject a duplicate `autopilotJobId + destinationId` in `queued/uploading/done`. Public visibility is never the default and needs a second explicit confirmation.
4. **Quota:** each successful `videos.insert` costs about 1600 units against a 10,000/day default; the run stops at the remaining budget and shows "quota exhausted" in the status area.
5. **Restart recovery:** on launch, call `jobQueue.retry(vpJobId)` for mapped interrupted/failed jobs, then continue the serial runner; mark an idea `used` only on terminal success.
6. **Per-channel volume:** use `channel.schedule.videosPerDay`; merge the top-level `videosPerDay` and `settings.schedule.videosPerDay` (`ap-ops.js:537`) into it on load without bumping `SCHEMA_VERSION`.
7. **Daily goal:** MISS-07 stores a per-channel daily target and shows "daily goal reached" when completed+uploaded equals the target.
8. **External extraction:** from videosprint use only pure functions and data (`parseTemplate`, `fillThumbnailTemplate`, curated presets, `fill()` pattern); reimplement `runAllChannels` against `jobQueue`. From a-b-v4 use named algorithms; never copy `server.py`, cookies, API keys, anti-bot helpers or competitor wording.
9. **Fact corrections:** only one desktop-adapter tag exists (`index.html:15`); copy buttons work (`ap-research.js:501-503,739-740`); legacy `autopilot.js` defines `AutopilotUI` at `index.html:2504` and binds its own listeners at `:166-168`, so REM-06 needs a verification build before deletion.
10. **Alias clusters:** ADD-01 = MISS-01 (research), ADD-02 = MISS-03 = PIPE-03 (runner), ADD-03 = MISS-05 = PIPE-04 (title/template propagation), ADD-05 = MISS-06 (templates). They remain separate IDs because the requested file format asks for them in different documents, but they are ONE build item each with one dependency and one DONE WHEN.

### 7. Cycle 2 re-review and corrections

Two critics re-read all documents. Both returned FAIL. All 12 MUST FIX items were applied:

| cycle | critic | ID / area | Finding | Verdict | Action taken | Status |
|---|---|---|---|---|---|---|
| 2 | evidence | FEATURES_ADD dependency table | "Supersedes REM-02/REM-05" survived in the summary table. | MUST FIX | Replaced with "Complementary" wording; waves stated. | fixed |
| 2 | evidence | REM-06 summary | "Remove duplicate/inert script tags" survived after the section was corrected. | MUST FIX | Summary now says remove only the legacy `autopilot.js` tag; single adapter tag stays. | fixed |
| 2 | evidence | ROADMAP REM-06 row | Stale "duplicate adapters/tag" premise and unsupported dependency. | MUST FIX | Retitled, dependency set to —, added verification-build requirement. | fixed |
| 2 | evidence | ROADMAP removal safety | "False publishing text after ADD-04" and "duplicate videosPerDay merges after PIPE-05" contradicted Waves 0/1. | MUST FIX | Rewritten: REM-05 in Wave 0, REM-03 in Wave 1. | fixed |
| 2 | evidence + engineering | alias clusters | ADD-02/MISS-03/PIPE-03, ADD-03/MISS-05/PIPE-04 and ADD-05/MISS-06 were still in different waves with different dependencies. | MUST FIX | Each cluster now has one dependency and one wave (runner Wave 2, title Wave 1, templates Wave 0). | fixed |
| 2 | engineering | PIPE-01 Stop | One doc forwarded Stop to real jobs, another cancelled only unmapped rows. | MUST FIX | One rule everywhere: Stop halts the runner, cancels unmapped rows, lets an in-flight mapped render finish; pause/resume may forward. | fixed |
| 2 | engineering | ADD-04 publish key | `publish()` was called with only `vpJobId`, so it could not key on `autopilotJobId + destinationId`. | MUST FIX | Completed listener resolves the PIPE-01 mapping and passes `autopilotJobId`; guard is at the top of `publish()` before any row push. | fixed |
| 2 | engineering | transcript deferral | One-click DONE WHEN still demanded transcripts while ADD-01 deferred them to stage (b). | MUST FIX | Stage (a) is research-only with "transcripts pending" and a partial label; transcript requirements apply only when stage (b) is shipped, in ADD-01, MISS-01, MISS-02, PIPE-02 and FEATURES_ADD. | fixed |
| 2 | engineering | PIPE-02 hand-wave | "Using the analyser already written in a-b-v4" ignored the High-effort split. | MUST FIX | Replaced with a new `channelResearch.js` adapter and named algorithms only, not the Python runtime. | fixed |
| 2 | engineering | PIPE-06 cache list | Eight cache schemes were still enumerated after being declared out of scope. | MUST FIX | List limited to four in-scope caches; others marked out of scope. | fixed |
| 2 | engineering | voice citation | `voiceEngine.js:32-34` used after the correction named `:35`. | MUST FIX | Changed to `:35` (`SESSION_RETRY_DEFAULT`). | fixed |
| 2 | engineering | stale DoD | Roadmap still said "3 completed MP4s" after the multi-video correction to six. | MUST FIX | Corrected to six. | fixed |

OPTIONAL cycle 2 items also applied: REM-01 moved into Wave 3 so the cleaned room ships with the goal; YouTube's ~6 uploads/day quota disclosed in the goal; ADD-07 relabelled "P2 charts, P0 minimum via ADD-04"; MISS-02 fault injection marked harness-only.

### 8. Cycle 3 re-review and corrections

Two critics re-read all documents. Both returned FAIL. Four MUST FIX items were applied:

| cycle | critic | ID / area | Finding | Verdict | Action taken | Status |
|---|---|---|---|---|---|---|
| 3 | evidence | ROADMAP dependency text | "3 completed MP4s" still active in dependency resolution, contradicting six in the DoD. | MUST FIX | Changed to six and restated the dependency chain per alias cluster. | fixed |
| 3 | evidence | ROADMAP self-dependencies | PIPE-04 depended on its own alias ADD-03; ADD-02 depended on its own alias PIPE-03; REM-03 omitted. | MUST FIX | Rewrote as cluster chains; aliases never depend on each other. | fixed |
| 3 | engineering | approval model | Three models existed: one per run/destination (ADD-04/MISS-04), per-video GATE 2 with reject-to-script (PIPE), inline at Daily Start (REM-01). | MUST FIX | One model everywhere: one `requestPublishApproval` boolean per run+destination on run completion; GATE 2 rewritten; REM-01 step 3 now shows only a final-title preview at Start. | fixed |
| 3 | engineering | auto-render trigger | Docs required completed MP4s but never said how `ready` becomes `completed` without a human Render click. | MUST FIX | Explicit step added: for mapped jobs, `runPrepare -> ready` triggers `jobQueue.kick() -> runRender` automatically; DONE WHEN demands zero manual Render clicks. | fixed |

OPTIONAL cycle 3 items applied: quota wording (1600 per upload vs 10,000/day budget), idea status "keeps prior approved/new until terminal success", PIPE-02 notes the eight fields remain optional Advanced overrides (REM-01), and PIPE-04's title is checked on the upload queue row rather than a manual form.

### 9. Cycle 4 final re-review and safety-limit stop

Two critics ran the final allowed pass. Both returned FAIL on three residual MUST FIX items. The safety limit (4 cycles) was reached, so no fifth critic cycle was run. The three items were mechanical stale text and were corrected directly; they are recorded here for transparency.

| cycle | critic | ID / area | Finding | Verdict | Action taken | Status |
|---|---|---|---|---|---|---|
| 4 | consistency | ROADMAP Wave 3 | "inline publish approval" at Daily Start survived. | MUST FIX | Replaced with "inline final-title preview"; the one requestPublishApproval boolean is explicitly at run completion. | corrected after safety limit |
| 4 | consistency + delivery | PIPELINE mermaid | `G2 -->|rejected| SC` kept the reject-to-script loop. | MUST FIX | Edge now goes to a terminal "declined — no upload row, MP4s kept, no re-render" state. | corrected after safety limit |
| 4 | consistency | ROADMAP MISS-01 | MISS-01 depended on its own alias ADD-01. | MUST FIX | MISS-01 now depends on ADD-08, same as ADD-01; dependency chain reads `ADD-08 → ADD-01/MISS-01`. | corrected after safety limit |

**Unresolved after safety limit: none known.** A clean critic pass was not run after these three mechanical corrections; the documents are delivered with that limitation stated.
