# ROUND 55 changes - builder-qa
> FINAL A–Z PASS: this early builder ledger is historical. Any stale risk/status here is superseded by `BUGS.md` BUG-806..824 and the final ROUND 55 closure in `CHANGES.md`.

## Files created (only these)
- `scripts/test-round55-control-room.js`
- `scripts/qa-round55-control-room.js`

No product file or shared ledger was edited.

## Static harness
`test-round55-control-room.js` is dependency-free Node, reads real source files, and asserts:
- 13 canonical tab keys, order, labels, hidden home tab, first-class history/daily in `index.html` and the shell `KEYS` array.
- Canonical 8-stage event array with exact labels (found by shape, so legacy summary arrays cannot satisfy it).
- Stage event shape in both engine and bridge (`type`, `actionId`, `channelId`, `stage`, `status`, `label`, `detail`, `completed`, `total`, `at`, `error`), existing `autopilot-event` bridge, preload flat forwarding, once-per-stage guard.
- `data-ap2-local` convention in router and rebuilt renderers; no unmarked `ap2:action` listeners.
- No "not available in this build" string literal in the six rebuilt renderers.
- Behavioral store round-trip through `autopilotStore.normalize()` for `completed`/`total`/`error`/`at` on `stageStatus` and `automation`; `SCHEMA_VERSION` stays 1.
- `onStage` callback in `autopilotAiWorkspace.js` for running/complete/failed.
- Tracker CSS selectors and reduced-motion media query; home module stage-event subscription with actionId/channelId filtering.
- No raw key/cookie/token/secret in source or evidence paths (patterns assembled at runtime).

Result: `node scripts/test-round55-control-room.js` -> **PASS 76 / FAIL 0**.

## Electron harness
`qa-round55-control-room.js` boots the real `src/app/index.html` with real preload and master-key hook. Only unrelated startup IPC and the autopilot action boundary are stubbed; that boundary calls the real engine and forwards its real stage events to the renderer. No silent fallbacks: every missed gesture is recorded in `evidence.gestures.fallbacks` and fails a check.

Covered:
- All 13 tabs activated at 1440/768/375 with one active panel, no body overflow, no unavailable copy; 39 tab PNGs plus tracker and readback captures (42 total), each validated by PNG magic, dimensions and byte count.
- Analyze tracker: visible home view, real engine stage events, running frame photographed **before** the final frame with no animation-off CSS injected; stage-class motion and terminal `data-state="done"` asserted. Animation-off is injected only afterward for the other visual tabs.
- Reduced motion is a separate assertion after motion is proven: CDP `prefers-reduced-motion: reduce` emulation triggers a second Analyze, status changes still occur while spin animation is removed.
- Duplicate-dispatch guard: one Analyze click yields exactly one `channel-research-start` IPC call, one new channel, and one tab click yields exactly one active panel; no tab click dispatches an action.
- One real generation action per tab or an honest disabled/read-only state; each action click must produce the exact expected IPC action or an explicit mapped handoff, with no repeated primary dispatch. History/daily are recorded explicitly as honest read-only data views with real rows.
- Saved-state readback: in-memory channel, on-disk channel, eight canonical `stageStatus` keys with progress fields, and UI visibility.
- Zero console errors, zero fallbacks, no raw secret in evidence.

Result:
`env -u ELECTRON_RUN_AS_NODE VARIETY_QA_STATE=populated VARIETY_QA_LABEL=round55 VARIETY_QA_DIR=D:/Downloads/Vidpluse/screenshots/after/round55-control-room ./node_modules/.bin/electron scripts/qa-round55-control-room.js`
-> **PASS 201 / FAIL 0**. Evidence: `screenshots/after/round55-control-room/evidence.json`.

## Notes and risks
- The harness's autopilot action boundary mirrors prior round harnesses: it calls the real engine directly and forwards the engine's real stage events; `main.js` research enrichment is not loaded in the BrowserWindow. The static harness separately verifies the real bridge code emits the canonical flat stage shape.
- Bridge events are paced at 45 ms (`VARIETY_R55_PACING_MS`, default 45) and the action boundary holds its IPC response until the event queue drains, so a running frame is real in-flight UI rather than a post-result replay. This is recorded in `evidence.timings.eventPacingMs`.
- Tracker motion is asserted from real `state`, `done`, `active`, `anim` and terminal `data-state` values in `evidence.tracker.frames`. Final evidence includes `state:'running'`, `active:0`, `anim:'arStepSpin'` before an 8/8 `done` frame; no fake or early completion remains.
- Reduced-motion emulation depends on CDP `Emulation.setEmulatedMedia`; if unavailable, the harness fails explicitly with a recorded reason rather than falling back.
- Trackers exist in several views; the harness selects the visible tracker via `offsetParent`, so the running screenshot is genuine visible UI.
