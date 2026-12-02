# ROUND 55 changes - builder-engine
> FINAL A–Z PASS: this early builder ledger is historical. Any stale risk/status here is superseded by `BUGS.md` BUG-806..824 and the final ROUND 55 closure in `CHANGES.md`.

Files owned and edited (only these three):
- `src/engine/autopilotEngine.js`
- `src/engine/autopilotStore.js`
- `src/engine/autopilotAiWorkspace.js`

## 1. Stage event contract

- Added a canonical 8-stage table in `autopilotEngine.js` (`STAGE_DEFS`) with the frozen keys/labels:
  `research`, `transcripts`, `script_template`, `video_ideas`, `metadata`, `thumbnail_template`, `channel_creation`, `saved`.
- Stage events are emitted through the existing engine emitter as
  `emit('stage', { type:'stage', actionId, channelId, stage, status, label, detail, completed, total, at, error })`.
  `type:'stage'` is present both as the outer emitter type and inside the payload.
- Ownership per task instruction: the engine emits `running` only for `transcripts`, `channel_creation` and `saved`.
  `complete`/`failed` is emitted for every applied stage. Research and the AI stage `running` events are left to the bridge.
- Progress is monotonic: `running`/`failed` use `completed:0`, `complete` uses `completed:total` (`total:1`).
- Typed errors: `error:{code,message,retryable}|null`; codes are sanitized to identifier characters.
- `payload.actionId` (optional) is accepted by `channel-research-start`, `research-start` (and the full `channels-research`
  path) and echoed in the action result and in every engine stage event. Failure results also carry `stage` and `retryable`.

## 2. Transcript fail-closed

- `buildResearch` already fails with `transcripts-missing` when AI research is present but real captions are not.
  That failure is now attributed to the `transcripts` stage: engine emits `transcripts:running` then
  `transcripts:failed`, returns `{ok:false, code:'transcripts-missing', stage:'transcripts', retryable:false, actionId}`
  and leaves the channel unsaved. No fabricated captions and no fake view counts are introduced.
- Transcript stage detail distinguishes real caption references from legacy local estimates.

## 3. AI workspace `onStage`

- `generateAiWorkspaceImpl(context, { onStage })` now calls `onStage({stage,status,detail,completed,total})` before and
  after each of the six AI stages (`running`, then `complete` or `failed`). Listener errors are swallowed so progress
  reporting can never break generation.
- Detail strings are code-owned labels/generic messages only. Proxy codes are sanitized; raw reply text, keys and
  credentials are never passed to the callback.

## 4. Persisted fields / normalization (`autopilotStore.js`)

- `defaultChannel()` and `normalize()` now carry, with safe empty defaults:
  `researchSnapshots[]`, `researchedAt`, `researchErrors[]`, `viralPackagingPatterns[]`, `templateDraft`,
  `templateVersion`, `formulasApplied[]`, `brandAuto`, `thumbnailTemplateId`, `packagingShelf[]`,
  `angleSuggestions[]`, `savedAngleSets[]`, `analysisQueuePosition`.
- `channel.automation` gains `completed`, `total`, `at` and keeps `status`, `stages`, `updatedAt`, `error`.
- `channel.stageStatus[key]` is normalized to `{status, detail, completed, total, error, at}` and preserves a legacy
  `score` when present. Canonical keys are used; existing keys were not renamed.
- Top level: `analysisQueue{running,waiting}`, `jobsRetentionDays`, `run{completed,total,errors}`.
- `SCHEMA_VERSION` stays at `1`; no migration wipes state; missing fields default safely.

## 5. Result/action compatibility

- Action names, request fields and result shapes are unchanged except for additive `actionId`, `stage`, `retryable`
  and the persisted fields above. `automation.stages` / `result.stages` remain the legacy seven-row summary; the
  eighth canonical stage (`transcripts`) lives in `stageStatus` and in stage events.

## Verification

- `node --check src/engine/autopilotEngine.js` - PASS
- `node --check src/engine/autopilotStore.js` - PASS
- `node --check src/engine/autopilotAiWorkspace.js` - PASS
- `node scripts/test-autopilot-one-click.js` - **PASS 26 / FAIL 0**
- `node scripts/test-round46-second-channel.js` - **PASS 32 / FAIL 0**
- Extra plain-Node smoke checks: success chain emitted
  `research:complete transcripts:running transcripts:complete script_template:complete video_ideas:complete metadata:complete thumbnail_template:complete channel_creation:running channel_creation:complete saved:running saved:complete`;
  running keys were exactly `transcripts,channel_creation,saved`; every event carried the same `actionId`;
  fail-closed caption case emitted `transcripts:running transcripts:failed` and saved zero channels;
  legacy store rows normalized with completed/total/error/at defaults.

## Risks / needs-split (not fixed here: files are not mine)

1. **Event envelope mismatch (needs bridge).** `main.js` still wraps engine events as
   `sendRound9Event('autopilot-event', { type, payload })`, while bridge-emitted stage events are flat and
   `ap-home.js` reads `evt.stage` at the top level. Engine stage events for `transcripts` and `saved` therefore do not
   reach the tracker until the bridge forwards `type === 'stage'` flat, e.g.:
   `ap.setEmitter((type, payload) => sendRound9Event('autopilot-event', type === 'stage' ? Object.assign({ type: 'stage' }, payload) : { type, payload }));`
   I did not edit `main.js`.
2. **Duplicate `channel_creation:running` (needs bridge).** `makeWorkspaceStageEmitter()` in `main.js` includes
   `channel_creation` in `AUTOPILOT_AI_STAGE_KEYS`, so both the bridge and the engine emit its `running` event. UI dedupe
   (`stage:status` stamp) hides it, but the bridge should drop that key from its `running` set to honor the no-duplicate rule.
3. **Legacy QA harnesses** `scripts/qa-round45-one-click.js` / `qa-round46-second-channel.js` assert exactly 7
   `stageStatus` keys. R55 makes it 8 (adds `transcripts`) per the frozen contract; those legacy assertions will need
   updating by builder-qa. The two required static harnesses above remain fully green.
4. `channel_creation` keeps its documented best-effort semantics: if a channel plan fails, the detail says so and the
   chain still finishes. No live YouTube channel is ever created.
