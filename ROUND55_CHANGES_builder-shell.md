# ROUND 55 change ledger - builder-shell
> FINAL A–Z PASS: this early builder ledger is historical. Any stale risk/status here is superseded by `BUGS.md` BUG-806..824 and the final ROUND 55 closure in `CHANGES.md`.

Scope: Autopilot shell / two-pane Control Room / live Analyze tracker / duplicate-dispatch guard.
All work was confined to `D:/Downloads/Vidpluse`. The read-only reference app was not touched; no
cookies, tokens, accounts or anti-bot material were copied. Only ASCII straight quotes were used
in new and edited code/config.

## Files edited

### 1. `src/app/assets/css/control-room.css` (new)
- Scoped `#ap2-root.ar-control-room` shell layer using `ar-*` classes and the exact UI_PLAN.md
  ROUND 55 tokens (`--ar-bg`, `--ar-surface`, `--ar-surface-2/3`, `--ar-border`, `--ar-text`,
  `--ar-muted`, `--ar-primary`, `--ar-primary-ink`, `--ar-success`, `--ar-warning`, `--ar-error`).
- Two-pane layout: 300px channel rail + `minmax(0,1fr)` detail workspace; rail stacks above the
  workspace at <=1179px; single column at <=559px.
- 13-tab strip is always visible, horizontally scrollable, sticky on mobile; 44px minimum tab and
  rail touch targets; tab numbers come from CSS `content: attr(data-ar-num)` so button text stays
  the exact CONTRACT.md label.
- Tracker styles: `.ar-bar > i` monotonic width, `.ar-track li.is-pending|is-active|is-done`
  (`is-failed` modifier), `.ar-progress-msg`, 12px/14px/20px type scale, 8px grid, 1px borders.
- `@media (prefers-reduced-motion: reduce)` removes spin/transition but keeps all state changes.
- Scoped `overflow-x` control (`clip`/`hidden`) to prevent 375px body overflow; tables get their
  own `.ar-table-scroll` container.

### 2. `src/app/assets/js/control-room.js` (new)
- Dependency-free `window.ControlRoom` with only small scoped helpers:
  - `ANALYSIS_STAGES`: canonical 8-stage key/label array.
  - `tabs.keys` / `tabs.reveal(key)`: scroll the active tab into view in the strip.
  - `tracker.markup(state)` / `tracker.update(el, state)`: tracker DOM creation and in-place
    update. Nothing is rebuilt while a run is in flight.
  - `status.text(state)`: one status line for waiting/running/done/failed.
  - `motion.reduced()` / `motion.onChange(fn)`: reduced-motion detection.
- No new large dependencies, no polling, no IPC.

### 3. `src/app/index.html` (Autopilot pane + CSS/script tags only)
- Added `<link rel="stylesheet" href="assets/css/control-room.css">` after `autopilot-home.css`,
  and `<script src="assets/js/control-room.js"></script>` before `ap-home.js`.
- Replaced the hidden-legacy shell with `#ap2-root.ap2-shell.ar-control-room`:
  - `.ar-layout` = channel rail (`#ar-rail`, `#ar-rail-list`, `#ar-rail-count`, `#ar-rail-add`,
    `#ar-rail-home`) + `.ar-workspace` (heading, `#ap2-tabs` tab strip, `.ar-panels`).
  - 13 visible tabs in exact order: research, transcripts, niche, template, ideas, metadata,
    thumbnails, channels, jobs, publishing, history, daily, settings. Exact labels: Research,
    Transcripts, Niche choice, Script template, Video ideas, Metadata, Thumbnail Template,
    Channel creation, Jobs, Publishing, Run history, Daily history, Settings.
  - Existing `#ap2-tab-*`, `#ap2-panel-*`, `#ap2-body-*` IDs and `data-ap2-action` bindings kept.
  - Added first-class `#ap2-panel-history` / `#ap2-body-history` and `#ap2-panel-daily` /
    `#ap2-body-daily`, backed by the existing `AP2.history` / `AP2.daily` modules in `ap-ops.js`.
  - Hidden `#ap2-tab-home` retained only so the existing home/analyze/saved harness entry point
    still works; it is not part of the 13 tabs. The old `#ap2-back-home` is kept in DOM but hidden.
  - New rail controls use `data-ar-channel` / `data-ar-go`, not `data-ap2-action`; `#ar-rail-add`
    carries `data-ap2-local` and is handled locally.

### 4. `src/app/assets/js/autopilot-v2.js`
- `KEYS` now includes `history` and `daily` in canonical order; default tab is `research`.
- `_renderAll()` calls `_renderRail()`; `_renderRail()` paints real saved channels into the rail
  and marks the selected one. No new API calls, no polling.
- `_setTab()` calls `ControlRoom.tabs.reveal()` so the active tab scrolls into view on mobile.
- `_renderPanel()` skips re-rendering the home panel while `AP2.home.isRunning()` is true and a
  `.ar-tracker` already exists, so background state events cannot tear down the live tracker.
- `_handleClick()` handles rail controls locally (`[data-ar-channel]`, `#ar-rail-add`,
  `[data-ar-go]`) before the generic action router.
- Duplicate-dispatch fix: added `isLocalControl(el)` and an early
  `if (isLocalControl(el)) return;` in the generic `[data-ap2-action]` path. All existing action
  handlers remain untouched.

### 5. `src/app/assets/js/ap-home.js`
- Added one module-level `onAutopilotEvent` subscription (`subscribeStageEvents`, guarded by
  `stageSubscribed`). `onAutopilotStageEvent()` only accepts `type:'stage'` events matching the
  active `actionId`/`channelId` (empty active IDs are adopted from the event). Dedupe key is
  `stage + ':' + status`.
