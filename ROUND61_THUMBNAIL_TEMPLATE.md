# ROUND 61 — Thumbnail Template stage port (scope: stage 7 only)

## Working scope
- Ported surface: saved-channel View → **7. Thumbnail template** (`ap-home.js` → `secThumbnail`).
- Source reference: `a-b-v4/templates/index.html` lines 16007-16155, `Brain/Autopilot/thumbnail_intelligence.py`, `Brain/Autopilot/thumbnail_packaging.py`.
- Explicitly out of scope: Research, Transcripts, Video Ideas, settings, transcript features, new IPC, schema bumps, build/install/publish, credentials, and reference-workspace writes.

## Team
- `analyst-ref` — reference behavior map.
- `analyst-live` — live wiring map.
- `builder-tti` — pure module `src/app/assets/js/thumbnail-template-intelligence.js`.
- `builder-ui` — stage UI, actions, persistence, scoped CSS, script include.
- `reviewer-a` / `reviewer-b` — independent A–Z bug audits after implementation.

## Pre-change verification baseline
- `scripts/test-thumbnail-template.js`: FAIL 1/1 (`module-exists`) — expected, module absent.
- `scripts/qa-thumbnail-template-ui.js`: 14/39 (25 failures) — expected, static stage.
- R55 control room: 113/0.
- R56 static: 26/26.
- Transcript Intelligence: 62/62.
- Research parity R59: 78/78.
- Video ideas R59: 29/0.
- Global syntax gate: rerun pending (first attempt was interrupted by concurrent builder writes).

## Intended edits
1. New pure module with the 18-function contract from `scripts/test-thumbnail-template.js`.
2. Stage-7 workspace with six reference cards: Automatic thumbnail test, Test thumbnail template, Custom video — one-off thumbnail, Model connection, Editable analysis prompt, Niche packaging variants.
3. Channel-scoped `tt-*` actions through existing `channels-update`/`thumbnails-save`; additive normalization only.
4. Scoped `.ah-sec-thumbnail` CSS only.

## Bug ledger
17 findings were fixed and durably recorded as BUG-923..BUG-939 in `BUGS.md` and in the requested `[x] bug found → issue explained → fixed → verified working` format in `BUG_REPORT.md`. They cover TTI parsing/cleaning, stage render crash, escaping, status aliasing, approval carry-back, focus/caret, persistence, latest-task selection, real template approval, stale-channel writes, nested auto-test state, harness hash sentinels, visual-probe defects, and two vacuous assertions.

## Final verification
- `scripts/test-thumbnail-template.js`: **122/122 PASS**.
- `scripts/qa-thumbnail-template-ui.js`: **46/46 PASS** (including six new bug regressions).
- `scripts/qa-thumbnail-template-visual.js`: **23/23 PASS**, 0 console errors, screenshots at 1440/768/375 under `screenshots/after/thumbnail-template/`.
- `scripts/final-gate-syntax.js`: **390 files / 0 fail**.
- R55 control room: **113/0**; R56 static: **26/26**.
- Transcript Intelligence: **74/74**; Research parity R59: **78/78**; Video ideas R59: **30/0**.
- No new IPC, no schema bump, no build/install/publish, no credentials/cookies/OAuth, no reference-workspace write.
- Concurrent ROUND62 Channel-draft edits to `ap-home.js` and external Transcript edits were left untouched; all gates were re-run after those edits landed.

## Resumed fix and final verification (2026-12-02)
- The earlier "Final verification" counts above remain the historical ROUND 61 baseline. Bug BUG-1023 was found afterward: a legacy nested `thumbnails.autoThumbnailTest:false` could veto a top-level ON toggle, so the checkbox reverted after reload; the QA harness only covered the OFF direction.
- [x] bug found → automatic thumbnail-test toggle was not durable → issue explained → `tt-auto-save` wrote only `autoThumbnailTest`, leaving the nested legacy veto in place → fixed → explicit toggles now write both flags in the same `channels-update` patch, with `ttAutoEnabled()` and toast text unchanged → verified working → `nested-auto-false-toggle-on-saves-both-flags` and `nested-auto-on-survives-fresh-render` pass; both fail on the pre-fix source.
- Latest counts: TTI contract **228/228**, UI QA **61/61**, Electron visual **23/23** with three current screenshots and evidence under `screenshots/after/thumbnail-template/`, syntax **404 files / 0 fail**, R55 **113/0**, R56 **26/26**, metadata **32/0**, research parity **78/78**, transcripts **74/74**, video ideas **30/0**. No build/install/publish, credentials, cookies, OAuth or reference-workspace write.
