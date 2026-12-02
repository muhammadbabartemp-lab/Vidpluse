# ROUND 55 changes - builder-ops
> FINAL A–Z PASS: this early builder ledger is historical. Any stale risk/status here is superseded by `BUGS.md` BUG-806..824 and the final ROUND 55 closure in `CHANGES.md`.

Status: **done** (no blockers, no split needed)

## Files touched
- `src/app/assets/js/ap-ops.js` (rewritten in place)
- `ROUND55_CHANGES_builder-ops.md` (this ledger only)

`src/app/assets/js/ap-history.js` was **not** created: `AP2.history` and `AP2.daily` are still exported
from `ap-ops.js` in the same `window.AP2` pattern as `AP2.jobs` / `AP2.publishing` / `AP2.settings`.
Builder-shell does **not** need to add an `ap-history.js` script tag; it only needs real tabs with keys
`history` and `daily` mounted in `[data-ap2-panel="history"]` / `[data-ap2-panel="daily"]`
(or `ap2-panel-history` / `ap2-panel-daily`).

## What changed

### Jobs (UI-342)
- Rebuilt as eight explicit grouped states in reference order: Waiting review, Writing scripts,
  Pending, Sent to the queue, Rendering videos, Completed, Interrupted, Problems.
  Grouping is derived from each job's `stage` (falling back to `status`), with the reference's
  reviewable/interrupted rules; unknown stages land in Problems so no job disappears.
- Added a compact metric rail (All / Working / Pending / Finished / Problems), a run control bar
  (`run-start`, `run-control` pause/resume/stop with live `run.status`), channel and state filters,
  per-card Retry/Delete, and the full bulk bar (select all/none, retry/delete selected, clear finished).
- Honest empty hints per group; no "not available in this build" copy. Missing desktop bridges now
  disable with "The desktop job bridge is not connected." instead of a fake capability claim.

### Publishing (UI-342)
- Real link status from `youtubeStatus()` (`enabled`, `ready`, connected destinations) and copy that
  never claims uploads are on unless `state.publishing.enabled` is actually true.
- Master on/off toggle wired through the existing `settings-update` action with
  `{ patch: { publishing: { enabled: boolean } } }` - no new IPC, no engine bypass.
- Test upload uses the existing `youtubeTestUpload` payload
  `{ jobId, destinationId, metadata: { title, description, tags, visibility, categoryId, thumbnailPath } }`,
  populated from real completed `listJobs()` rows and connected destinations. Disabled with a concrete
  reason ("No completed videos in My Jobs yet." / "Connect a YouTube account first.") when unmet.
- Queue filters (Everything / Queued / Uploading now / Scheduled / Published / Problems) over real
  `youtubeQueue()` rows, with progress bars and per-row Start/Retry/Cancel via the existing
  `youtubeQueueAction({ id, action })`.
- Calendar derived only from real queue rows with `scheduledAt`; error states show the actual IPC
  error and a Refresh action. YouTube links are allowlisted to https youtube.com / youtu.be.
- Subscribes once to `onYoutubeProgress` to refresh the queue after real engine progress events.
- Account linking remains an explicit, named handoff to `#view-youtube`; no fake OAuth UI is drawn.

### Run history / Daily history (UI-343)
- Both are now real first-class modules (`AP2.history`, `AP2.daily`) with real tables, status chips,
  counts and empty states backed by `run-history` / `daily-history` results (and the existing
  `state.history` / `state.daily` fallback), not placeholder cards.
- Run history columns: When, Status, Jobs, Finished, Queued, Channels, Details.
- Daily history columns: Date, Status, Jobs, Finished, Queued, Run, Details.
- Existing `history-load` (`{ limit }`) and `daily-load` (`{ date }`) payloads are unchanged.

### Settings
- Markup intentionally untouched (builder-niche owns that tab). Only `data-ap2-local` was added to
  its controls so the new single-dispatch rule applies uniformly.

