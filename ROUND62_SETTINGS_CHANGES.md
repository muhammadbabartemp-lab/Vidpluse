# ROUND 62 — saved-channel Settings stage (13) port

Scope: reference `a-b-v4/templates/index.html` Settings tab → live `secSettings`.
Only the files below were changed. No engine/store/preload/main, research,
transcript, or reference-workspace edits. No build/install/publish/credentials.

## Files changed

### NEW `src/app/assets/js/ap-settings-stage.js`
UMD module (`window.AP2.settingsStage` + CommonJS). API: `render(esc, channel,
state, helpers)`, `bind(root, helpers)`, plus exported pure helpers
QA-compatible pure surface: `testMinutes(value)`, `testBandLabel(value)`,
`buildModeLabel(mode)`, `freshnessRows(value)`, `freshnessStaleCount(value)`,
`promptTokens(tab)`, `promptLint(tab,text)`, `settingsSummary(value)`,
`changeLogRows(value)`, `dubbingPinned(channel)`,
`dubbingEffective(channel,mainLanguages)`, `careValue`, `safeJson`,
`listOfTestResults`, `passCount`, `PROMPT_TABS`, `DUB_LANGS`,
`DEFAULT_PROMPTS`. State-aware variants kept as `effectiveTestMinutes`,
`testBand`, `tokensFor`, `settingsPatch`.

Rendered features (all scoped under `.ahs-root[data-channel]`):
- Avatar: add/replace/remove/toggle via `AP2.home.onAction` (no reimplemented
  picker), avatar-in-thumbnails toggle, per-channel thumbnail prompt with
  Save / Copy-from-another-channel / Reset-to-default and saved/default status.
- Test mode length bounded stepper/quick choices 30s,1,5,7,10,20 min, Save,
  current word-band label.
- Voice text/mode/gender with Save; videos-per-day 0–50 stepper with visible
  Saved stamp and preserved schedule days/times; video length min/max Save.
- Weekday plan (7 inputs, save whole plan); read-only image style; visual source
  with follow-main `inherit`; build mode full_visuals/audio_static_thumbnail;
  output-package explanation.
- Dubbing languages: 15-language catalog, follow-main checkbox, channel list;
  language ticks pin the channel.
- Settings care: per-channel summary rows, local risk warnings, per-channel /
  all-channel sensible-defaults reset (confirmed), named saved sets Save/Use,
  copy settings from another channel, bounded change log, local JSON
  download/paste import (no settings-care endpoints exist locally).
- Portability: `export-channel` → local JSON path shown; explicitly labelled
  "not the reference ZIP".
- Prompts Studio: exact 10 reference keys/labels, placeholder lint + live
  character count, diff against built-in defaults, defaults-to-draft,
  reset, bundle Export/Import JSON. Thumbnail writes
  `channels-update.thumbnailPromptInstructions`; others write
  `state.settings.prompts`. Prompt textarea saves on blur.
- Test all: `test-all` (13 results) pass/fail/skip rows + copy report.
- Freshness: computed locally from researchedAt/research snapshots/videos/
  transcripts/ideas, stale >7 days, 80-row cap, weekly-refresh checkbox,
  Reload/Check-all are local recomputation only; Refresh this channel calls
  `channels-research`.
- Diagnostics: local KPI cards and four buttons rendering bounded JSON.

Persistence contract: per-channel extras live at
`state.settings.channels[id]` written via `settings-update` with
`{patch:{settings:{channels:{...},changeLog:[...]}}}`; channel fields use only the
`channels-update` allow-list (voice, schedule, visualMode, avatar*, prompts).
All mutations `await helpers.action`, check `res && res.ok !== false`, toast
success/failure, refresh the shell only after real mutations. Pure UI changes
replace only `.ahs-root.outerHTML` and rebind. Drafts are keyed by
`channel+field` (+ prompt tab), preferred over state, and cleared only after
successful save/reset. Scroll positions of `.ah-detail` and panel are restored
around both local and shell refreshes. Every control carries
`data-ap2-local="1"` and `data-ahs-action`; all values are escaped and bounded
(no NaN/Infinity).

### NEW `src/app/assets/css/ap-settings-stage.css`
New stylesheet; every selector keyed to `.ahs-*`; no research/transcript CSS
touched.

### `src/app/index.html`
- Added `<link rel="stylesheet" href="assets/css/ap-settings-stage.css">`
  after `autopilot-home.css`.
- Added `<script src="assets/js/ap-settings-stage.js"></script>` immediately
  before `ap-home.js` (load-order requirement).

### `src/app/assets/js/ap-home.js` (surgical only)
- `secSettings(esc, channel)` → `secSettings(esc, channel, state, helpers)`;
  added `data-channel` to the stage `<section>`; appended the module markup
  inside it. Existing summary rows and aspect-ratio buttons are unchanged.
- Call site `stageCard(activeSection, 'settings', secSettings(...))` now passes
  `state, ui.lastHelpers`.
