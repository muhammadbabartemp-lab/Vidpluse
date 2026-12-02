# VARIETY_SPEC.md â€” "Add Variety" port spec (ROUND 11, 2026-11-28)
Docs only; no code files owned here. Implementers: ROUND 11 ROSTER in PLAN.md
(b-core autopilot-v2.js, b-shell index.html, b-tab ap-variety.js, b-store
autopilotStore.js, b-engine autopilotEngine.js, b-style autopilot-v2.css, testers
scripts/*). This is the content/behaviour contract for those files.
## Contract status (supersedes stale notes)
CONTRACT.md ROUND 11 is authoritative. T4's "frozen contract / UI-only / no new
state fields or actions" note (PLAN.md:603-606) was conservative wording, never an
approval; SUPERSEDED by ROUND 11 + T4 CLARIFICATION (PLAN.md:632-636). Backend
fields and actions ARE IN SCOPE: 12 per-channel fields in autopilotStore.js
defaultChannel + 5 `variety-*` actions in autopilotEngine.js. NO new IPC channel,
NO new preload method, NO .exe build. Transport unchanged: renderer calls
window.electronAPI.autopilotAction(action, payload) -> adopts res.state;
window.electronAPI.onAutopilotEvent(cb) is event-driven (no polling). Engine
dispatch is src/engine/autopilotEngine.js dispatch(); unknown action ->
{ ok:false, error:'unknown-action' }.
## Ported from reference app (a-b-v4, read-only)
Reference screen: templates/index.html (form L10796-10811, pick bar L10813-10822,
list host #apChannelList L10823, row renderer L12055-12068, handlers
L11029-11094 / L12117-12132 / L16161-16200), static/app.css,
Brain/Autopilot/autopilot.py + channel_setup.py STARTERS. Ported as CONTENT into
the v2 live stack (autopilot-v2.css / ap-variety.js / data-ap2-*), NOT the dead
v1 autopilot.js / theme-v2.css / data-ap-action targets.
- Form labels: "Add a YouTube channel"; "Channel URL, @handle, or channel ID";
  "Videos to study" (Latest 30 / All published videos); "Transcripts to download"
  (1..20, default 3). Buttons: Add channel, Add many, Import channel,
  Assign unique voices, Test mode all channels (+ "Unique voice for new channels"
  checkbox, checked). Bulk bar: Select all, Clear all, Clear work with,
  Delete selected, Restore. Table headers: Channel name, Voice, Voice gender,
  Videos, Visual mode, Test mode, Avatar (reference Note/Noted, videos/day and
  mode chips not ported).
- Defaults: scope latest30, videosToStudy 30, transcriptLimit 3, videosPerDay 1,
  voiceMode automatic, voiceGender man, voiceId '', visualMode inherit,
  testMode false, avatar false, selected true, deletedAt null, recycleSlot null.
- Behaviour: Add-many dedupes casefolded `source`, reports added/skipped;
  Assign-unique-voices picks distinct voice IDs from src/speechma_voices.json
  (583 entries, Male/Female), preserving each voiceGender, deterministic+deduped;
  test-mode-all sets selected ids to value, all others false; delete recycles
  channels (deletedAt + recycleSlot) and restore re-adds by slots; each bulk
  action is ONE dispatch, never a renderer loop.
## Intentionally NOT ported
- ZIP import (reference FormData file=ZIP/JSON + X-Autopilot-Token) â€” unsupported.
  Import channel accepts JSON text/paste only; ZIP returns invalid-payload, never
  a fake success (P3 idea in BACKLOG.md).
- Reference `mode` ("automatic"/"review" = script review) is NOT the voice
  automatic/manual field; here the user's words define `voiceMode`.
- Reference per-channel visual-mode/avatar selectors opened Settings; here they
  are per-channel flags rendered inline in the list.
- Reference "videos" was two values (video_count studied + videos_per_day
  planned); here "Videos" shows the videosToStudy count.
- Test-length modal (30s/1m/2m, full-scene vs static-thumbnail build), rich restore
  search, CSV import (not in reference), 6.6MB/2s polling, inline onclick, v1
  theme-v2.css targets, Flask blueprint/server.py, Brain/Autopilot workspace,
  cookie-based Google Vids, web images â€” out of scope (first two are P3 ideas).
## Renderer DOM contract
window.AP2.variety = { render(state, helpers) -> HTML string, bind(root, helpers) }.
'variety' is FIRST in KEYS (autopilot-v2.js:11-14); first button
data-ap2-tab="variety"; panel #ap2-panel-variety; body #ap2-body-variety;
ap-variety.js script tag loaded BEFORE autopilot-v2.js. Modules use helpers only
(helpers.toast is an object); no direct bridge calls, no polling, no inline onclick.
## All 14 tabs (exact order, Add Variety first)
1. Add Variety
2. Research
3. Transcripts
4. Niche choice
5. Script template
6. Video ideas
7. Metadata
8. Thumbnail Template
9. Channel creation
10. Jobs
11. Publishing
12. Run history
13. Daily history
14. Settings
## 12 per-channel fields and defaults (autopilotStore.js defaultChannel)
1. videosToStudy:number = 30
2. transcriptLimit:number = 3
3. voiceMode:'automatic'|'manual' = 'automatic'
4. voiceGender:'man'|'woman' = 'man'
5. voiceId:string = ''
6. visualMode:string = 'inherit'
7. testMode:bool = false
8. avatar:bool = false
9. selected:bool = true
10. deletedAt:string|null = null
11. recycleSlot:string|null = null
12. videosPerDay:number = 1 (only if absent)
Reuse existing fields (selected, voice, auto, videos_per_day if present) â€” never
duplicate. DO NOT bump SCHEMA_VERSION (currently 1): load() wipes saved data on
mismatch. Add all new fields to defaultChannel so normalize() keeps them.
VIDPULSE_SETTINGS_DIR override must keep working. Recycle list lives in state.
Visual mode values: inherit, flow_vids_yt, perchance_yt_vids, flow_yt_vids,
flow_vids, flow, perchance, vids, youtube_clips.
## 5 new actions and payloads (all via autopilotAction)
1. variety-add â€” { source, sources?, scope:'latest30'|'all', transcriptLimit:1..20,
   videosToStudy:1..500, voiceMode:'automatic'|'manual',
   voiceGender:'man'|'woman', voiceId?, visualMode, testMode:bool, avatar:bool,
   uniqueVoice:bool } -> { ok:true, state, added, skipped }; errors invalid-source,
   duplicate-source, invalid-payload. sources:[...] = Add many.
2. variety-update â€” { id, patch:{ ...any per-channel field... } } ->
   { ok:true, state }; errors not-found, invalid-payload.
3. variety-bulk â€” { operation:'assign-unique-voices'|'test-mode-all'|'select-all'|
   'clear-all'|'delete-selected'|'restore'|'clear-work-with', ids?:string[],
   value?, slots?:string[] } -> { ok:true, state, count }; errors unknown-operation,
   invalid-payload. ONE dispatch per operation.
4. variety-delete â€” { ids:string[] } -> { ok:true, state, count, problems:[] };
   error invalid-payload. Moves channels to recycle list; never delete files
   outside userData.
5. variety-restore â€” { slots:string[] } -> { ok:true, state, count }; not-found.
## Resolved ambiguities
"Automatic/manual voice" => voiceMode (user's wording), NOT reference `mode`
(script review); two separate concepts. "Videos" column => videosToStudy count
(not videos_per_day). Visual mode and avatar are per-channel flags in the list
here (reference opened Settings). ZIP import unsupported: JSON text/paste only;
ZIP returns invalid-payload with an honest error, never a fake success.
