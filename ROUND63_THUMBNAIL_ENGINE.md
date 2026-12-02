# ROUND 63 — Thumbnail Template variants: engine hardening and AI approval

Section worked on: **Autopilot Control Room → stage 7 "Thumbnail template"** and the
Analyze hand-off that derives its packaging variants and Google Flow samples.
Research, Transcripts, Video Ideas, Settings features and Channel draft were not touched.

## Why this round

ROUND 62 shipped the variants pipeline. A fresh A–Z read of `applyPackagingVariants`
against the production generator in `main.js` found that several guards were written for
the happy path only: an exact three-variant selection, a generator that is either absent
or successful, and prompts that are always AI-written.

## What changed

| Area | Change |
|---|---|
| Selection | Generation runs for any non-empty selection, not only exactly three variants |
| Attempted vs failed | `attempted = generator present && result.ok === true`; pending work keeps `needs-flow` with no error |
| Cache provenance | Each item records `prompt_source` (`template` / `ai` / `cache` / `fallback`); fallback prompts are never cached |
| Cache eviction | Delete before insert, so a reused key moves to the newest position (true LRU) |
| Empty selection | Returns before creating a task or calling Flow |
| Approval | `convertVariantToTemplate()` calls the reference `approvalPrompt` through the existing `autopilot-action` IPC; deterministic template stays the fallback |
| Renderer template | Accepts a converted template, clamps `max_words`, re-asserts the no-timestamp rule |
| Store | `prompt_source` preserved on task variants |

No `SCHEMA_VERSION` bump. No new `ipcMain.handle`. No credential material crosses the IPC.

## Analyze path after this round

1. Research and transcripts feed the `thumbnail_template` stage.
2. Antigravity returns the template plus `packaging` (styles, invented methods, picks, written prompts, ranking).
3. `applyPackagingVariants` derives/upserts the shelf, resolves picks through TTI, chooses up to 2 proven + 1 invented.
4. If at least one variant is enabled, three (or fewer) 16:9 prompts are finalized with the title, summary and the no-timestamp rule.
5. The injected Flow generator renders them. A missing account or an outage is reported as pending work, not as a failure.
6. Only real per-item failures purge the cache; only AI or template prompts are cached.
7. "Save for future" asks the model to convert the design into a reusable template, and falls back to the deterministic row.

## Audit pass — approved designs were never actually used

A second A–Z pass over this round's own edits found that approval was cosmetic: the design
was saved on the channel, dropped from the variant by both normalizers, overwritten by
`deriveShelf` on the next Analyze, and its cached prompts were replayed because the cache
signature ignored the template id. Four bugs (BUG-1301..BUG-1304) were fixed:

- Approval stores `template` and `template_prompt` on the variant.
- `cleanShelf` and `normalizePackagingShelf` preserve `template_prompt` (clipped to 8000).
- `deriveShelf` keeps an existing `template_id` unless the AI supplies one, for proven and invented rows.
- The engine prefers `variant.template_prompt` over the channel default.
- The written-prompt cache signature includes `template_id`, so approval invalidates it.
- A thrown Flow renderer error now reaches the task message instead of "samples pending".

Chain of assertions pinning it: `approved-template-persists`,
`approved-template-id-survives-rederive`, `approved-template-drives-sample`,
`flow-throw-message-kept`. Each one fails on the code that preceded it.

## Verification

| Gate | Result |
|---|---|
| Thumbnail Template Intelligence | 231 / 231 |
| Variants end-to-end | 66 / 66 |
| Thumbnail Template UI QA | 61 / 61 |
| R49 AI workspace | 24 / 24 |
| R55 control room | 113 / 0 |
| R56 control room | 96 / 0 |
| Channel draft R62 | 100 / 100 |
| Settings stage R62 | 137 / 0 |
| Syntax gate | 404 files / 0 fail |

Each engine fix was reverted in place and the harness re-run, so every new check is known
to fail without its fix:

- `partial-picks-generator-called`, `partial-picks-samples-two` — old guard: items=3, status=needs-flow, completed=0.
- `no-flow-variants-pending-not-failed`, `no-flow-cache-preserved` — old code: three failed rows, cache 1 → 0.
- `flow-outage-variants-pending`, `flow-outage-cache-preserved` — previous logic: three failed rows, cache 1 → 0.
- `fallback-prompt-not-cached` — old condition: keys=1.
- `cache-lru-keeps-reused-key` — without delete-then-set: keys=20, hasReused=false.
- `all-disabled-no-task-and-no-flow` — without the guard: tasks=12, calls=9.

Approval conversion is covered by eight checks: success, `max_words` clamp, forced badge
rule, prompt contract, invalid JSON, missing layout, typed transport error and an empty
variant. The renderer path is covered by `approve-asks-main-for-conversion`,
`approve-creates-template`, `approve-uses-ai-conversion` and
`approve-conversion-keeps-badge-rule`.

## Bugs

BUG-1024..BUG-1034 and the audit-pass findings BUG-1301..BUG-1304 are recorded in
`BUGS.md` in the required format:

`[x] bug found → issue explained → fixed → verified working`

The nine-part narratives are in `BUG_REPORT.md`. The audit IDs start at BUG-1301 because
other workstreams advanced the shared ledger while this round was running.

## Known limitations

- Approval conversion needs Antigravity; without it the deterministic template is used and the toast still reports success.
- A converted template is a normal template row; there is still no separate provenance table.
- The vision-based packaging builders remain exported but unused, because the live Antigravity transport is text-only.
- Concurrent workstreams were editing `BUGS.md`, `BUG_REPORT.md` and the Settings harness during this round; bug IDs start at BUG-1024 to avoid collisions.