- Progress is derived from the count of canonical completed stages, clamped monotonic by
  `Math.max`; the engine currently emits `completed:total` for every complete stage, so a raw
  division would incorrectly jump to 100% on stage 1.
- Tracker markup uses `ControlRoom.tracker.markup()` with 8 numbered steps and is painted in place
  via `ControlRoom.tracker.update()`; it stays visible after success/failure until the next run.
- `beginTracker()`, `finishTracker()` and `failTracker()` are wired into both Analyze channel and
  saved-card Start handlers. No polling, no chained actions.
- Analyze view now always shows the tracker (idle 0/8 before a run). Saved-card and channel detail
  show it for the matching channel. Legacy `More tools` header button is now `Open Control Room`.
- Exported `AP2.home.focusAnalyze()` (used by the rail + button) and `AP2.home.isRunning()`.
- Documented the `data-ap2-local` convention in a module comment. `AP2.home` itself routes every
  control through `onAction`, so it deliberately marks none.

### `src/app/assets/css/autopilot-v2.css`
- Owned but NOT edited. The new scoped stylesheet is loaded after it (and after
  `autopilot-home.css`) so no change to shared CSS was necessary.

## Convention for other builders: `data-ap2-local`

Add `data-ap2-local` to a control that your module handles with its own delegated `click`/`change`
listener. `autopilot-v2.js` then skips the generic `[data-ap2-action]` router for that element, so
one click dispatches once. Do NOT add the marker to controls handled through `onAction` - that
would leave them unhandled. Existing unmarked handlers and action payloads are unchanged.

## Verification

- `node --check` on `src/app/assets/js/control-room.js`, `src/app/assets/js/autopilot-v2.js`,
  `src/app/assets/js/ap-home.js`: all `OK`.
- `node scripts/test-round55-control-room.js`: `PASS 76 / FAIL 0`.
- Required visual harness command:
  `env -u ELECTRON_RUN_AS_NODE VARIETY_QA_STATE=minimal VARIETY_QA_LABEL=r55-shell VARIETY_QA_DIR=D:/Downloads/Vidpluse/screenshots/after/round55-shell ./node_modules/.bin/electron scripts/qa-autopilot-home-visual.js`
  Exact stdout:

  ```
  [MasterKeys] Local-only network guard active (legacy host blocked, other hosts pass through)
  VIEWPORT desktop
  VIEWPROBE desktop/analyze ANALYZE/no-gallery
  VIEWPROBE desktop/saved SAVED/no-gallery
  VIEWPORT tablet
  VIEWPROBE tablet/analyze ANALYZE/no-gallery
  VIEWPROBE tablet/saved SAVED/no-gallery
  VIEWPORT mobile
  VIEWPROBE mobile/analyze ANALYZE/no-gallery
  VIEWPROBE mobile/saved SAVED/no-gallery
  QA VISUAL r55-shell/minimal shots=9 out=D:/Downloads/Vidpluse/screenshots/after/round55-shell
  TABS ["home-analyze@desktop:tabs=13,scrollable=true","home-saved@desktop:tabs=13,scrollable=true","home-analyze@tablet:tabs=13,scrollable=true","home-saved@tablet:tabs=13,scrollable=true","home-analyze@mobile:tabs=13,scrollable=true","home-saved@mobile:tabs=13,scrollable=true"]
  ```

  stderr (harness has no stub for these unrelated handlers):
  `Error occurred in handler for 'character-lock-image-get': Error: No handler registered for 'character-lock-image-get'`
  and `Error occurred in handler for 'video-settings-get': Error: No handler registered for 'video-settings-get'`.
  Exit code 0. No `OVERFLOW` line and no `CLIPPED` line. Metrics: body scrollWidth equals
  clientWidth at 1440 (1424/1424), 768 (752/752) and 375 (359/359).
- Additional regression check: `env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-autopilot-home-interactions.js`
  produced `PASS 23 / FAIL 1`. The single failure is `legacy-tabs-hidden`, an outdated assertion
  that `#ap2-tabs` must be `display:none`; the ROUND 55 contract requires the opposite. All
  one-click Analyze checks passed, including channel creation, research, ideas, template, detail.
- Evidence: `screenshots/after/round55-shell/` (9 PNGs + `r55-shell-minimal-metrics.json`).

## Risks / follow-ups

1. `qa-autopilot-home-visual.js` and `qa-autopilot-home-interactions.js` are pre-ROUND-55 harnesses
   that assert the legacy hidden tab strip. Their `TABS` / `legacy-tabs-hidden` reports are
   expected failures under the new contract; builder-qa's `qa-round55-control-room.js` is the
   authoritative replacement.
2. The tab strip is horizontally scrollable at 1440 as well as mobile (13 labels plus the app
   sidebar). This is intentional: no tab is hidden and the active tab is auto-revealed.
3. The hidden `#ap2-tab-home` button is retained for backwards-compatible harness entry. It is not
   a visible legacy toggle and is excluded from the 13-tab contract.
4. `show-legacy` is still added by `helpers.openLegacy()` for compatibility, but with panels now
   nested under `.ar-panels` its old direct-child CSS rules no longer apply; tab switching still
   works through `_setTab()`.
5. The live tracker depends on engine/bridge stage events from the parallel ROUND 55 work. Before
   those landed, Analyze still completes and shows the final tracker from the action response, but
   no intermediate steps animate.
6. Other tab builders own their own content panels; if they add local `[data-ap2-action]`
   listeners they must add `data-ap2-local` themselves (see convention above).
