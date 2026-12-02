# ROUND 59 — Video Ideas Implementation Plan

## Objective

Make the **saved-channel View → stage "5. Video ideas"** the user-visible Idea Studio: give it
the reference app's management surface (KPIs, search, min-score, sort, status actions, Why,
Write-script handoff, bulk select/delete, drag reorder, manual import) and make the underlying
idea data survive every mutation. No new IPC surface; all writes reuse the existing
`ideas-update` dispatch.

### Hard invariant (non-negotiable)
**Manually added ideas always sort first.** Score changes, pinning and drag-reorder only affect
**generated** ideas. This is the reference app's contract (`idea_flow.py` / Idea Studio) and must
hold after every action and after save/reload.

### Verified starting facts
- Reference (read-only `a-b-v4`): Idea Studio functions in `templates/index.html`
  (`apIdeaStudioHtml` ~15028, `apV43IdeaFiltered` ~15090, `apIdeaListHtml` ~15122,
  `apV43IdeaCard` ~15170, `apV43IdeaBadges` ~15151, `apV43Radar` ~15133, import modal ~10919).
- Target rich panel `AP2.ideas.render/bind` exists in `src/app/assets/js/ap-content.js`
  (~377–570 render, ~898–1044 handlers) but is **unreachable** since R56 removed the 13-tab strip.
- Target stage 5 is a thin read-only grid: `ap-home.js` `ideaCard()` ~807, `secIdeas` ~1549,
  `ideasOf()` ~222. Only action is `home-create` (`onAction` ~2214).
- **Correction to scout note:** the field-erasing normalizer is **not** in `main.js`. It is
  `normalizeIdea()` in `src/engine/autopilotEngine.js:769`, invoked by the `ideas-update` case
  at `autopilotEngine.js:2273–2286`. A second normalizer (`normalizeIdeas()` in
  `src/engine/autopilotAiWorkspace.js:141`) is the generation path — treat as conditional (T6).

## Out of scope

- Research features: `ap-research.js`, `ap-research-insights.js`, `transcript-intelligence.js`,
  and the **research sections** of `ap-home.js` / `index.html` (`ui.tr`, `ui.research*`,
  `secResearch`, transcript/section cards, research CSS). Owned by other agents.
- Restoring the 13-tab strip or surfacing the legacy `AP2.ideas` panel as a tab.
- New IPC channels / engine commands / schema migration beyond additive idea fields.
- AI/scoring model changes, idea generation algorithm changes, cloning the reference UI verbatim.
- Editing `.zwork` files that cause the 5 pre-existing syntax failures.
- Fixing legacy harness drift (`test-autopilot-ui.js`, `test-autopilot-workspaces-ui.js`) beyond
  ensuring no new failures.

## Sub-tasks

### T1 — Preserve rich idea fields through updates
**Owner role:** engine maintainer (`src/engine/autopilotEngine.js`).
Extend `normalizeIdea()` so an `ideas-update` round-trip is lossless. Whitelist, with existing
type/length coercion: `origin`, `why`, `badges` (array), `worldClass` (object), `seriesLabel`,
`viralProbability`, `viralLabel`, `videoId`, `scriptPath`, `selected`, `tags`, `order`, `pinned`.
Add `rejected` to the allowed status enum (currently silently becomes `new`). Keep the
`channelId` ownership guard at `ideas-update:2280` intact and keep dropping cross-channel ideas.
**Acceptance:** R59 harness seeds an idea carrying every listed field, dispatches `ideas-update`,
and asserts deep equality of those fields plus `status === 'rejected'` surviving.

### T2 — Fix manual import
**Owner role:** ideas-panel maintainer (`src/app/assets/js/ap-content.js`).
In `importIdeas()` (~927–949): (a) prepend new ideas to the front of the list (currently
`existing.push` at line 939 appends); (b) parse both reference **alternating title/summary lines**
(odd line = title, even line = summary for the preceding title) and legacy `Title | Summary`
lines; (c) set `source: 'manual'`, `origin: 'manual'`, stable unique ids, preserve import order;
(d) keep duplicate-title suppression by normalized title. Both `idea-import-save` and
`ideas-import` handlers must use it.
**Acceptance:** importing 2 alternating lines yields ideas at indices 0 and 1 with correct
summaries; generated ideas keep their relative order behind them; re-import of the same title is a no-op.

### T3 — Enrich the stage-5 Video ideas surface
**Owner role:** Control Room UI builder (`src/app/assets/js/ap-home.js`, ideas regions only).
Add `ui.ideas` local state (query, minScore, sort = `best|manual`, selected set, whyId,
showImport) keyed per channel and reset on channel switch. Replace `ideasOf()` (~222) with a
manual-first comparator. Extend `ideaCard()` (~807): status/score chips, badges, Why/series/
viral metadata when present, and action buttons (approve, reject, archive, remove, Why,
Write script, pin, drag handle, select). Extend `secIdeas` (~1549) with a toolbar (search input,
min-score select, sort select, Add/Import, bulk delete) and a KPI strip (total, approved,
average score, manual count). Add `onAction` cases for all new controls, each funnelling a single
`ideas-update` patch via `helpers.action`; reuse `home-create` for Write-script handoff (no new
IPC). Add local delegated listeners in `bind()` (~2389) for the search input, using the existing
`data-ap2-local` + `dataset.*Bound` pattern so focus/caret survive `helpers.refresh()`.
**Acceptance:** every visible control produces the expected persisted change; search/sort/filter
do not lose focus; stage 5 renders complete data with empty states for absent metadata; the
invariant holds after score/pin/drag/status actions.

