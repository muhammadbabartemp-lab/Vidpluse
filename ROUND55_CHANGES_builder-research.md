# ROUND 55 changes - builder-research
> FINAL A–Z PASS: this early builder ledger is historical. Any stale risk/status here is superseded by `BUGS.md` BUG-806..824 and the final ROUND 55 closure in `CHANGES.md`.

Scope: `src/app/assets/js/ap-research.js` only. Reference tree untouched and
read-only. No other source file, shared ledger, IPC channel, CSS file or build
artifact was edited by this builder.

## Research tab rebuild

- Replaced the loose page head with a short plain-language explanation
  (`.ar-hint` + `.ux-lede`) and one compact action row. Why: UI-345 and
  UI_PLAN ROUND 55 call for a short explanation then one primary action; the
  old panel led with oversized status copy and four competing controls.
- Added a compact evidence metric rail using `ar-metrics` / `ar-metric`
  (the classes supplied by `control-room.css`) with `<small>` label and
  `<strong>` value. Metrics are Videos studied, Transcripts ready, Avg views,
  Confidence, Best upload slot and Snapshot time. Why: reference parity and
  UI-345; every value is derived from the saved research snapshot, with
  `not supplied` / `not enough data` instead of invented numbers.
- Added `Evidence: most-viewed uploads`, a real table rendered from
  `research.videos` (rank, title, views, published, source link) inside
  `.ar-table-scroll`. Why: UI_PLAN requires real research rows, not placeholder
  cards. Shows at most 12 rows with an honest `Showing N of M` note. Views are
  `not supplied` when the YouTube API did not return engagement metrics.
- Kept and re-scoped the real 7x24 heatmap, audience insights and cadence
  cards. Why: they are derived from saved `publishedAt` / `insights` data and
  were already working; dropping them would lose real evidence.
- Added explicit empty, researching, research-error and no-research states with
  actionable notes. Why: UI-345 requires honest first-run states.
- Kept channel selector, source link, `Copy URL`, `data-ap2-heat-body`,
  `data-ap2-channel-select`, `data-ap2-ui="heat-mode"` and all `ap2-*`/`ux-*`
  hooks used by existing harnesses. Why: no saved state, ID, selector or
  harness contract is broken.

## Transcripts tab rebuild

- Added the same short explanation, compact metric rail (Ready, Derived, Rate
  limited, Coverage of videos, Avg words, Selected) and a single primary
  action `Select top 3 ready`. Why: UI-345/UI_PLAN parity and UI-340-style
  compact tooling.
- Transcript rows now carry `data-state` of `ready`, `derived`, `rate-limited`
  or `unavailable`, with a matching human-readable chip. Why: the ROUND 55
  task requires ready/derived/rate-limited states; `derived` rows are labelled
  `derived from metadata` so they are never mistaken for real captions.
- `transcriptState()` reads only saved `status`, `source`, `error` and `text`
  fields. `rateLimitedText()` detects 429 / rate limit / quota / Too Many
  Requests / resource_exhausted / AG_BUSY from those saved fields. Why: no
  fabricated transcript state or invented error text.
- Added filters for Ready, Derived, Rate limited, Unavailable and Selected,
  plus sort and search over saved text. Why: reference Transcript Intelligence
  Workspace behaviour, without claiming metrics that this engine never stores.
- Added explicit empty, researching, error and no-transcript states. Why:
  clear empty/error states; rate-limit errors still reach the recovery status
  instead of being hidden by a generic error panel.
- Kept `Copy` (clipboard) and added a real per-row `Download .txt`, a real
  `Report CSV` and a real `All .txt` bundle from saved text. Why: UI-339
  required wiring or removing no-op exports; these are local Blob downloads
  with no new IPC.

## No-op controls removed or wired (UI-339)

- Removed `Wipe data` and `Test source` entirely, and removed their toast
  branches. Why: the contract fixes the mutating actions to `channels-add`,
  `channels-research` and `transcripts-select`; no real wipe or source-test
  action exists, so the controls are removed rather than showing a fake toast.
- Wired `Export CSV` (research) to a real local CSV of saved videos.
- Wired `Report CSV` (transcripts) to a real local CSV of the current filtered
  view, and `All .txt` / per-row `Download .txt` to real local text bundles.
- `Copy URL` and `Copy transcript` keep their original clipboard behaviour.
- CSV cells are escaped and neutralised against spreadsheet formula injection
  (`=`, `+`, `-`, `@` prefixes). Why: saved remote titles must not become a
  formula when a user opens an export.

