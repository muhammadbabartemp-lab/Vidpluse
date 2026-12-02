# Features to Remove, Merge, or Hide — VidPulse AI Studio (Advise Only)

## Executive summary
- This is advice only. No product code was changed and no feature was deleted.
- The app shows 14 tabs, eight forced fields, fake research, duplicate settings, and false status text.
- Eight items cut or hide that surface area without taking away any working action.
- Two items are P0 because they mislead the operator today; the rest are P1-P2 cleanup.
- Checkpoint/resume (localPipelineWorker.js:1548-1562) and the 30s YouTube upload queue stay untouched.

## Table of contents
1. [REM-01 — Collapse 14 tabs into a 3-step flow plus Advanced drawer — P1](#rem-01--collapse-14-tabs-into-a-3-step-flow-plus-advanced-drawer--p1)
2. [REM-02 — Delete synthetic research data after ADD-01 — P0, dependent on ADD-01](#rem-02--delete-synthetic-research-data-after-add-01--p0-dependent-on-add-01)
3. [REM-03 — Merge duplicate videosPerDay fields — P1](#rem-03--merge-duplicate-videosperday-fields--p1)
4. [REM-04 — Remove dead controls that only toast "not available in this build" — P1](#rem-04--remove-dead-controls-that-only-toast-not-available-in-this-build--p1)
5. [REM-05 — Remove false "Publishing is On: completed runs are queued" text — P0 until ADD-04 lands](#rem-05--remove-false-publishing-is-on-completed-runs-are-queued-text--p0-until-add-04-lands)
6. [REM-06 — Remove legacy autopilot.js after a verification build — P2](#rem-06--remove-legacy-autopilotjs-after-a-verification-build--p2)
7. [REM-07 — Do not import 1,348 template variants, rea/ tree, or cookie/anti-bot machinery — P1](#rem-07--do-not-import-1348-template-variants-rea-tree-or-cookieanti-bot-machinery--p1)
8. [REM-08 — Hide display-only parallelism setting until it is real — P2](#rem-08--hide-display-only-parallelism-setting-until-it-is-real--p2)
9. [What depends on it / safe removal path](#what-depends-on-it--safe-removal-path)
10. [Removed vs kept](#removed-vs-kept)
11. [Do not remove](#do-not-remove)

---

## REM-01 — Collapse 14 tabs into a 3-step flow plus Advanced drawer — P1

**EVIDENCE**: `autopilot-v2.js:11-15` defines the 14-tab list; `ap-variety.js:163-232` asks for eight fields before a channel can be added; the 14 tab labels sit at `index.html:2072-2085`.

**USER PROBLEM**: A channel operator must click through fourteen tabs and fill eight fields just to add one channel, and still never reaches a working daily run.

**THE FIX**: In `autopilot-v2.js` and `index.html:2072-2085`, show three steps: (1) Add Channels, (2) Review/approve ideas + templates, (3) Daily Start with an inline final-title preview. The ONE publish approval for the run+destination appears when the run completes, through the ADD-04 `requestPublishApproval` pair — never one prompt per video and never at Start. Move history, settings, adapters, exports and the other eleven tabs into an "Advanced" drawer that is closed by default but one click away. Keep every existing action — variety-add, channels-research, angles-suggest, niche-pick, template-save, ideas-generate, metadata-save, thumbnails-save, brand-*, run-start, run-history, daily-history, settings, test-all, export-channel — on the same handlers. Keep all eight fields but collapse the optional ones behind a "More options" row in step 1; only the channel URL stays required.

**WHY THIS WAY**: Alternative: delete the eleven extra tabs outright. Rejected — channel creation, templates and daily history hold working state and handlers; hiding keeps the data and the actions reachable with no engine rewrite.

**IMPACT / EFFORT / PRIORITY**: Impact High, Effort Med, Priority P1.

**CONNECTIONS**: The per-tab loaders in `index.html:2517-2587` and the CSS in `autopilot-v2.css` bind to tab IDs. Safe path: change only the markup/CSS/JS that shows tabs; leave all `*-action` handlers and the `autopilot-state.json` shape alone so saved channels and ideas survive.

**DONE WHEN**: The Control Room opens with exactly three numbered steps, every one of the 14 old tabs' actions is reachable within two clicks, and adding a channel still writes the same row to `autopilot-state.json`.

---

## REM-02 — Delete synthetic research data after ADD-01 — P0, dependent on ADD-01

**EVIDENCE**: `autopilotEngine.js:175-243` builds research with `hashInt` fake view counts and canned transcripts; `:692-695` caches it into `channel.research`.

**USER PROBLEM**: The Research tab presents hashed numbers and made-up transcripts as real competitor data, so the operator makes decisions on fiction.

**THE FIX**: Once ADD-01 (real channel research) is available, remove the `buildResearch()` synthesis path at `autopilotEngine.js:175-243` and the fake cache write at `:692-695`, and point `channels-research` at the real analyzer. Keep the research cache file format and the `channel.research` key so real results land in the same place. Gate the change on ADD-01 availability, not on a date; until then, leave the synthesizer in place.

**WHY THIS WAY**: Alternative: keep the fake data and label it "demo". Rejected — a label does not stop fake numbers flowing into ideas and titles; this item is P0 precisely because the data is wrong, so it must be removed, not annotated.

**IMPACT / EFFORT / PRIORITY**: Impact High, Effort Med, Priority P0 (blocked by ADD-01).

**CONNECTIONS**: `transcripts-select`, `angles-suggest` and ideas generation read `channel.research`. Safe path: keep the cache format and field names, swap only the producer, so downstream readers see real data with no change. Do not delete the cache file.

**DONE WHEN**: With ADD-01 present, a fresh `channels-research` call yields no `hashInt`-generated view counts and no canned transcript strings, and `channel.research` still parses with the existing format.

---

## REM-03 — Merge duplicate videosPerDay fields — P1

**EVIDENCE**: `autopilotStore.js:120` has a top-level `videosPerDay` and `:164` has another inside `schedule`; `autopilotEngine.js:932` and `autopilotScheduler.js:80` read the schedule copy, while the variety update at `autopilotEngine.js:1110` writes the top-level one.

**USER PROBLEM**: The operator edits videos-per-day in one place and the run reads a different copy, so the setting appears to do nothing.

**THE FIX**: Keep ONE field, `channel.schedule.videosPerDay`, because that is what both readers use. Remove the top-level field at `autopilotStore.js:120` and change `autopilotEngine.js:1110` to write the schedule copy. On load, migrate any saved top-level value into `channel.schedule.videosPerDay` when the schedule value is unset, then drop the top-level key. Do NOT bump `SCHEMA_VERSION`: `autopilotStore.js:203-213` wipes all state on a mismatch.

**WHY THIS WAY**: Alternative: keep both fields and sync them on every write. Rejected — two sources of truth will drift again; one field plus a one-time migration removes the bug class. Not bumping the version is deliberate, because a bump would erase every saved channel and idea.

**IMPACT / EFFORT / PRIORITY**: Impact High, Effort Med, Priority P1.

**CONNECTIONS**: `autopilotEngine.js:932` (Start run), `autopilotScheduler.js:80` (60s tick) and the variety update at `:1110` depend on this value. Safe path: run the migration in the store loader before any engine reads, keep the `schedule` object shape, leave `SCHEMA_VERSION` at 1.

**DONE WHEN**: Editing videos-per-day in the UI changes how many ideas `run-start` queues and what the scheduler fires, and an old `autopilot-state.json` with only the top-level value still runs with the migrated number.

---

## REM-04 — Remove dead controls that only toast "not available in this build" — P1

**EVIDENCE**: `ap-research.js:505-507` (Wipe data, Test source, Export CSV) and `ap-content.js:867-869` (Generate metadata) reply "not available in this build". Copy URL and Copy transcript are NOT dead: they work at `ap-research.js:501-503` and `:739-740` and are explicitly kept.

**USER PROBLEM**: Buttons that look active do nothing but show a toast, so the operator cannot tell what the app actually supports.

**THE FIX**: In `ap-research.js` and `ap-content.js`, hide only the four controls that actually toast "not available in this build": Wipe data, Test source, Export CSV, Generate metadata. Keep Copy URL and Copy transcript exactly as they are (`ap-research.js:501-503,739-740`). Keep the engine-side actions (`channels-research`, `metadata-save`, export handlers) so ADD-05 can re-expose them later.

**WHY THIS WAY**: Alternative: wire all four to real behaviour now. Rejected — export/metadata need the ADD-05 chain and real research data (REM-02); wiring them early just moves the failure. Hiding is reversible. Deleting working copy buttons was considered and rejected because they already work.

**IMPACT / EFFORT / PRIORITY**: Impact Med, Effort Low, Priority P1.

**CONNECTIONS**: Engine actions stay; the UI simply stops calling them for these controls. Safe path: remove DOM/CSS only, never engine code, so ADD-05 can re-expose the buttons by adding markup back.

**DONE WHEN**: No visible control produces the "not available in this build" toast, and the underlying engine actions still exist and can be invoked from the harness.

---

## REM-05 — Remove false "Publishing is On: completed runs are queued" text — P0 until ADD-04 lands

**EVIDENCE**: `ap-ops.js:399-413` shows the claim; `youtubePublishEngine.js:688-708` requires a real `jobQueue` job with `status === 'completed'`, which an Autopilot `job-*` row never is.

**USER PROBLEM**: The Jobs tab tells the operator finished runs are queued for upload when nothing is queued at all.

**THE FIX**: In `ap-ops.js:399-413`, replace the sentence with honest manual-handoff copy, for example "Publishing is manual: open YouTube Publishing and add a completed video to the queue." No feature deletion — only the string changes. Keep `publishing.enabled` stored as-is. When ADD-04 (the run-to-upload bridge) lands, replace the copy with the real status.

**WHY THIS WAY**: Alternative: make the text conditional on `publishing.enabled`. Rejected — that flag is stored but never read by any engine (`autopilotEngine.js:460-464`), so a conditional would still lie; plain manual copy is accurate today.

**IMPACT / EFFORT / PRIORITY**: Impact High, Effort Low, Priority P0 (until ADD-04 lands).

**CONNECTIONS**: The YouTube Publishing view and its 30s queue are unaffected; this is text only. Safe path: change one string, touch no queue logic.

**DONE WHEN**: The phrase "completed runs are queued" no longer appears in the app, and the Jobs tab names the manual step the operator must take.

---

## REM-06 — Remove legacy autopilot.js after a verification build — P2

**EVIDENCE**: `index.html:15` has exactly ONE desktop-adapter tag (`assets/js/desktop-adapter.js`); the other file `src/app/js/desktop-adapter.js` is unreferenced, so there is no duplicate-adapter bug. `index.html:2504` loads `assets/js/autopilot.js`, which defines a different global (`AutopilotUI`, not the `AutopilotUI2` used by `showView`) and binds its own root listeners at `autopilot.js:166-168` and self-initialises at `:970`. It is not inert; it is a second, older UI layer.

**USER PROBLEM**: A second Autopilot UI layer ships on every start and can bind duplicate listeners, which confuses debugging when the Control Room misbehaves.

**THE FIX**: Ship one build with the `autopilot.js` tag at `index.html:2504` disabled and run the Autopilot tab-open and action smoke tests. If nothing breaks, remove that single tag; delete the file only after a second build confirms no references. Do NOT touch `index.html:15` or either adapter file.

**WHY THIS WAY**: Alternative: delete both adapter files and the legacy script in one pass. Rejected — the adapter is live and the legacy script has real bindings; a verified tag removal is reversible and keeps Create Video working.

**IMPACT / EFFORT / PRIORITY**: Impact Low, Effort Low, Priority P2.

**CONNECTIONS**: `dashboard.js` submission calls `enqueueJob` through the adapter at `index.html:15` and `main.js:724` handles it. Safe path: disable one tag, build, smoke-test, then delete the orphan file.

**DONE WHEN**: `index.html` keeps its single desktop-adapter tag at line 15 and has no autopilot.js tag; all 14 Autopilot tabs still render and Create Video still enqueues a real `vp_*` job that renders.

---

## REM-07 — Do not import 1,348 template variants, rea/ tree, or cookie/anti-bot machinery — P1

**EVIDENCE**: videosprint `roadmap.md:174` claims 1,348 styles and `AGENTS.md:18` flags mixed licences in the verbatim `rea/` tree; a-b-v4 contains `accounts/`, `saved_settings/*cookies.json`, `saved_settings/api_keys.json`, `how-to/01-06` (reCAPTCHA/cookie guides) and `gcloud_auth.py`. These are real files; none are copied.

**USER PROBLEM**: Bulk-importing those trees would bring third-party code, licence debt and cookie/anti-bot tooling into a local-only app the operator never asked for.

**THE FIX**: When porting templates, cap curated bases at 30-60 and port only the data structures: the `TEMPLATES` record, `pickForScene`, the `ThumbTemplate` schema, `fillThumbnailTemplate` and `parseTemplate`. Not the 1,348 variants, not `rea/`, and not any accounts/cookies/anti-bot files. Re-type the small set of `motionStyle`/`lookFilter` strings into our own store; do not copy competitor wording or logos.

**WHY THIS WAY**: Alternative: vendor the whole trees and filter later. Rejected — the licence and security surface (videosprint `AGENTS.md:18`; a-b-v4 `saved_settings/*cookies.json`, `api_keys.json`, `gcloud_auth.py`, `how-to/01-06`) lands in the repo immediately and is hard to unwind; a small curated set gives the same pipeline behaviour at far less risk.

**IMPACT / EFFORT / PRIORITY**: Impact Med, Effort Low, Priority P1.

**CONNECTIONS**: The template tabs (`template-save`, `thumbnails-save`) already store patches in `autopilot-state.json`; this item only limits what gets imported. Safe path: write our own schema file, leave the two external trees read-only.

**DONE WHEN**: The repo holds 30-60 curated template bases, no `rea/`, no `cookies.json`, no `accounts/` and no `gcloud_auth.py`, and template save/load still works.

---

## REM-08 — Hide display-only parallelism setting until it is real — P2

**EVIDENCE**: `autopilotStore.js:175` stores a `parallelism` default of 3; `ap-ops.js:531` shows it in Settings; `jobQueue.js:577-617` runs one job; `autopilotEngine.js:1009` uses the value only in a test diagnostic.

**USER PROBLEM**: Setting parallelism to 3 implies three videos run at once when the queue runs exactly one.

**THE FIX**: In `ap-ops.js:531`, hide the parallelism control, or grey it out and label it "coming with the sequential runner". Leave `autopilotStore.js:175` and the default of 3 untouched. No execution change. Re-show the control when the runner really supports concurrency.

**WHY THIS WAY**: Alternative: make the queue honour parallelism now. Rejected — that is an execution change to `jobQueue.js` and belongs with the sequential runner work (ADD-04), not a UI cleanup; hiding is honest and reversible.

**IMPACT / EFFORT / PRIORITY**: Impact Low, Effort Low, Priority P2.

**CONNECTIONS**: Only the Settings UI depends on display; the stored value is unused elsewhere. Safe path: change markup/CSS only and leave the store default at 3.

**DONE WHEN**: The parallelism control is not shown as active (or is labelled "coming with the sequential runner"), and job execution remains one at a time.

---

## What depends on it / safe removal path

| ID | What depends on it | Safe removal path |
|---|---|---|
| REM-01 | Tab loaders `index.html:2517-2587`, `autopilot-v2.css`, all `*-action` handlers | Change only show/hide markup and CSS; keep handlers and `autopilot-state.json` shape |
| REM-02 | `transcripts-select`, `angles-suggest`, ideas generation, research cache file | Keep cache format and `channel.research`; swap only the producer after ADD-01 |
| REM-03 | Start run `autopilotEngine.js:932`, scheduler `autopilotScheduler.js:80`, variety update `:1110` | Migrate on load into `schedule.videosPerDay`; leave `SCHEMA_VERSION` at 1 |
| REM-04 | Engine actions for research, metadata, export/copy | Remove DOM/CSS only; keep engine actions for ADD-05 |
| REM-05 | YouTube Publishing view and 30s queue | Change one string in `ap-ops.js`; no queue logic |
| REM-06 | `dashboard.js` submit path via `enqueueJob`, `main.js:724` | Confirm the live binding, drop only unused `<script>` tags, verify a build, then delete orphan file |
| REM-07 | Template tabs writing patches to `autopilot-state.json` | Write our own schema; leave external trees read-only |
| REM-08 | Settings UI only; stored value unused | Change markup/CSS only; keep default 3 and `jobQueue.js` unchanged |

## Removed vs kept

| ID | Remove / merge / hide / keep | What stays |
|---|---|---|
| REM-01 | Hide 11 tabs | All 14 actions reachable under Advanced; 8 fields kept, 7 optional |
| REM-02 | Remove fake data producer (after ADD-01) | Research cache format and `channel.research` |
| REM-03 | Merge two fields into one | `channel.schedule.videosPerDay`, migrated old values |
| REM-04 | Hide 4 dead controls | Engine-side actions intact |
| REM-05 | Replace false text | Manual-handoff copy; `publishing.enabled` still stored |
| REM-06 | Remove only the legacy `autopilot.js` tag after a verification build | Single adapter tag at `index.html:15` stays; Create Video intact |
| REM-07 | Cap imports at 30-60 bases | Template data structures only |
| REM-08 | Hide parallelism control | Stored default 3; unchanged one-at-a-time queue |

## Do not remove

- The checkpoint/resume system in `localPipelineWorker.js:1548-1562` is working: it saves stage flags and lets a crashed render resume. None of the items above touch it.
- The 30-second YouTube resumable upload queue in `youtubePublishEngine.js` is working for real completed `vp_*` jobs. REM-05 only changes words next to it; no upload code is removed.
