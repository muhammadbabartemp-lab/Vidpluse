# ROUND 55 — builder-niche changes
> FINAL A–Z PASS: this early builder ledger is historical. Any stale risk/status here is superseded by `BUGS.md` BUG-806..824 and the final ROUND 55 closure in `CHANGES.md`.

## Files
- `src/app/assets/js/ap-channels.js` — rebuilt Niche choice, Script template and Channel creation renderers and all local handlers.
- `src/app/assets/js/ap-settings.js` (new) — owns `AP2.settings`: per-channel settings cards, global defaults and Test-all-13-steps. No script tag added (per ownership: builder-shell loads it, after `ap-ops.js`).

No other product files were edited. The reference tree was not touched; no secrets, cookies, tokens or reference code were copied.

## Rebuilt views
- **Niche choice** — strategy cards (Same niche / Micro niche / Niche bending, `aria-pressed`), suggestion-set card with count, "Suggest niche bends/micro niches", saved-batch chips with restore, hide-card control, score/meta chips, locked-niche step and child-channel cards. "Copy settings from…" copies only the CONTRACT safe list (avatar, voice, videos/day, weekdays, times, test mode, visual mode, aspect ratio, providers) via `channels-update`; no identity or generated content.
- **Script template** — Generate/Regenerate now call the real `research-start` chain (`{id, force:true}`), emit a `ap2:tracker` CustomEvent and render a live `ar-*` stage tracker fed by real `autopilot-event` stage events. No hard-coded local prompt remains; "Reset prompts" only clears the local edit. Four required placeholders (`{topic} {audience} {hook} {cta}`) produce recognized/missing/unknown chips and explicit token lists; unknown placeholders are warned. Generated-result panel reads the real persisted `channel.template` artifact; `template-save` remains the editing path.
- **Channel creation** — brand draft presented as structured Channel name, About, Logo prompt and Banner prompt cards with real `brand-generate` suggestions and editable fields. `brand-create` now sends the engine's expected `draft` object `{name, description, logo, banner}` and is explicitly labelled "local channel draft(s)… No live YouTube channel is created". Child drafts render as structured cards from `brandAuto`/`brand`/`channelPlan`.
- **Settings** — per-channel cards: avatar (on/name/path/prompt), test-mode length + per-channel test mode, voice, videos/day, weekly plan (weekdays/times/timezone), visual mode/aspect ratio/providers; global defaults card; export card; Test-all-13-steps card mapping **only** returned `test-all` rows to `{name, detail, elapsed_ms, status}` with pass/fail/skip/unknown states, real totals and real measured wall-clock time. Missing `elapsed_ms` is shown as `—` with an explicit note; no success row is fabricated.

## Preserved actions / payloads
`angles-suggest {id,kind,count}`, `niche-pick {id,angleId,createChild}`, `channels-add {source,sources,scope,transcriptLimit,voice,auto}`, `channels-update {id,patch}`, `channels-delete {id}`, `channels-research {id,force:false}`, `brand-generate {id,step,count,styleId}`, `brand-create {id,draft,howMany,names,styleId}`, `template-save {id,patch}`, `settings-update {patch}`, `test-all {id}`, `export-channel {id}`. No new IPC.

## Duplicate-dispatch guard
Every generated `[data-ap2-action]` control (including selects and checkboxes) carries `data-ap2-local`; all are handled only by the module's own delegated listeners. Local-only controls (strategy chips, hide/restore, brand picks, template buttons) carry no `data-ap2-action`.

## Verification
- `node --check src/app/assets/js/ap-channels.js` — PASS.
- `node --check src/app/assets/js/ap-settings.js` — PASS.
- Local dependency-free render smoke test with mock state: all four panels render, required/unknown placeholder lint paths work, no `ux-*`/`ap2-*` presentation classes, `data-ap2-action` count equals `data-ap2-local` count — PASS.

## Status
- **Done** — all four view rebuilds, real actions with real error notices, duplicate-dispatch markers, syntax/render checks.
- **Needs integration (not blocked by my files)** — builder-shell must add `<script src="assets/js/ap-settings.js"></script>` after `ap-ops.js` and before `autopilot-v2.js`, and must skip `data-ap2-local` controls in `autopilot-v2.js:_handleClick`. My `AP2.settings` re-asserts itself on `DOMContentLoaded`, but the file still must be loaded.
- **Needs engine support for full persistence** — `savedAngleSets`, `angleSuggestions`, `angles` and `avatarPrompt` are not yet in `channels-update`'s allowed patch keys. The UI verifies the returned channel and shows an honest error when those fields are ignored; no success is claimed. Builder-engine should add them to the allowed list.
- **Tracker hook** — because there was no shared tracker API yet, the template panel renders its own `ar-*` tracker from real stage events and also emits `ap2:tracker` (`{channelId, title, phase:'script_template'}`). If builder-shell exposes a canonical tracker, either let it consume that event or replace the inline tracker; both display real stage data, so no fake progress is introduced.

## Risks
- Until the `ap-settings.js` tag and `data-ap2-local` router change land, Settings still comes from `ap-ops.js` and generic routing remains duplicated (UI-335).
- `research-start` via Generate/Regenerate rewrites the whole channel workspace (contract's real chain), not only `script_template`; this is intentional and uses the existing single-action shape.
- `test-all` currently returns a variable number of `{step, ok, message}` rows; the UI maps them honestly and reports `N / 13 checks returned` instead of inventing the missing rows.