### T4 — Stage-5 styles
**Owner role:** stylist (`src/app/assets/css/autopilot-home.css`).
Add styles scoped strictly to `.ah-sec-ideas` / `.ah-idea-*` (toolbar, KPIs, badges, drag
handle, selection state, import modal). Do not touch `.ah-ti-*` / research selectors.
**Acceptance:** stage 5 is legible at existing panel widths; no style collisions with research sections.

### T5 — R59 harness
**Owner role:** QA / harness author (new `scripts/test-round59-video-ideas.js`).
Cover: (1) manual-first invariant across score/pin/drag/status/save-reload; (2) T1 field
round-trip; (3) T2 import prepend + alternating parse; (4) stage-5 DOM controls + toolbar
behaviour; (5) no new IPC action names. Keep it independent of `.zwork` fixtures.
**Acceptance:** script runs headless, exits 0, prints `pass/fail` counts; added to gate list.

### T6 — Conditional generation-path preservation
**Owner role:** engine maintainer (`src/engine/autopilotAiWorkspace.js`).
Only if T5 shows generated ideas lack metadata the stage-5 UI expects: extend
`normalizeIdeas()` (~141) to carry the same additive fields. **Skip** if generation genuinely
does not produce them; document the skip in the harness notes.
**Acceptance:** either fields flow from generation, or a written skip rationale exists.

### T7 — Gate run and Electron probe
**Owner role:** gate runner.
Execute the full gate list below and record results. Optional: Electron probe of stage 5.
**Acceptance:** all blocking gates green / unchanged from baseline; report posted to team-lead.

## File ownership matrix

| File | Allowed region | Owner role | Research collision risk / rule |
|---|---|---|---|
| `src/engine/autopilotEngine.js` | `normalizeIdea` ~769–791; `ideas-update` ~2273–2286 | T1 engine maintainer | None. Do not edit other engine paths. |
| `src/app/assets/js/ap-content.js` | `importIdeas` ~927–949 | T2 ideas-panel maintainer | None. Do not edit research handlers in other files. |
| `src/app/assets/js/ap-home.js` | `ui.ideas*` ~24; `ideasOf` ~222; `ideaCard` ~807; `secIdeas` ~1549; `onAction` home-idea cases ~2214; `bind` idea listeners ~2389 | T3 Control Room UI builder | **HIGH — shared file.** Research agent owns `ui.tr`/`ui.research*`, `secResearch`, transcript/section cards and their `onAction`/`bind` blocks. Edit only by line region; never reformat whole file. |
| `src/app/assets/css/autopilot-home.css` | `.ah-idea-*` / `.ah-sec-ideas` selectors only | T4 stylist | **MEDIUM — shared file.** Research owns `.ah-ti-*` / research selectors. Append idea rules; no global edits. |
| `scripts/test-round59-video-ideas.js` | new file | T5 QA | None. |
| `src/engine/autopilotAiWorkspace.js` | `normalizeIdeas` ~141 only | T6 engine maintainer (conditional) | None. |
| `templates/index.html` | **Do not edit** unless a script/style include is strictly required | — | Research agents edit research markup; avoid. |

## Bug ledger (issue → fix → verification)

| ID | Issue | Fix | Verification |
|---|---|---|---|
| B1 | `normalizeIdea` field whitelist (`autopilotEngine.js:769`) strips `origin/why/badges/worldClass/seriesLabel/viral*/videoId/scriptPath/selected/tags/order/pinned`; `rejected` silently becomes `new` on any approve/reject/etc. | T1 | Harness B1: seed → `ideas-update` → deep-equal all fields; `rejected` retained. |
| B2 | `importIdeas` (`ap-content.js:939`) appends imported ideas to the END, violating the invariant; parser accepts only `Title \| Summary`, misreading reference alternating lines. | T2 | Harness B2: alternating import → indices 0,1 with correct summaries; duplicate suppressed. |
| B3 | Stage 5 (`ap-home.js:1549`) is read-only; rich `AP2.ideas` panel unreachable post-R56. | T3 + T4 | Harness B3: DOM controls present and each mutates persisted state; no tab strip restored. |
| B4 | `ideasOf` (`ap-home.js:222`) sorts purely by score → no manual-first rule, no generated `order` for drag. | T3 comparator | Harness B4: manual ideas stay at top after score/pin/drag/status and after reload; drag writes `order` only on generated ideas. |
| B5 | Focus/caret loss when filtering stage-5 search (full re-render pattern). | T3 local listener with `data-ap2-local` + `dataset.*Bound` | Harness B3: type into search → caret preserved. |

## Gate list

| Gate | Command | Expected | Blocking |
|---|---|---|---|
| Syntax | `node scripts/final-gate-syntax.js` | 293 pass / 5 fail (**pre-existing `.zwork`**); failure count must not increase | Yes |
| R56 | `node scripts/test-round56-control-room.js` | 26 / 0 | Yes |
| R55 | `node scripts/test-round55-control-room.js` | 113 / 0 | Yes |
| R55 visual | `node scripts/qa-round55-control-room.js` | no new visual regressions | No |
| New R59 | `node scripts/test-round59-video-ideas.js` | all pass, 0 fail | Yes |
| Legacy drift (informational) | `node scripts/test-autopilot-ui.js`, `node scripts/test-autopilot-workspaces-ui.js` | 73/18 and 20/8 baseline; no new failures | No |
| Electron probe (optional) | launch app → saved channel → View → stage 5; exercise toolbar, import, drag, approve/reject; reload and re-check | state persists, manual ideas first | No |

## Definition of done

T1–T5 complete; T6 resolved (implemented or documented skip); all blocking gates green or at
baseline; the manual-first invariant demonstrated in the R59 harness and in the Electron probe;
results and file paths reported to team-lead via `SendMessage`.