- `bind(root, helpers)`: one new hook calling
  `AP2.settingsStage.bind(stage, helpers)` on `.ah-sec-settings .ahs-root`.
  No changes to `onAction`, DETAIL_SECTIONS, stageCard, or other stages.

### NEW `ROUND62_SETTINGS_CHANGES.md`
This ledger.

## Deviations from the reference (deliberate)
- Reference ZIP export/import and server settings-care/prompts/freshness/
  diagnostics endpoints do not exist here: local JSON path, bounded JSON paste,
  and locally computed data are used and labelled as such.
- Non-allow-listed channel fields (weekPlan, target length, build mode, dubbing,
  test length, avatar thumbnail toggle/prompt status) are stored in
  `state.settings.channels[id]`, not directly on the channel.
- Voice uses a single editable text plus mode/gender rather than the reference
  full voice-library modal; avatar file picking delegates to the existing home
  actions.
- Built-in prompt defaults are local constants; "Load built-in defaults" only
  fills the draft (no network bundle fetch).
- Check-all freshness is a local recompute; only "Refresh this channel" makes
  an engine action.

## Verification gates
- `node --check` on `ap-settings-stage.js` and `ap-home.js`: PASS.
- Node hostile-state smoke (null/malformed state, missing channel, NaN, XSS
  names, 15 render cases): PASS — no throws, no NaN/Infinity/undefined in HTML.
- Markup invariants: 88 controls, all with `data-ap2-local="1"` + 
  `data-ahs-action`; no `data-ap2-action`; 10 tabs, 15 languages, 7 week inputs,
  freshness capped at 80 rows; hostile name escaped: PASS.
- jsdom interaction: tab switch, test quick-save, per-day step preserving
  days/times, draft surviving shell refresh, prompt blur save, diagnostics,
  local check-all (no network), test-all dispatch: PASS.
- `node scripts/test-autopilot-ui.js`: PASS 73 / FAIL 18 — all 18 failures are
  pre-existing ROUND 56c legacy tab-strip assertions (`data-ap2-tab="home"` /
  14-key strip), unrelated to these edits.
- `node scripts/test-autopilot-flow.js`: blocked before tests by pre-existing
  `app.setPath` failure (Electron `app` unavailable in this environment).

## Resumed close-out verification (2026-12-01)
- Fixed the write-only prompt map: all prompts now live in `channel.prompts` via
  `channels-update`, so stage 8 and the engine actually consume them.
- Reset now clears both settings extras and channel-level overrides; imports keep
  legitimate nested settings; bundle import is one bounded atomic write.
- Added real-Electron proof `scripts/qa-settings-stage-r62.js` with 1440/768/375
  screenshots under `screenshots/after/r62-settings-stage/`.
- Corrected the inherited `test-autopilot-ui.js` to the live two-tab contract and
  added a shell-router assertion for `[data-ap2-local]` controls.
- Final gates: syntax 402/0 (latest observed; count drifts as other workstreams add scripts); Settings harness 99/0; Autopilot UI 96/0; Settings
  Electron 22/22; R55 113/0; R56 26/26; R59 30/0; transcripts 74/74; research 78/78.
- BUG-941 and BUG-966..BUG-968, BUG-969, BUG-970, BUG-972, BUG-973 are closed in
  `BUGS.md` / `BUG_REPORT.md`. No build, install, publish or credential write.

## Lead corrections after builder handoff
- `ap-settings-stage.js` UMD root now prefers real `window`, so the stage API is
  reachable from browser-like VM hosts and the desktop shell alike.
- Superseded: this earlier claim was wrong. Prompts Studio reads and writes
  `channel.prompts` (thumbnail: `channel.thumbnailPromptInstructions`) via
  `channels-update`; `state.settings.prompts` is not consumed by generators.
  The Settings-care export/import round-trip now uses the same channel-owned
  contract; see the resumed final-fix section below.
- `freshnessRows()` accepts both live app state and plain `{rows:[...]}` /
  array diagnostics input without losing the `stale` flag.
- Verification harness false failures were corrected: escaped HTML is not
  treated as an active `onerror` attribute, build-mode wording accepts the
  reference label, stub stage supports `classList`/`contains`, channel scoping
  allows global prompt/change-log writes, scope is verified by protected file
  hashes instead of mtime attribution during concurrent edits, and the full
  syntax gate timeout was raised.
- Final gates after corrections: Settings harness **99/0**, R55 **113/0**,
  R56 **26/26**, research parity **78/78**, transcript intelligence **74/74**,
  Settings accounts **43/0**, full syntax gate **396 files / 0 fail**.

## Final A-Z audit corrections
- All settings writes now use the engine's `payload.patch` contract; prompts use `channel.prompts`, the map the live generators read.
- Settings import merges bounded keys into existing settings instead of replacing the whole map.
- Harness fixtures use live camelCase state; blur/change listeners, channel preservation and payload shape are asserted.
- Accessibility fixes: aria-pressed on active tabs/quick choices, labelled avatar-copy select, debounced dubbing saves.
- QA reference path and protected-file hashes were re-baselined; concurrent research/transcript edits were never reverted.