## Real transcript recovery status

- Added `recoveryInfo()` / `recoveryMarkup()` rendering into
  `[data-ar-recovery]` with `role="status"` and `data-state`. It shows exactly:
  `Researching…`, `Transcripts ready`, `Rate limited — retry research`, plus
  honest `Transcripts derived from metadata` and `No transcript evidence yet`
  fallbacks. Why: ROUND 55 task 4; every label is derived from channel status,
  `automation.status`, `researchErrors[]`, `channel.error` or saved transcript
  states. Nothing is fabricated.
- The rate-limited state renders a real `Retry research` button that dispatches
  the existing `channels-research` action. Why: it gives the user a real
  recovery path instead of dead copy.
- A click on a research action sets a module-local pending flag that changes
  only the status label to `Researching…` until the awaited action settles.
  Why: makes the in-flight state visible; no progress bar, timer or fake stage
  animation is created in this module.

## Shared tracker / duplicate dispatch

- All research actions go through `helpers.action(...)` only. No
  `autopilot-event` subscription, no `setInterval`, no local stage animation
  and no fabricated completion. Why: ROUND 55 task 6 - the shared tracker in
  `ap-home.js` owns the `autopilot-event` stage stream.
- `actionAttrs()` and `uiAttrs()` add `data-ap2-local="1"` to every locally
  handled control. Why: CONTRACT.md ROUND 55 / UI-335 - `autopilot-v2.js`
  must not route a control that this module already handles in `bind()`.
- Kept the allowed engine action list exactly `channels-add`,
  `channels-research`, `transcripts-select` and added no new IPC. Why:
  ROUND 55 task 2.

## Styling scope

- Uses only the `ar-*` classes actually supplied by `control-room.css`:
  `ar-hint`, `ar-metrics`, `ar-metric`, `ar-table-scroll`. Other elements use
  the pre-existing scoped `ux-*` / `ap2-*` classes. `data-ar-*` attributes are
  DOM hooks, not CSS selectors. Why: ROUND 55 task 1 - no global CSS was added
  and no unsupplied `ar-*` class was invented.

## ASCII / encoding

- Replaced the pre-existing curly apostrophes in user-facing copy with ASCII
  wording. All quotes in code are ASCII straight quotes. The only non-ASCII
  characters are the requested ellipsis in `Researching…` and em dash in
  `Rate limited — retry research` (both are punctuation, not quotes).

## Verification (exact checks run)

- `node --check src/app/assets/js/ap-research.js` -> `SYNTAX OK`.
- `node scripts/test-round55-control-room.js` -> `PASS 76 / FAIL 0`, including
  `PASS file-read-research`, `PASS local-controls-marked-in-renderers -
  research,channels,content,ops,home,shell`, `PASS no-unavailable-copy-research`
  and `PASS no-raw-secret-research`. Other owners fixed their failures while
  this work was in flight; the final run is clean.
- Runtime render smoke test with a real-shaped channel (videos with `views:
  null`, ready/derived/rate-limited transcripts): research HTML 34,691 chars,
  transcripts HTML 9,397 chars; both contain `ar-metrics`; rate-state and
  `data-ap2-local="1"` present; no "not available in this build" copy.
- Runtime state smoke test: `Researching…`, `Rate limited — retry research`,
  `Research could not complete` / `Transcripts unavailable`, and both
  no-research / no-transcript empty states all render true.
- `grep "[‘’“”]" src/app/assets/js/ap-research.js` -> no matches.

## Risks

- `control-room.css` currently supplies only four content-level `ar-*`
  classes. The rest of the tab uses existing `ux-*`/`ap2-*` styling; if
  builder-shell later adds tab-specific `ar-*` classes, this module will not
  automatically adopt them.
- The pending `Researching…` label is a local status copy change; live stage
  progress depends on the shared `ap-home.js` tracker and the engine/bridge
  stage events. If those are absent, the user still sees a truthful status
  line but no animated stepper. This module deliberately does not fake it.
- Blob downloads require a browser context; the Node smoke test exercised
  render only, not `downloadLocal()`. Clipboard/download error paths surface a
  toast and do not throw.
- CSV exports include only saved snapshot rows; they do not fetch anything
  new. This is intentional (no new IPC) and should not be read as a full
  account data export.

## Status

- done for the `builder-research` scope.
- No blocker, no needs-split.