## Preserved actions / IPC payloads
`run-start {}`; `run-control { action }`; `jobs-select` (`data-id`); `jobs-retry`/`jobs-delete`
(`data-id` -> `retryJob(id)` / `removeJob(id)`); `jobs-bulk-retry`; `jobs-bulk-delete`;
`jobs-select-all`; `jobs-select-none`; `jobs-clear-finished`; `history-load { limit }`;
`daily-load { date }`; `settings-update { patch }`; `test-all {}`; `export-channel { id }`;
`run-history { limit }`; `daily-history { date }`.
YouTube engine bridges used unchanged: `youtubeStatus()`, `youtubeQueue()`, `listJobs()`,
`youtubeTestUpload(payload)`, `youtubeQueueAction({ id, action })`, `onYoutubeProgress(cb)`.

## Duplicate-dispatch contract (builder-shell coordination)
- Every control handled by this module carries `data-ap2-local` (buttons via `btn()` / `arBtn()`,
  the jobs checkbox, filter selects, test-upload inputs and settings controls).
- `delegate()` binds both `click` and `change` on the fresh panel inner root, filters to
  `[data-ap2-local][data-ap2-action]`, and calls `stopPropagation()` so `autopilot-v2.js` cannot
  dispatch the same control twice. Buttons are handled on `click`, selects/other inputs on `change`,
  checkboxes only on `click` (their `change` is stopped but not re-dispatched).
- Please make `autopilot-v2.js` `_handleClick` / `_handleChange` also skip `[data-ap2-local]`.
  The stopPropagation guard already prevents duplicates before that change lands.

## Scoped `ar-*` class vocabulary (for control-room.css)
Already defined in builder-shell's `control-room.css` and reused by these panels:
`ar-hint` (all explanation/lede copy), `ar-metrics` / `ar-metric` (metric rail; label in `<small>`,
value in `<strong>`), `ar-table-scroll` (table wrapper), `ar-bar` / `ar-bar > i` (progress).

Additional scoped classes used by the four rebuilt panels that still need styling in
`control-room.css`: `ar-section`, `ar-section-title`, `ar-card`, `ar-card-head`, `ar-pub-head`,
`ar-actions`, `ar-toolbar`, `ar-btn`, `ar-btn-primary`, `ar-btn-ghost`, `ar-btn-danger`,
`ar-chip` (+ `ar-chip-success/warning/error`), `ar-state`, `ar-state-error`, `ar-state-success`,
`ar-empty`, `ar-empty-title`, `ar-empty-note`, `ar-field`, `ar-field-label`, `ar-input`,
`ar-select`, `ar-check`, `ar-board-list`, `ar-board-empty`, `ar-job`, `ar-job-head`,
`ar-job-title`, `ar-job-meta`, `ar-job-actions`, `ar-table`, `ar-grid`, `ar-grid-2`,
`ar-cal-day`, `ar-cal-item`.
`data-ar-bucket` marks a job's group (`review` / `writing` / `pending` / `queued` / `rendering` /
`completed` / `interrupted` / `problems`) for the Clear-finished bulk action.

## Verification
- `node --check src/app/assets/js/ap-ops.js` -> passed.
- File is ASCII-only (0 characters above U+007F); all quotes are straight ASCII.
- Grep confirmed all preserved action/IPC names and both `AP2.history` / `AP2.daily` exports are present.
- No "not available in this build" string remains.

## Risks / follow-ups
1. Styling of the four rebuilt panels depends on builder-shell's `control-room.css` adding the
   additional `ar-*` classes listed above. The classes it already defines (`ar-hint`, `ar-metrics`,
   `ar-metric`, `ar-table-scroll`, `ar-bar`) are now used directly. Until the remaining classes are
   added, those panels are structurally correct but only partially styled.
2. `autopilot-v2.js` still routes every other `[data-ap2-action]` in the app; builder-shell must add
   the `[data-ap2-local]` skip for full contract compliance. My stopPropagation guard covers my panels
   independently.
3. Test upload is only enabled when a real completed job exists in My Jobs and a real YouTube account
   is connected. This is deliberate: no simulated upload or fake success is shown.
4. `AP2.settings` remains in this file with legacy classes. If builder-niche ships `ap-settings.js`,
   builder-shell should point the `settings` tab there instead; no duplicate action dispatch is left
   behind either way.