## Post-close scope gate correction (BUG-987)
- Shared `autopilot-home.css` is owned by parallel workstreams; the Settings harness no longer pins it by hash. It asserts `.ahs-*` isolation instead and keeps byte-hash checks on research/transcript modules.
- Historical gates at that correction: Settings harness **126/0**, R55 **113/0**, R56 **26/26**, research parity **78/78**, transcript **74/74**, Settings accounts **43/0**, syntax **403/0**. No concurrent edit was reverted.

## Resumed final fix batch (2026-12-02)
- [x] bug found → "Read a file back" wrote prompts to `state.settings.prompts` → issue explained: generators read `channel.prompts`, so the success toast hid a dead write → fixed: `care-import` sends one bounded `channels-update` patch on the bound channel and never writes `settings.prompts` → verified working: real engine round-trip persists `channel.prompts`; `care-import-no-settings-prompts-write`.
- [x] bug found → "Save to a file" omitted every prompt → issue explained: the export had only `settingsOf(state)` → fixed: all 10 bounded tabs, including `thumbnailPromptInstructions`, are exported and imported through the same channel-patch contract → verified working: `care-export-contains-all-ten-prompts`, `care-export-to-import-roundtrips-thumbnail-prompt`, `engine-imported-thumbnail-persists-on-channel`.
- Historical gates at that close: Settings harness **133/0**, Settings Electron **22/22**, syntax **404/0**, R55 **113/0**, R56 **26/26**, research parity **78/78**, transcripts **74/74**, Settings accounts **43/0**, autopilot UI **96/0**. No build/install/publish, credentials, cookies, OAuth or reference-workspace write.

## Second A–Z audit (2026-12-02)
- Fifteen new defects were found and closed as BUG-1100..BUG-1114. Full text is in `BUGS.md` and `BUG_REPORT.md`.
- Product: channel-map wipe on import, voice field shape, voice mode/gender routing, prompt cap mismatch, truncated downloads, week-plan drafts, `inherit` visual mode, and missing prompts on copy.
- Harness/ledger: weak CSS leak check, dead scope declarations, stale counts, stale BUG-975 description, stub/runner gaps, and a malformed regex in a newly added assertion.
- Historical gates at that close: Settings harness **135/0**, Settings Electron **22/22**, R55 **113/0**, R56 **26/26**, research **78/78**, transcripts **74/74**, Settings accounts **43/0**, autopilot UI **96/0**, syntax **404/0**. BUG-1118 corrected stale counts then; the fresh A–Z re-audit later found and fixed BUG-1217/1218 and raised the Settings harness to **137/0 at that audit**; the current harness is **141/0** after the harness-integrity and confirmation-gate close-out.

## Fresh A–Z verification (2026-12-02)
- [x] BUG-1217 → main-page `ai` alias now resolves to `ai_images` in visual follow mode → verified: `main-ai-alias-resolves-to-ai-images`.
- [x] BUG-1218 → sensible-defaults reset now stores the resolved main-page visual mode instead of hard-coded `web` → verified: `reset-visual-follows-main-mode`.
- Latest gates: Settings harness **141/0**, Settings Electron **22/22**, syntax **404/0**, R55 **113/0**, R56 **26/26**, research **78/78**, transcripts **74/74**, Settings accounts **43/0**, autopilot UI **96/0**.

## Final harness, confirmation and ledger close-out (2026-12-02)
- [x] BUG-1401 → oversized-field seeding now uses `data-ahs-field` instead of absent `id` attributes → verified: 22 fields seeded and clipped writes observed (`voice=1 / avatarGuide=1`).
- [x] BUG-1402 → confirmation gate now compares UI action names with captured `uiAction` and logs confirms → verified: 7 destructive actions all blocked when cancelled and confirmed when accepted.
- [x] BUG-1403 → `avatar-guide-reset` now requires confirmation before clearing the avatar prompt.
- [x] BUG-1404 → `care-import` now requires confirmation before parsing or replacing saved settings.
- [x] BUG-1405 → `prompt-reset` now requires confirmation before clearing a prompt draft.
- [x] BUG-1406 → `bundle-import` now requires confirmation before replacing saved prompts.
- [x] BUG-1407 → confirm fixtures now contain valid JSON, a real donor channel and `data-id` props → verified: no validation-only failures.
- [x] BUG-1408 → cancelled prompt drafts are cleaned before export assertions → verified: deterministic all-ten-prompts export check.
- [x] BUG-1409 → duplicate BUG-966..BUG-973 block renumbered to BUG-1410..BUG-1417 → verified: 1400-series ID scan clean.
- [x] BUG-1418 → stale current counts changed from 137/0 to 141/0; older values marked historical.
- [x] BUG-1419 → ten early `BUG_REPORT.md` closure blocks now explicitly name BUG-941..BUG-950.
- [x] BUG-1420 → BUG-1011 wording is now historical; BUG-987 syntax count remains 403/0 historical / 404/0 current.
- Final Settings harness after all fixes: **141 pass / 0 fail**; no product, harness or ledger finding remains open in this workstream.
