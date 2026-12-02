# ROUND 55 changes - builder-bridge
> FINAL A–Z PASS: this early builder ledger is historical. Any stale risk/status here is superseded by `BUGS.md` BUG-806..824 and the final ROUND 55 closure in `CHANGES.md`.

Scope: `main.js`, `preload.js` only. Reference tree untouched. No engine, renderer,
ledger, network or build files changed. No `.exe`.

## main.js

- Added `const crypto = require('crypto')` (Node built-in).
- Added a canonical eight-stage table with the exact ROUND 55 keys and labels
  (`research`, `transcripts`, `script_template`, `video_ideas`, `metadata`,
  `thumbnail_template`, `channel_creation`, `saved`) and `AUTOPILOT_STAGE_TOTAL = 8`.
- `newAutopilotActionId(action)` builds one random, stable id per Analyze action
  (`ap-<slug>-<24 hex>` from `crypto.randomBytes`). No hardcoded ids.
- `emitAutopilotStage(...)` sends the exact flat contract shape on the existing
  `autopilot-event` channel:
  `{ type, actionId, channelId, stage, status, label, detail, completed, total, at, error }`.
  `running`/`failed` use `completed:0`; `complete` uses `completed:total`; `at` is
  ISO8601; `error` is `{code,message,retryable}` or `null`.
- `makeWorkspaceStageEmitter(...)` is passed as `onStage` into
  `autopilotAiWorkspace.generateAiWorkspace(context, { onStage })`. It forwards only
  the five bridge-owned AI stages and ignores engine-owned `research`,
  `transcripts` and `saved` stages. A per-stage terminal guard prevents duplicate
  `complete`/`failed` events from the AI stages.
- `autopilotEnrichResearch(action, payload, actionId)` emits `research` `running`
  before the YouTube lookup and `complete` after a successful lookup; a failed
  lookup emits one typed `failed` event. Raw lookup errors are never placed in an
  event.
- `autopilot-action` generates one actionId for `research-start`,
  `channel-research-start` and `channels-research`, injects it into the engine
  payload, and adds it additively to the final result when absent. All existing
  IPC channels and response fields are unchanged.
- Secret hygiene: progress events carry only generated ids, a bounded channel id,
  canonical labels, fixed detail strings, counters, timestamp and a generic failure
  message plus a short typed code. No API key, proxy text, cookie, token or account
  secret is logged or sent.

## preload.js

- Kept the single generic `onAutopilotEvent` subscription on `autopilot-event`. It
  forwards every event object unchanged, so flat `type:'stage'` events pass through
  with no filter and no new IPC channel. Added a `typeof callback` guard and a
  clarifying ROUND 55 comment.

## Verification

- `node --check main.js` -> OK
- `node --check preload.js` -> OK
- `node scripts/test-youtube-data-api-key.js` -> `PASS 32`, `FAIL 0`
  (`SUMMARY ROUND40 static pass=32 fail=0`, exit code 0)
- ROUND 55 additions use ASCII straight quotes only (pre-existing em dashes in
  older uncommitted lines were not introduced or changed by this builder).

## Status / dependencies

- Status: done for the bridge scope.
- Dependency on builder-engine: `generateAiWorkspace` must invoke the supplied
  `options.onStage` with `{stage, status}` (or `(stage, status)`) for the five AI
  artifacts. Until that wiring lands, the bridge emits `research` stage events but
  no AI-stage events; the bridge deliberately does not fabricate completions.
- Engine-owned `transcripts`, `saved` and the engine `research` artifact completion
  are intentionally not emitted here; the builder-engine path owns them.

## Risks

- If builder-engine also emits `type:'stage'` through its own `setEmitter`, the
  duplicate guard only covers this file; consumers should de-duplicate by
  `actionId + stage + status`.
- `completed:total` on every `complete` event follows the literal contract; the
  tracker must derive its stepper from `stage`/`status` and keep the bar monotonic.
