# ROUND 55 changes - builder-content
> FINAL A–Z PASS: this early builder ledger is historical. Any stale risk/status here is superseded by `BUGS.md` BUG-806..824 and the final ROUND 55 closure in `CHANGES.md`.

## Status

**Done.** Only `src/app/assets/js/ap-content.js` was edited. This ledger is the
only other file written. No shared ledger, no reference tree, no other source.

## Files changed

- `src/app/assets/js/ap-content.js` (rebuilt, 1,362 -> ~1,390 lines)

## What changed

### Shared

- Every control emitted by this module carries `data-ap2-local="1"` so the
  shell router cannot dispatch it twice. New visual classes are scoped `ar-*`
  (`ar-content`, `ar-metric-rail`, `ar-idea-card`, `ar-panel`, `ar-chip`,
  `ar-validation`, `ar-shelf`, `ar-state-empty`, `ar-state-error`, ...), layered
  on the existing `ux-*` classes so the panels render before the new shell CSS
  lands.
- Added one generation path, `generateWithAi()`, used by Metadata and
  Thumbnail Template. It saves edits, calls the existing `research-start`
  action with `{id: <current channel>, force: true}`, dispatches the same
  `ap2:tracker` DOM event established by `ap-channels.js`, and renders
  busy/success/error status from the real response. No local text generator and
  no "unavailable in this view" message remain.
- All output is ASCII (source and rendered HTML). No non-ASCII separators or
  curly quotes.

### Video ideas (Idea Studio)

- Header + plain-language explanation, real idea-count chip, compact metric
  rail, generate/refill/import toolbar, search/min-score/sort/filter toolbar,
  and a quiet bulk toolbar. `Run in this order` is now a ghost button instead
  of the dominant lime call to action.
- Metrics are derived only from fields that exist on real idea records.
  `Fresh stock` is a real status count. `With script`, `Avg world-class`,
  `Avg curiosity` and `Ad-risk titles` are omitted entirely when no idea
  carries the backing field. No hardcoded 1.8/10 or 0.0 values.
- Idea cards render facts, badges, radar and evidence only when the underlying
  data exists. The radar is suppressed when all axes are zero. Added explicit
  zero-result and filtered-empty states with working CTAs.
- Viral-packaging chips come from `viralPackagingPatterns` or saved research
  patterns; the row is omitted when there is no research.
- `ideas-generate` and `ideas-update` remain the engine-backed idea actions;
  they are not replaced with fake text. `ideas-approve`, `ideas-import`,
  `run-start`, drag ordering and inline title editing are preserved.

### Metadata (Metadata Command Center)

- New compact metric rail (title chars, tags, found placeholders, generated
  by) rendered only from saved metadata.
- One editable prompt textarea (`meta-prompt`), with a hidden `meta-description`
  mirror and advanced `meta-tags` / `meta-rules` fields, so the existing
  `metadata-save` payload shape is unchanged.
- Generated result panel with editable title/description/tags, live preview,
  `Save result`, `Copy result`, and an explicit empty state before generation.
- Validation chips for the two required placeholders (`{VIDEO_TITLE}`,
  `{VIDEO_SUMMARY}`), an optional `{SPECIFIC_QUOTATIONS}` chip, tag-count
  checks, and explicit reporting of unknown placeholders.
- `metadata-generate` and `metadata-oneoff` now save the edited brief and run
  the real `research-start` chain. `metadata-copy` and `metadata-save-result`
  keep their payloads.

### Thumbnail Template

- Metric rail derived from saved thumbnail data (packaging variant count,
  observed patterns, style, template source).
- Honest "Automatic thumbnail test" statuses derived from saved template and
  observed patterns, plus `Save`; no invented pass states.
- `thumb-regenerate` now saves the prompt and runs the real `research-start`
  chain. `thumb-derive` builds variants from saved channel research
  (`viralPackagingPatterns`, research patterns, observed patterns) and
  persists them with the existing `thumbnails-save` action. With no research
  it shows an explicit error state instead of invented variants.
- `thumb-test`, `thumb-generate`, `thumb-oneoff` and `flow-open` remain
  handoffs and say exactly what they open: Create Video (Generate view) with
  the prompt prefilled, images created there by Google Flow, nothing generated
  in this panel.
- Approve / enable / remove on packaging variants and approve on generated
  thumbnails now persist through `thumbnails-save`, with saved-state labels.
- `test-all` renders real per-test results and clearly says no image generation
  was tested.

## Actions and IDs preserved

`ideas-generate`, `ideas-update`, `ideas-import` (`idea-import-save` plus
`ideas-import` alias handler), `ideas-approve` (plus `idea-approve` alias
handler), `metadata-save`, `metadata-generate`, `metadata-save-result`,
`metadata-copy`, `metadata-oneoff`, `thumbnails-save`, `thumb-derive`,
`thumb-approve`, `thumb-test`, `test-all`, `run-start`, plus all pre-existing
local IDs (`idea-*`, `meta-*`, `thumb-*`, `flow-open`, `ap2-idea-list`,
`ap2-meta-preview-*`, all `data-ap2-slot` slots). No new IPC was added; the
only new action call is the existing `research-start`.

## Verification

- `node --check src/app/assets/js/ap-content.js` -> pass.
- Runtime smoke test (mocked state/helpers): all three `render()` functions
  return markup; populated and empty states both verified; rendered HTML is
  ASCII-only.
- Source scan: no non-ASCII characters; all `data-ap2` controls carry
  `data-ap2-local`; all required action strings present.

## Status and risks

- **Done** for this file's scope.
- **Blocked / needs-split:** none.
- Risks to confirm at integration:
  1. The new shell CSS (`control-room.css`) is owned by builder-shell and was
     not present when this was written. `ar-*` classes here are structural
     hooks; the retained `ux-*` classes carry styling until that CSS lands.
  2. The shared tracker currently listens to stage events and the
     `ap2:tracker` event introduced by builder-niche. My generation path
     dispatches that event; if the shell changes the event name, the hook is
     harmless but must be renamed in `notifyTracker()`.
  3. Metric fields (`worldClass`, `badges.curiosity`, `adRisk`, script paths)
     are omitted by the current engine's `normalizeIdea()` on
     `ideas-update`. If builder-engine starts persisting them, the metrics
     appear automatically; until then they are correctly omitted rather than
     shown as zero.
  4. `research-start` rewrites the whole channel workspace (including ideas
     and metadata). That is the documented behavior of the real chain; the
     UI states this in the success message and keeps prompt editing/saving
     separate.
