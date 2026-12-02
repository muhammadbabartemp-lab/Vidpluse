# Scout report — "Analyze channel" engine chain, end-to-end (VidPulse AI Studio 1.1.54)

- Date: 2026-12-01 · Read-only investigation · no product file modified
- Workspace: `D:\Downloads\Vidpluse` (dev checkout; `ota/updater.js:57-66` `pickCodeRoot()` always returns the bundled root, so this checkout IS the code that runs)
- Intended location `.zwork\derived\scout-engine-e2e.md` was refused by the platform (`.zwork/` is reserved); report saved at repo root instead.
- Target for live test: `https://www.youtube.com/@alex_lastclimb/videos`

Confidence legend: **确定** = read directly in code / verified on disk · **高置信** = code reading + one cross-check · **低置信/待证** = inferred, not verified.

---

## 0. TL;DR — what is REAL, what is derived/fabricated, what breaks a live run

| Item | Status | Where |
|---|---|---|
| Channel identity (id/title/handle/description/subs/videoCount) | **REAL** — YouTube Data API `channels.list` | `youtubeDataApi.js:88-116`, `:59-76` |
| Recent videos (id/title/publishedAt/thumbnail) | **REAL** — `search.list order=date`, hard-coded **9** | `youtubeDataApi.js:152-184`, `:207-225` |
| viewCount / likeCount / commentCount / duration | **NOT fetched** (always `null`) — search.list has no `statistics` | `autopilotEngine.js:283-288` |
| Transcripts on the Analyze path | **REAL captions** via yt-dlp VTT (`status:'ready'`, `source:'yt-dlp-vtt'`) when the AI workspace is present | `youtubeDataApi.js:228-276`, `autopilotEngine.js:313-314` |
| Transcripts when NO AI workspace (research-only refresh) | **DERIVED placeholder** (`status:'derived'`, `source:'youtube-data-api-title'`) — real captions in context are ignored | `autopilotEngine.js:315-330` |
| Research "insights" (brief/topics/audience/hooks) | **AI-generated** (`source:'antigravity'`) | `autopilotEngine.js:332-350` |
| Offline "local-estimate" branch (fake view counts, formula titles, fake transcripts marked `ready`) | **FABRICATED**, only reachable when no channel identity is supplied (direct engine calls/tests); the IPC bridge never reaches it | `autopilotEngine.js:365-440` |
| Template / ideas / metadata / thumbnail / channel plan | **AI-generated** by `antigravityManager.chatCompletion`, single model `gemini-3-flash` (no settings file on this PC) | `autopilotAiWorkspace.js:294-295`, `:343` |
| `thumbnailTemplateId`, `researchedAt`, `researchSnapshots`, `researchErrors` | **Never written** by the engine — schema defaults only (`null`/`[]`) | `autopilotStore.js:219-222`, `:230`; grep over `src/` + `main.js` finds no writer |
| `thumbnails.quality` / `automation quality` for AI runs | `score:100, passed:true` is **hard-coded**; `metadata.quality` is a real heuristic check | `autopilotEngine.js:1171`, `:1150-1153`, `:1529` |

Live-run state on this PC: a previous run on `@alex_lastclimb` **succeeded** (state saved 2026-11-30T18:14Z: 9 videos, 3 real transcripts ≈24 k chars each, all 7 legacy stage rows complete). Prerequisites present: electron.cmd, cli-proxy-api.exe (proxy currently listening on 8317, 2 accounts active, 15 models incl. `gemini-3-flash`), youtube-data-key.enc present, yt-dlp resolvable.

Things most likely to break a live run (details in §8):
1. `videoDubber.ytDlp()` prefers **PATH** → picks the pip `yt-dlp.exe` **2026.10.26**, older than the app-managed `~/.vidpulse-studio/tools/yt-dlp.exe` **2026.11.23**. Any YouTube caption-endpoint change breaks captions → `transcripts-unavailable` → **whole run fails at "research"**.
2. Captions failure = research failure: the `transcripts` row stays "pending" and the tracker says "Researching channel" failed.
3. UI dropdowns `transcripts` / `videos to study` are **ignored** (3 and 9 are hard-coded).
4. Engine failures return `message`, but `autopilot.js` banner reads `res.error` → generic toast while the tracker shows the real message.

---

## 1. End-to-end trace: renderer → IPC → bridge → engine

### 1.1 Renderer — `src/app/assets/js/ap-home.js`

- `analyze(helpers)` — `ap-home.js:913-960`. Guards `ui.busy || ui.startBusyId`, validates with `validSource()` (`:205-215`: any `youtube.com|youtu.be|youtube-nocookie.com` host passes), resets `ui.stages`, calls `beginTracker(helpers, '', 'Starting Autopilot research...')`.
- Payload — `ap-home.js:928-936`:
  ```js
  var res = await act(helpers, 'channel-research-start', {
      source: ui.draft.source.trim(),
      transcriptLimit: num(ui.draft.transcripts, 3),
      videosToStudy: num(ui.draft.videos, 30),
      scope: 'latest30',
      testMode: !!ui.draft.testMode,
      webProviders: ui.draft.webProviders.slice(),
      visualMode: visualModeString(ui.draft.visualMode),
      aspectRatio: normalizeAspectRatio(ui.draft.aspectRatio)
  });
  ```
- `act()` (`:869-871`) → `helpers.action` → `src/app/assets/js/autopilot.js:249-270 dispatch()` → `window.electronAPI.autopilotAction(action, payload)` (`autopilot.js:257`). On `res.ok===false` it shows a banner with `res.error || 'Could not complete "<action>".'` (`:262`) — note engine chain failures carry `message`, not `error` (§6).
- Result handling — `ap-home.js:937-958`: `ui.stages = arr(res.stages)`, selects `res.channel.id`, `completeRun(...)` → `finishTracker` (`:538-556`).
- Live stage events — `onAutopilotStageEvent` (`:391-450`): accepts only `evt.type==='stage'`, drops events older than `live.startedAt`, dedupes by `stage:status`, progress = contiguous done prefix (`donePrefix`, `:348-359`) over the 8 canonical keys (`FALLBACK_STAGES`, `:47-56`; `window.ControlRoom.ANALYSIS_STAGES` if present).
- Preload bridge — `preload.js:173` `autopilotAction`, `:177-183` `onAutopilotEvent` (flat events forwarded as-is on channel `autopilot-event`).

### 1.2 IPC handler — `main.js:1302-1332`

```js
ipcMain.handle('autopilot-action', async (event, action, payload) => {
    ensureAutopilotJobQueue();                                   // :112-124
    const actionId = AUTOPILOT_RESEARCH_ACTIONS.indexOf(name) >= 0 ? newAutopilotActionId(name) : null;  // :1134, :1146
    enriched = await autopilotEnrichResearch(name, payload || {}, actionId);   // :1219
    // throw → enriched = { ok:false, lookupFailure:{ code:'research-enrichment-failed', error:'Unable to read YouTube channel research.' } }
    finalPayload = Object.assign({}, payload, { actionId });     // :1316
    // lookupFailure → finalPayload.lookupFailure                 // :1318-1319
    // else context fields (channelIdentity, recentVideos, transcripts, aiWorkspace…) spread flat into finalPayload  // :1320-1323
    const result = await r9Call(getAutopilotEngine, 'dispatch', action, finalPayload);   // :95-100, :1324
    return Object.assign({}, result, { actionId });              // :1326-1330
});
```

- `newAutopilotActionId` — `main.js:1146-1150`: `'ap-' + slug + '-' + crypto.randomBytes(12).toString('hex')` → e.g. `ap-channel-research-start-<24hex>`.
- `r9Call` — `main.js:95-100`: lazy `require('./src/engine/autopilotEngine')` (`:84`); missing module → `{ok:false, code:'engine-unavailable'}`; thrown error → `{ok:false, error: err.message, code: err.code}`.
- Emitter wiring — `initRound9()` `main.js:498-512` (on `whenReady`): `ap.setEmitter((type,payload)=>…)`; `type==='stage' && payload.type==='stage'` forwarded flat; everything else wrapped `{type, payload}`. Delivery via `sendRound9Event` (`:489-497`) to the **focused window only** (all windows if none focused).

### 1.3 Bridge — `autopilotEnrichResearch(action, payload, actionId)` — `main.js:1219-1292`

1. `:1220` returns `null` unless action ∈ `['research-start','channel-research-start','channels-research']` (`:1134`).
2. `:1224` `channelId = apSafeText(payload.channelId || payload.id, 80)` → **`''` for Analyze** (the channel id does not exist yet).
3. `:1234-1246` source resolution (for `research-start`/`channels-research` only: looks up saved row; returns `null` to keep cached research when not forced).
4. `:1248-1249` `emitAutopilotStage(actionId,'','research','running','Fetching public channel videos and captions')`.
5. `:1250-1252` `context = await youtubeDataApi.fetchResearchContextWithTranscripts(source, youtubeDataApiKey.getKey(), 3)` — **limit hard-coded to 3**.
6. `:1253-1258` thrown → emit `research/failed {code:'lookup-failed', retryable:false}`; rethrow → caught by the handler → generic `research-enrichment-failed`.
7. `:1259-1266` `!context.ok` → emit `research/failed {code: context.code||'lookup-failed'}` → return `{ok:false, lookupFailure:{code, error}}`.
8. `:1267-1268` emit `research/complete 'Research context ready'`.
9. `:1270-1272` `wantsAi = action !== 'channels-research' || payload.full === true` → true for Analyze.
10. `:1273-1275` `generated = await autopilotAiWorkspace.generateAiWorkspace(context, { onStage: makeWorkspaceStageEmitter(actionId, channelId) })`.
11. `:1276-1292` AI failure → `lookupFailure = { code: generated.code||'ai-generation-failed', error: generated.error, stage: <canonical key or null>, retryable }`; if the failed AI stage is `research` it also emits `research/failed` once.
12. `:1291` success → `{ ok:true, context, aiWorkspace: generated.workspace }`.

What the engine receives (flattened into `finalPayload`, `main.js:1320-1323`): `source, transcriptLimit, videosToStudy, scope, testMode, webProviders, visualMode, aspectRatio, actionId, ok, channelIdentity{id,title,handle,description,subscribers,videoCount,thumbnail,publishedAt}, recentVideos[≤9]{id,title,publishedAt,thumbnail,thumbnailMedium}, transcripts[≤3]{id,videoId,title,text≤24000,language,status:'ready',source:'yt-dlp-vtt',createdAt}, transcriptTool:'yt-dlp-vtt', transcriptsSkipped, aiWorkspace{source:'antigravity', model, generatedAt, calls[], research, script_template, video_ideas, metadata, thumbnail_template, channel_creation}`.

### 1.4 `emitAutopilotStage` — `main.js:1152-1178` and `makeWorkspaceStageEmitter` — `:1181-1216`

- Flat event shape (`:1169-1177`): `{ type:'stage', actionId, channelId, stage, status:'running'|'complete'|'failed', label, detail≤160, completed: 8|0, total: 8, at: ISO, error: null|{code≤60, message≤160, retryable} }`. Labels from `AUTOPILOT_STAGES` (`:1115-1127`).
- Workspace emitter (`:1181-1216`): accepts `(event)` object or `(stage,status)`; **drops any stage not in `AUTOPILOT_AI_STAGE_KEYS = ['script_template','video_ideas','metadata','thumbnail_template']`** (`:1132-1134`, `:1197`) — so the AI module's own `research` and `channel_creation` progress events never reach the UI. Normalises `start|begin|running→running`, `done|success|ok→complete`; emits at most one terminal event per stage (`:1206-1210`); default detail `'Artifact ready'`.

### 1.5 Engine dispatch — `src/engine/autopilotEngine.js:1606` / case `channel-research-start` `:1655-1680`

```js
const source = str(p.source || p.url || p.name, 500);                         // :1656
if (!source) return withActionId(chainFailure('missing-source', …));           // :1657-1658
const key = analyzeSourceKey(source);                                          // :1659  (host + '@handle' → 'youtube.com|@alex_lastclimb')
const existing = key ? state.channels.find(c => !c.deletedAt && analyzeSourceKey(channelSource(c)) === key) : null;  // :1662-1663
const identityId = str(obj(p.channelIdentity).id, 120);                        // :1667
const byIdentity = identityId ? state.channels.find(c => research[0].channelIdentity.id === identityId) : null;  // :1668-1674
const target = existing || byIdentity || buildChannelFromSource(p);            // :1676
if (!existing) state.channels.push(target);                                    // :1679
return runAutomationChain(target, Object.assign({}, p, { force: true }), !existing);   // :1680
```

- `sourceKey` (`:733-741`) extracts `@handle` from any URL form, so `…/@alex_lastclimb/videos` and `…/@alex_lastclimb/` map to the same row. Saved state already contains `ch-ddd8357d74` for `@alex_lastclimb` → a live Analyze will **refresh that row** (`created=false`, `force=true`).
- `buildChannelFromSource` (`:1576-1601`): name = title-cased handle (`Alex Lastclimb`), `transcriptLimit int 1..20`, `videosToStudy int 1..500`, `aspectRatio ∈ 16:9|9:16|1:1`, `webProviders ⊆ ['bing','google_images']`; `testMode/visualMode` stored on the channel only.

### 1.6 `runAutomationChain(channel, payload, created)` — `autopilotEngine.js:1282-1573`

- `:1286-1291` 8 rows pre-marked `pending`; `channel.automation={status:'running',…}` (`:1294-1299`).
- **research** `:1320-1366`: if `p.lookupFailure` present → `failureStage = lookupFailure.stage` if canonical, else stays on `research`; throws `chainError(code, error)`. Otherwise `buildResearch(channel, force=true, {channelIdentity, recentVideos, transcripts, aiWorkspace})` (`:1345`); on `ok:false` → `channel.status='error'`, `transcripts-missing` → `failureStage='transcripts'`; writes `channel.research=[research]`, `channel.transcripts=research.transcripts`, prunes `selectedTranscripts`, **overwrites `channel.name`/`channel.handle` from identity** (`:1356-1357`), marks `research/complete` (no event: bridge-owned, `BRIDGE_OWNED_STAGES` `:891-893`).
- **transcripts** `:1372-1380`: emits `running 'Preparing transcripts'` then immediately `complete` with `'N real caption reference(s) prepared…'` or `'N transcript reference(s) from local estimates; not used for AI generation.'` — **no work is done here**; captions were already fetched inside the bridge's research step.
- **AI gate** `:1383-1391`: `useAi = brief && ideas.length>=6 && channel_creation.name`; if `aiWorkspace` present but `!useAi` → throw `ai-workspace-incomplete`.
- **script_template** `:1418-1433` → `channel.template = buildAiTemplate(aiWorkspace.script_template, channel)` (`:1116-1123`).
- **video_ideas** `:1435-1451` → `channel.ideas = buildAiIdeas(...)` (`:1125-1136`); must be exactly 6 else `ai-ideas-incomplete`.
- **metadata** `:1453-1465` → `channel.metadata = buildAiMetadata(...)` (`:1138-1156`).
- **thumbnail_template** `:1467-1494` → `channel.thumbnails = buildAiThumbnails(...)` (`:1158-1174`); `channel.thumbnailTemplate = plain(channel.thumbnails)`; `thumbnailPrompt = promptTemplate`; `thumbnailReference = referencePath`.
- **channel_creation** `:1496-1516`: emits `running 'Preparing channel draft'`; `applyAiChannelPlan(channel, aiWorkspace.channel_creation)` (`:1176-1211`) sets `channel.brand`, `channel.angles`, `channel.niche` (= angles[0] + `pickedAt`), `channel.channelPlan`, `channel.workspaceSource='antigravity'`. Failure → `channel-plan-failed` (stage marked failed, chain continues, then fails at `:1532-1543`). **No live channel is created, no child row.**
- **saved** `:1518-1526`: emits `running 'Saving workspace'`; pushes new channel if `created`; `syncGlobalIdeas()`; marks complete.
- `:1529-1543` quality gate (`useAi` → `{score:100,passed:true}`), `removeCreatedChannel` on failure, `finish('complete')`, `persist()` (`:168-173`: `Store.save` + `emitLog` + `emitState`), returns `ok({channel, stages, state, created})`.
- Catch `:1544-1572`: `key = failureStage || currentStage`; emits a late `running` for `transcripts`/`channel_creation` if still pending; marks failed (engine-owned stages emit); removes new channel; returns `{ok:false, code, message, stage:key, retryable}`.
- `stageRetryable` (`:911-913`): `/capacity|busy|offline|timeout|rate|lookup|network|unavailable/i`.

### 1.7 Live order of `type:'stage'` events (Analyze, success path) — 确定

```
1  research          running   'Fetching public channel videos and captions'   (channelId:'')        main.js:1248
   ─ channels.list → search.list(9) → yt-dlp ×3 (≈10 s each) ─
2  research          complete  'Research context ready'                        (channelId:'')        main.js:1267
   ─ AI stage 1 'research' (no event; filtered by makeWorkspaceStageEmitter) ─
3  script_template   running   'Generating script template'                   aiWorkspace onStage → main.js:1181→1152
4  script_template   complete  'Generating script template saved.'
5  video_ideas       running / complete
6  metadata          running / complete
7  thumbnail_template running / complete
   ─ AI stage 6 'channel_creation' (no event) ─
   ─ IPC returns to engine ─
8  transcripts       running   'Preparing transcripts'                        (real channelId)     engine:1373
9  transcripts       complete  '3 real caption reference(s) prepared for AI generation.'
10 channel_creation  running   'Preparing channel draft'                                            engine:1499
11 channel_creation  complete  'AI channel plan "…" generated; one channel saved, no live channel created.'
12 saved             running   'Saving workspace'                                                   engine:1519
13 saved             complete  '"…" and its content are in Saved channels.'
   + {type:'log'} and {type:'state'} events from persist()                                              engine:168-173
```

Consequences: (a) `transcripts` events arrive **after** the four AI stages although it is row 2 in the tracker — `donePrefix` keeps the bar at 12 % (1/8) until transcripts completes, then jumps to 100 % at the end; (b) bridge events carry `channelId:''`, so the renderer only learns the channel id at step 8 (`ap-home.js:412-413`).

---

## 2. `src/engine/youtubeDataApi.js` (293 lines) — 确定

### 2.1 Exports (`:293-294`)
`normalizeSource`, `lookupChannel`, `listRecentVideos`, `testKey`, `fetchResearchContext`, `fetchTranscriptsWithYtDlp`, `fetchResearchContextWithTranscripts`.

### 2.2 Endpoints and quota

| Function | Call | Lines | Quota units |
|---|---|---|---|
| `callChannelsList(key, selector)` | `GET https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&forHandle=@x` **or** `&id=UC…` | `:88-116` | 1 |
| `listRecentVideos(source,key,limit,knownChannelId)` | `GET …/search?part=snippet&channelId=…&order=date&maxResults=<1..15, default 9>&type=video` | `:152-184` | **100** |
| `testKey(key)` | `channels.list forHandle=@YouTube` | `:191-204` | 1 |
| `fetchResearchContext(source,key)` | `lookupChannel` + `listRecentVideos(…, 9, id)` (reuses id → no 2nd channels.list) | `:207-225` | 101 |
| `fetchTranscriptsWithYtDlp(key,videos,limit)` | yt-dlp (no API) | `:228-276` | 0 |
| `fetchResearchContextWithTranscripts(source,key,limit)` | both above | `:279-291` | 101 |

- **`videos.list` is never called; the `captions` endpoint is never called.** Timeouts 20 s (`:17`), `validateStatus: () => true` so HTTP errors map through `transportError` (`:78-85`): `403→quota`, `400/401→auth`, `404→not-found`, other →`error`, no response →`network`. Missing key → `code:'missing'` (`:89-91`, `:154-156`, `:208-210`, `:230-232`).
- One Analyze costs **101 units** (default quota 10 000/day → ≈99 runs/day). `search.list` is the expensive call; a `videos.list` (1 unit) + `playlistItems` redesign would cut cost and add view counts (out of scope, suggestion only).
- Env overrides: `VIDPULSE_YT_DATA_ENDPOINT`, `VIDPULSE_YT_DATA_SEARCH_ENDPOINT` (`:13-16`).

### 2.3 URL resolution — `normalizeSource` (`:23-44`)
- `UC…` 24-char id → `{type:'id'}`; `youtube.com/@handle` (any suffix, so `/videos` is fine) → `{type:'handle', value:'@alex_lastclimb'}`; `/channel/UC…` → id; bare `@handle` → handle; else `invalid`.
- `lookupChannel` (`:118-126`) → `forHandle` selector. The API returns the channel's **customUrl**, which for this channel is `@thelastclimbyoutube` (saved state), **not** `@alex_lastclimb` → after the run `channel.handle` becomes `@thelastclimbyoutube` (`autopilotEngine.js:1357`).

### 2.4 Returned fields
- `sanitizeChannel` (`:59-76`): `id, title, handle, description, subscribers, videoCount, thumbnail(high|medium|default), publishedAt` (HTML-unescaped via `decodeText` `:47-57`).
- `sanitizeVideo` (`:130-148`): `id, title, publishedAt, thumbnail, thumbnailMedium` — **no viewCount/likes/duration** (search.list `snippet` only). Engine mirrors this with explicit `null`s (`autopilotEngine.js:283-288`).

### 2.5 Key handling — `src/engine/youtubeDataApiKey.js`
- File `youtube-data-key.enc` (`:18`) in `storageDir()` (`:44-51`): `VIDPULSE_SETTINGS_DIR` → `app.getPath('userData')` → `config.paths.userData` (`~/.vidpulse-studio`).
- `getKey()` (`:65-76`): Electron `safeStorage.decryptString` (DPAPI); **fails closed** → `null` if safeStorage unavailable or file unreadable. `saveKey` (`:105-124`) throws `E_NO_SAFE_STORAGE` rather than writing plaintext.
- IPC: `yt-data-key-status/save/test/channel-lookup` — `main.js:949-993`; only `{configured, masked:'****'+last4}` ever crosses to the renderer.

### 2.6 Transcript fetch — `fetchTranscriptsWithYtDlp` (`:228-276`)
- `count = max(1, min(limit||3, rows.length, 5))` (`:238`) → with the bridge's hard-coded `3`, exactly the first 3 most-recent videos.
- Per video (`:241-266`): temp dir `config.paths.temp/autopilot-transcript-<hex>`; `NicheCopier.infoAndSubs('https://www.youtube.com/watch?v=<id>', workDir)`; text `< 200` chars → recorded as `"<title> has no public captions"` and skipped; else row `{id:'tr-<videoId>', videoId, title≤300, text≤24000, language (meta.language||'en'), status:'ready', source:'yt-dlp-vtt', createdAt}`. Errors recorded (`≤160` chars each). Work dir removed in `finally`.
- 0 rows → `{ok:false, code:'transcripts-unavailable', error:'Public captions could not be read for the researched videos. <2 errors>'}` (`:271-273`). No videos → `no-videos` (`:236`).
- **`fetchResearchContextWithTranscripts` (`:279-291`) returns the transcript failure as the whole context failure** → the bridge fails `research` (§1.3 step 7) and the engine is called with `lookupFailure.code='transcripts-unavailable'`, `stage` unset → attributed to **`research`**.
- `NicheCopier.infoAndSubs` — `src/engine/nicheCopier.js:107-125`: one yt-dlp run `--no-playlist --skip-download --no-warnings --write-info-json --write-subs --write-auto-subs --sub-langs en,en-orig,.*-orig --sub-format vtt -o v.%(ext)s` (90 s timeout, errors swallowed); if no info.json → falls back to `metadata()` + `subtitles()` (two more runs). Reads the first `.vtt` ranked original-lang → `-orig` → `.en` (`readSubs` `:134-142`); if `<200` chars and the video language is not English, one more subtitles-only run in that language (`:121-122`). `transcribeAudio` (whisper on downloaded audio, `:145-160`) exists in the class but is **not used** by the Analyze path.
- `videoDubber.ytDlp()` — `src/engine/videoDubber.js:70-96`: resolution order **(1) PATH** scan for `yt-dlp.exe|yt-dlp.cmd|yt-dlp` (`:74-78`) → **(2)** `<binRoot>/ytdlp/yt-dlp.exe` (`:79-80`; `binRoot` = `resources/bin` packaged or `<repo>/bin` dev, `src/utils/binaries.js:17-24`) → **(3)** `~/.vidpulse-studio/tools/yt-dlp.exe` (`:81-82`) → **(4)** download latest release + SHA2 verification into (3) (`:83-95`). Nothing in `package.json` `extraResources` ships `bin/ytdlp` → packaged builds rely on PATH or the 23 MB download.

---

## 3. `src/engine/autopilotEngine.js` — research & transcripts — 确定

### 3.1 `buildResearch(channel, force, context)` — `:258-440`

**Branch A — API context present** (`identity.id || identity.title`, `:266`):
- topics: `aiWorkspace.research.topics` (title-cased, ≤8) else `topicWords(title+handle+description)` (`:269-277`).
- videos: `recentVideos.slice(0, videosToStudy)` → `{id,title,url:'',publishedAt,thumbnail, views:null, likeCount:null, commentCount:null, durationSeconds:null, tags:topics≤8, rank}` filtered to titled rows (`:279-297`); none → `fail('no-recent-videos', …)` (`:298-300`).
- `hasAiResearch = !!aiWorkspace.research.brief` (`:304`).
- `realTranscripts` = `ctx.transcripts` with text and status `ready|undefined|null|''` → `{id, videoId, title, text≤24000, language, status:'ready', source: t.source||'youtube-vtt', createdAt, rank}` (`:305-314`).
- `if (hasAiResearch && !realTranscripts.length) return fail('transcripts-missing','Real captions are required before AI research can run.')` (`:315-317`).
- `transcripts = hasAiResearch ? realTranscripts : <DERIVED>` (`:318`): derived rows built from the first `transcriptLimit` videos with templated sentences ("This is a recent public upload from …", "The channel describes itself as …"), `status:'derived'`, `source:'youtube-data-api-title'` (`:319-330`). **Real captions already in `ctx.transcripts` are discarded in this branch.**
- insights (`:332-350`): AI → `{knownTopics, averageViews:null, topTitles, hooks:hookPatterns, confidence: AI (default 75), breakouts:opportunities, brief≤4000, audience, source:'antigravity'}`; non-AI → local estimate `confidence = min(100, 60 + videos*4)`, `hooks = titles`, `source` absent.
- Result (`:352-368`): `{id:'res-<10hex>', channelId, source: identity.id|handle, sourceType:'youtube-data-api', generatedBy:'antigravity'|'local', channelIdentity, name: subject, topics, patterns: TITLE_PATTERNS (8 generic title formulae, `:27-30`), videos, insights, transcripts, at, forced}`.

**Branch B — no identity (legacy/offline)** (`:371-440`): `sourceType:'local-estimate'`; 8 formula videos with **hash-derived fake `views` 4 000-94 000, likeCount 4 %, commentCount 0.8 %, duration 360-960 s** (`:376-391`); 3 templated transcripts marked **`status:'ready'`** (no `source`) (`:393-402`); comment says "Analyze never uses it now" (`:364-365`). Unreachable through the IPC bridge for Analyze (research fails first), reachable via `Engine.dispatch` directly.

### 3.2 TRANSCRIPTS — REAL vs DERIVED, by condition

| Path | `aiWorkspace.research.brief` | Captions from yt-dlp | What is persisted in `channel.transcripts` |
|---|---|---|---|
| Analyze (`channel-research-start`) / Research panel full run | present | ≥1 video ≥200 chars | **REAL** `status:'ready'`, `source:'yt-dlp-vtt'`, `id:'tr-<videoId>'` |
| Analyze | present | 0 usable | **Run fails** before engine: `research/failed code:'transcripts-unavailable'` (final result `stage:'research'`) |
| Analyze | present | — | `transcripts-missing` guard (`:315`) exists but is unreachable via IPC (bridge already guarantees ≥1) |
| Research-only refresh (`channels-research` without `full:true`), `research-start` on a saved row without AI payload | **absent** | ≥1 (still required by bridge) | **DERIVED** `status:'derived'`, `source:'youtube-data-api-title'`, `id:'tr-<10hex>'`; real captions ignored |
| Direct engine call with no context | — | — | Branch B **fabricated** transcripts marked `status:'ready'` (`:393-402`) |

Transcript stage detail strings reflect this: `'N real caption reference(s) prepared for AI generation.'` vs `'N transcript reference(s) from local estimates; not used for AI generation.'` (`:1375-1379`).

Hard-coded limits that override the UI: captions **3** (`main.js:1251`), videos **9** (`youtubeDataApi.js:216`, cap 15 at `:162`), evidence to AI: 12 videos / **3 transcripts × 4 000 chars** (`autopilotAiWorkspace.js:240-256`), transcript text cap 24 000 chars (`youtubeDataApi.js:260`).

---

## 4. `src/engine/autopilotAiWorkspace.js` — `generateAiWorkspace(context, {onStage})` — 确定

### 4.1 Client & model
- Client: `AntigravityManager.chatCompletion({messages, model, temperature:0.6, max_tokens})` (`:343-350`), system prompt `'You output strict JSON only.'`, user prompt = `STAGE:<key>` + rules + schema + `Previous generated artifacts: <≤5000 chars>` + `INPUT DATA: <evidence ≤30000 chars>` (`:330-340`).
- Model: `opts.model || settings.scriptModel || settings.primaryModel || 'gemini-3-flash'` (`:294-295`) — **one model per run, no per-stage override**; `chatCompletion` itself cascades across up to 8 candidates on failure (§4.5).
- Six sequential stages (`:297-316`), each ≤2 attempts (`:326`): retry prompt appends the schema and, for ideas, "Never copy a competitor title."; `reply.truncated` twice → `ai-truncated` (`:361-366`); JSON extracted by first `{`…last `}` (`extractJson` `:86-98`, `ai-invalid-json`). One stage failure → `onStage(failed)` + throw → wrapped as `{ok:false, code, error, stage, retryable}` (`:395-407`). **No deterministic fallback** (`:270-272`).
- Pre-checks (`:279-289`): context `ok:false` → `research-context-failed`; no identity → `missing-channel-identity` (stage research); no videos → `no-research-videos` (research); no transcripts → `no-research-transcripts` (**stage `transcripts`**, so the engine attributes the failure to transcripts via `lookupFailure.stage`).

### 4.2 Context fields consumed — `buildEvidence(context)` (`:237-258`)
`context.channelIdentity.{id,title,handle,description≤2000,subscribers,videoCount}`, `context.recentVideos[≤12].{id,title,publishedAt,thumbnail}`, `context.transcripts[≤3].{videoId,title,text≤4000,language,source}`, plus `competitorTitles` (= video titles, used to reject copied ideas).

### 4.3 Artifacts and expected JSON (schema string → normaliser)

| Stage key | Prompt schema (`:297-316`) | Normaliser / validation | Persisted as |
|---|---|---|---|
| `research` (max_tokens 2600) | `{brief, topics[], audience{tone,primary,details}, hookPatterns[], opportunities[], confidence 0-100}` | `normalizeResearch` `:106-121`: brief ≥40 chars, topics ≥3 (≤10), hookPatterns ≥1, opportunities ≥1 | `research[0].insights` + `topics`; `generatedBy:'antigravity'` |
| `script_template` (3000) | `{prompt, script, style, structure}` | `normalizeScript` `:124-137`: prompt ≥40, script ≥80 | `channel.template = {prompt (placeholders {topic}{audience}{hook}{cta} enforced), script≤20000, style, structure, generatedBy:'antigravity', webProviders}` (`autopilotEngine.js:1116-1123`, `:1027-1038`) |
| `video_ideas` (3400) | `{ideas:[{title, summary, rationale, sourceVideoIds[]}] ×6}` | `normalizeIdeas` `:141-169`: title ≥12, summary ≥25, dedupe, **title must not equal any competitor title**, exactly 6 kept | `channel.ideas[6]` = `{id:'idea-<10hex>', channelId, title, summary, score (heuristic `scoreIdea`), status:'new', source:'antigravity-ai', dataBacked:false, entity/event/family/context:'', createdAt}` (`:1125-1136`, `:585-603`) — note `rationale`/`sourceVideoIds` are **not** persisted |
| `metadata` (2600) | `{title, description, tags[], audience, formattingRules}` | `normalizeMetadata` `:173-184`: title ≥10, description ≥60, tags ≥5 (≤15) | `channel.metadata = {title, description≤20000, tags≤15, audience, formattingRules, generatedBy, quality:{score,passed,issues}}` (`:1138-1156`) |
| `thumbnail_template` (2400) | `{promptTemplate, headlinePattern, sublinePattern, style, maxWords, observedPatterns[]}` | `normalizeThumbnail` `:188-198`: promptTemplate ≥40, observedPatterns ≥1 | `channel.thumbnails = channel.thumbnailTemplate = {promptTemplate≤8000, headline (headlinePattern‖subject), subline, style, maxWords 2-8, observedPatterns[], referencePath, generatedBy, quality:{score:100,passed:true,issues:[]}}`; `channel.thumbnailPrompt`, `channel.thumbnailReference` (`:1158-1174`, `:1469-1473`) |
| `channel_creation` (3000) | `{name, description, logoPrompt, bannerPrompt, angles[{name,kind,audience,market,score}], handleHint, rationale}` | `normalizeChannel` `:202-224`: name ≥3, description ≥40, ≥1 angle (≤8) | `channel.brand = {name, description, logo(=logoPrompt), banner(=bannerPrompt), handleHint, rationale, generatedBy}`; `channel.angles[{id:'ai-angle-n', name, kind, audience, market, score, generatedBy}]`; `channel.niche = angles[0] + {pickedAt, generatedBy}`; `channel.channelPlan = plan + suggestions{name[],description[],logo[],banner[]} + generatedBy + createdAt`; `channel.workspaceSource='antigravity'` (`:1176-1211`) |

### 4.4 `onStage` keys emitted by the AI module (`:49-69`)
For each of the 6 stages: `running` → (`complete` | `failed`), event `{stage, status, detail≤300, completed:1|0, total:1, error?{code,message,retryable}}`. Through `makeWorkspaceStageEmitter` only **`script_template`, `video_ideas`, `metadata`, `thumbnail_template`** reach the renderer; `research`/`channel_creation` from this module are dropped (owned by bridge/engine).

### 4.5 `AntigravityManager.chatCompletion` — `src/engine/antigravityManager.js`
- Accounts: `listAccounts()` (`:421-443`) reads `~/.cli-proxy-api/*.json` (`AUTH_DIR`, `:17`) → `{file, email, type, expired, disabled, project_id}`. Health pre-check `getUnavailableReason()` (`:339-359`) via management API `GET /v0/management/auth-files` (`:308`, `:289-295`); if every active credential is unusable → throw immediately and cache the block for 45 s (`ACCOUNT_BLOCK_TTL_MS`, `:56-57`, `:989-996`).
- Proxy: `ensureProxyRunning()` (`:579-592`, `_ensureProxyRunning` `:657+`) probes `http://127.0.0.1:<port>/v1/models`; port from settings, default **8317** (`:25`). Exe lookup `findProxyExe()` (`:467-497`): `resources/bin/cli-proxy-api.exe` → `~/.cli-proxy-api/cli-proxy-api.exe` → `<repo>/bin/cli-proxy-api.exe` → Antigravity program dir → (dev only) cwd/bin, `software/bin`, two hard-coded dev paths → `updates/versions/*/bin/`. Spawned `detached`, `-config ~/.vidpulse-studio/proxy/config.yaml`, logs to `proxy-output.log`. Failure codes: `AG_EXE_MISSING`, `AG_SPAWN_FAILED`, `AG_PORT_BUSY` (another program answers on the port), all surfaced as `AG_OFFLINE` by `_chatCompletionImpl` (`:1012-1014`).
- Request (`_chatCompletionImpl` `:1009-1154`): `POST /v1/chat/completions`, Bearer = settings key or `api-keys` from config.yaml (`getEffectiveApiKey` `:445-463`), timeout **90 s** (150 s if `max_tokens>5000`) (`:1021`), overall cascade deadline 8 min (`:1022`). Live model list `GET /v1/models` filtered by `antigravityModelCatalog.isWorking` (`fetchModelIds` `:414-415`).
- Cascade `buildModelCandidates` (`:118-140`): requested → scriptModel → primaryModel → `gemini-3-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → fallbackModel → live flash models → rest (≤8). Loop (`:1087-1118`): `AG_OFFLINE`/`AG_PROXY_KEY` → stop; `AG_ONBOARDING`/`AG_AUTH` → stop after 2; `AG_CAPACITY`/`AG_BUSY` → stop after 3; one same-model retry on 429/503/529 unless provider `retryDelay ≥10 s` (`:1053-1063`). Result `{content, model, usage, finishReason, truncated}` (`:1076-1083`).
- Error classification `classifyProxyFailure` (`:156-174`): 503/529 + `MODEL_CAPACITY_EXHAUSTED|No capacity available` → **`AG_CAPACITY`**; onboarding/TOS/PERMISSION_DENIED text or HTTP 403 → **`AG_ONBOARDING`**; `auth_not_found|no auth|invalid_grant|token expired|login required` → **`AG_AUTH`**; 401 → `AG_PROXY_KEY` (api-key wording) else `AG_AUTH`; 429/503/529/quota/rate limit → **`AG_BUSY`**; else `AG_ERROR`; timeout/unreachable → `AG_BUSY`/`AG_OFFLINE` (`:1045-1047`). Final mapping (`:1120-1154`): `AG_LOCATION`, `AG_CAPACITY`, `AG_COOLDOWN`, `AG_AUTH`, `AG_ONBOARDING`, `AG_OFFLINE`, default **`AG_BUSY`**.
- `friendlyAiError` (`autopilotAiWorkspace.js:72-84`) maps `AG_CAPACITY|AG_AUTH|AG_OFFLINE|AG_BUSY|AG_ONBOARDING|AG_PROXY_KEY` to user text; others → `'Antigravity could not complete the <stage> stage (<code>).'`. `AG_LOCATION`, `AG_COOLDOWN`, `AG_ERROR`, `AG_PORT_BUSY` therefore hit the generic string.

---

## 5. Persisted channel shape after a successful Analyze

Base = `Store.defaultChannel` (`src/engine/autopilotStore.js:134-262`); file `autopilot-state.json` (`:13`) in `dataDir()` (`:16-33`) = `app.getPath('userData')`. Fields written by the chain are marked ★.

```
channel
├─ id ★ 'ch-<10hex>' (sha1 of source)                 handle ★ '@thelastclimbyoutube' (customUrl)   name ★ 'The Last Climb'
├─ source ★, url ★ (as pasted)                        parentId ''  templateStyle ''  status ★ 'ready'
├─ scope 'latest30'  videosToStudy ★ 30  transcriptLimit ★ 3   voice ''  auto true
├─ voiceMode 'automatic'  voiceGender 'man'  voiceId ''  visualMode ★ 'inherit'|…  aspectRatio ★ '16:9'
├─ testMode ★ false  webProviders ★ ['bing','google_images']  selected true  videosPerDay 1
├─ deletedAt null  recycleSlot null  notes ''  createdAt ★ ISO
├─ automation ★ {status:'complete', stages:[8×{key,label,status,detail}], completed:8, total:8, at, updatedAt, error:null}
├─ stageStatus ★ {<key>:{status:'pending'|'running'|'complete'|'failed', detail≤500, completed:8|0, total:8, error:null|{code,message,retryable}, at}}
│     keys: research, transcripts, script_template, video_ideas, metadata, thumbnail_template, channel_creation, saved
├─ research ★ [ { id:'res-<10hex>', channelId, source:'UC…', sourceType:'youtube-data-api', generatedBy:'antigravity'|'local',
│                channelIdentity:{id,title,handle,description,subscribers,videoCount,thumbnail,publishedAt},
│                name, topics[≤8], patterns[8 formula strings],
│                videos[≤9]:{id,title,url:'',publishedAt,thumbnail,views:null,likeCount:null,commentCount:null,durationSeconds:null,tags[≤8],rank},
│                insights:{knownTopics[], averageViews:null, topTitles[], hooks[], confidence, breakouts[], brief≤4000, audience{tone,primary,details}, source:'antigravity'},
│                transcripts:[…same rows as below…], at, forced:true } ]
├─ transcripts ★ [ {id:'tr-<videoId>', videoId, title, text≤24000, language, status:'ready', source:'yt-dlp-vtt', createdAt, rank} ×≤3 ]
├─ selectedTranscripts [] (pruned to known ids)   researchSnapshots []   researchErrors []   researchedAt null (never set)
├─ template ★ {prompt, script≤20000, style, structure, generatedBy:'antigravity', webProviders[]}   templateDraft ''  templateVersion 0  formulasApplied []
├─ ideas ★ [6× {id:'idea-<10hex>', channelId, title, summary, score, status:'new', source:'antigravity-ai', dataBacked:false, entity,event,family,context:'', createdAt}]
├─ metadata ★ {title, description≤20000, tags[≤15], audience, formattingRules, generatedBy:'antigravity', quality:{score,passed,issues[]}}
├─ thumbnails ★ = thumbnailTemplate ★ {promptTemplate≤8000, headline, subline, style, maxWords, observedPatterns[], referencePath:null|path, generatedBy:'antigravity', quality:{score:100,passed:true,issues:[]}}
├─ thumbnailPrompt ★ (promptTemplate)   thumbnailReference ★   thumbnailTemplateId null (never set)
├─ brand ★ {name, description, logo, banner, handleHint, rationale, generatedBy:'antigravity'}   brandAuto null
├─ angles ★ [≤8× {id:'ai-angle-n', name, kind, audience, market, score, generatedBy:'antigravity'}]   angleSuggestions []  savedAngleSets []
├─ niche ★ (= angles[0] + pickedAt + generatedBy)   channelPlan ★ {…plan fields…, suggestions:{name[],description[],logo[],banner[]}, generatedBy:'antigravity', createdAt}
├─ workspaceSource ★ 'antigravity'   children []   schedule {}   prompts {}   viralPackagingPatterns []   packagingShelf []
├─ avatarPath ''  avatarName ''  avatarPrompt ''  avatar false  avatarOn false  aiMotionEnabled false  analysisQueuePosition 0
state (top level): schemaVersion:1, enabled, parallelism, channels[], deletedChannels[], ideas[] (global mirror via syncGlobalIdeas), jobs[], run{}, publishing{}, analysisQueue{}, history[], daily[], prompts{}, settings{}, updatedAt
```

Saved-state evidence (read-only, `%APPDATA%\vidpulse-ai-studio\autopilot-state.json`, 2026-11-30T18:14Z): 1 channel `ch-ddd8357d74` "The Last Climb", `source https://www.youtube.com/@alex_lastclimb/`, `automation.status complete`, research `generatedBy antigravity`, 9 videos (`views` null), 3 transcripts `ready/yt-dlp-vtt` with `text` 23 999-24 000 chars, 6 ideas, brand/channelPlan/niche set, `researchedAt` empty. **Its `automation.stages`/`stageStatus` have only 7 rows (no `transcripts`)** — written by a pre-R55 build; current code writes 8. UI rendering must tolerate legacy 7-row states. Also note `automation.completed/total` are empty on that legacy row.

---

## 6. Failure paths and exact codes/messages a user can see

| Where | Trigger | Result `code` | Message shown | `stage` | Emitted event |
|---|---|---|---|---|---|
| renderer `ap-home.js:915-916` | empty / non-YouTube source | — | `'Paste a YouTube channel URL, @handle or channel ID first.'` / `'Use a youtube.com or youtu.be link.'` | — | — |
| bridge `main.js:1238-1246` | no source | `invalid-source` | `'Add a YouTube channel URL before analyzing.'` | research | none |
| `youtubeDataApi.js:89-91` | key missing / undecryptable | `missing` | `'No YouTube Data API key is saved.'` | research | `research/failed {code:'missing'}` |
| `youtubeDataApi.js:78-85` | HTTP 403 / 400-401 / 404 / other / network | `quota` / `auth` / `not-found` / `error` / `network` | `'YouTube API quota or access was denied (HTTP 403).'` / `'YouTube rejected the API key (HTTP 4xx).'` / `'No public channel was found for that handle or id.'` / `'YouTube request failed (HTTP n).'` / `'Could not reach the YouTube Data API. Check your network connection.'` | research | `research/failed` |
| `youtubeDataApi.js:236` | API returned no videos | `no-videos` | `'No video ids were returned for transcript research.'` | research | `research/failed` |
| `youtubeDataApi.js:271-273` | 0 of 3 videos have ≥200-char captions, or yt-dlp missing/blocked | **`transcripts-unavailable`** | `'Public captions could not be read for the researched videos. <title> has no public captions; …'` | **research** (not transcripts) | `research/failed {code:'transcripts-unavailable'}` |
| `main.js:1253-1258` | unexpected throw in fetch | `lookup-failed` | (bridge) → handler returns `research-enrichment-failed` / `'Unable to read YouTube channel research.'` | research | `research/failed {code:'lookup-failed'}` |
| `autopilotAiWorkspace.js:279-289` | identity/videos/transcripts missing | `research-context-failed` / `missing-channel-identity` / `no-research-videos` / `no-research-transcripts` | `'Research context is unavailable.'` / `'No channel identity was available for AI generation.'` / `'No researched uploads were available…'` / `'No real captions were available…'` | research / research / research / **transcripts** | only `research` re-emitted if stage==='research' |
| AI stage — transport (`antigravityManager.js`) | proxy down / exe missing / port busy / timeout | `AG_OFFLINE` | `'The local AI engine is not running; refresh it in Accounts & AI Engines.'` | failing AI stage | `<stage>/failed` |
| | no account / token expired | `AG_AUTH` | `'No signed-in Antigravity account is available; sign in in Accounts & AI Engines.'` | AI stage | `<stage>/failed` |
| | 503 MODEL_CAPACITY_EXHAUSTED | `AG_CAPACITY` | `'Antigravity models are out of capacity right now; try again later or switch account.'` | AI stage | `<stage>/failed` |
| | 429/quota/rate limit (default fallback) | `AG_BUSY` | `'AI accounts are busy or rate limited; try again in a minute.'` | AI stage | `<stage>/failed` |
| | 403 / TOS / not activated | `AG_ONBOARDING` | `'This Google account is not activated for Antigravity yet.'` | AI stage | `<stage>/failed` |
| | 401 api-key / UNSUPPORTED_LOCATION / quota cooldown / other | `AG_PROXY_KEY` / `AG_LOCATION` / `AG_COOLDOWN` / `AG_ERROR` | generic `'Antigravity could not complete the <stage> stage (<code>).'` | AI stage | `<stage>/failed` |
| AI stage — reply (`autopilotAiWorkspace.js:86-98, 326-366, 106-224`) | non-JSON / too short / <6 ideas / copied title / truncated twice | `ai-invalid-json`, `ai-stage-invalid`, `ai-truncated` | `'The AI reply was not valid JSON.'`, `'research brief is too short.'`, `'video_ideas needs at least six ideas.'`, `'video_ideas copied competitor titles or produced fewer than six original ideas.'`, `'Antigravity truncated the <stage> stage twice; no partial artifact was saved.'` | AI stage | `<stage>/failed` |
| engine `autopilotEngine.js:1321-1334` | any bridge `lookupFailure` | same code | same message | `lookupFailure.stage` or `research` | (bridge already emitted) |
| engine `:298-300` | API context but no titled videos | `no-recent-videos` | `'YouTube returned the channel but no recent public videos to research.'` | research | — |
| engine `:315-317` | AI research present, no real captions (unreachable via IPC) | `transcripts-missing` | `'Real captions are required before AI research can run.'` | transcripts | late `transcripts/running` + `failed` |
| engine `:1388-1391` | aiWorkspace present but brief/ideas/name incomplete | `ai-workspace-incomplete` | `'Antigravity did not return all required workspace artifacts.'` | transcripts (currentStage) | — |
| engine `:1439` | ideas ≠ 6 | `ai-ideas-incomplete` | `'Antigravity returned fewer than six original ideas.'` | video_ideas | — |
| engine `:1505-1508` | plan has no name | `channel-plan-failed` | `'Channel plan failed (AI channel plan has no name.); one channel saved, no live channel created.'` | channel_creation | `channel_creation/failed`, then chain `automation-failed` |
| engine `:1532-1543` | any stage failed / quality failed | `automation-failed` | "'<Label>' stage failed." / 'Content quality did not pass (n/100).' | failed key | — |
| engine `:1657-1658` | dispatch without source | `missing-source` | `'Add a YouTube URL, @handle or channel name first.'` | — | — |
| `main.js:95-100` | engine module missing / threw | `engine-unavailable` / `err.code` | `'engine not available'` / `err.message` | — | — |

Rendering: `ap-home.js:941-943` shows `res.message` (or `'Autopilot research could not be started.'`) in the tracker; `autopilot.js:262` shows `res.error || 'Could not complete "channel-research-start".'` in the banner/toast — engine results from `runAutomationChain` carry **`message`, not `error`**, so the toast is generic. `retryable` is true for codes matching `/capacity|busy|offline|timeout|rate|lookup|network|unavailable/i` (`autopilotEngine.js:911-913`). New-channel rows are removed on failure (`removeCreatedChannel`, `:1010-1015`); an existing row stays with `status:'error'`, `automation.status:'failed'`, `automation.error:<message>`.

---

## 7. Runtime prerequisites on this PC (read-only checks, 2026-12-01)

| Check | Result | Evidence |
|---|---|---|
| `node_modules/.bin/electron.cmd` | **present**; electron 33.4.11, `node_modules/electron/dist/electron.exe` present | `Test-Path`, `node_modules/electron/package.json` |
| Code root actually executed | this checkout — `ota/updater.js:57-66` `pickCodeRoot` returns `bundled`; the `updates/versions/1.1.51` folder (package says 1.1.43) is ignored | code + `%APPDATA%\vidpulse-ai-studio\updates\versions` |
| `app.getPath('userData')` | **`C:\Users\shabb\AppData\Roaming\vidpulse-ai-studio`** — no `app.setName/setPath` in product code (`main.js`, `bootstrap.js`); folder name = package.json `name`. `config.paths.userData` = `~/.vidpulse-studio` is only the plain-Node fallback | grep `setPath\|setName` (only `scripts/*`); directory listing |
| yt-dlp resolution (`videoDubber.ytDlp()` order) | **(1) PATH hit:** `C:\Users\shabb\AppData\Local\Programs\Python\Python312\Scripts\yt-dlp.exe` → version **2026.10.26** (used first); also `…\WinGet\Packages\yt-dlp.yt-dlp_…\yt-dlp.exe`. (2) `bin/ytdlp/` — **absent** (`bin/` has only ffmpeg, vosk-model, whisper, cli-proxy-api.exe, 2 .py). (3) `~/.vidpulse-studio/tools/yt-dlp.exe` 23 627 865 B → version **2026.11.23** (never reached while PATH entry exists) | `yt-dlp --version` on both |
| `bin/cli-proxy-api.exe` | **present** 67 324 928 B (2026-10-26) | listing |
| Proxy running? | **yes** — pid 14168 `D:\Downloads\Vidpluse\bin\cli-proxy-api.exe` listening on 8317, started 12:49 (Electron not running → orphaned detached daemon). `GET /v1/models` → HTTP 200, 15 models incl. `gemini-3-flash`, `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`; management `/v0/management/auth-files` lists both accounts `status=active unavailable=False` | loopback probe |
| `~/.cli-proxy-api` | present; **2** `*.json`: `antigravity-babarchannar12252004@gmail.com.json`, `antigravity-moneymatrix2004@gmail.com.json` (both rewritten 2026-12-01 13:12, i.e. *after* the proxy started at 12:49) | names only |
| `~/.vidpulse-studio/antigravity_settings.json` | **absent** → defaults: port 8317, scriptModel/primaryModel `gemini-3-flash`, fallback `gemini-3.5-flash-lite` (`antigravityManager.js:222-231`) | `Test-Path` |
| `youtube-data-key.enc` | **present** in `%APPDATA%\vidpulse-ai-studio` (70 B, 2026-11-30 06:36). Not present in `~/.vidpulse-studio` (irrelevant for Electron runtime). Contents not read | listing |
| `autopilot-state.json` | **present** in `%APPDATA%\vidpulse-ai-studio` (192 058 B, 2026-11-30 23:14 local): `enabled=false`, **1 channel** `ch-ddd8357d74` "The Last Climb" (`https://www.youtube.com/@alex_lastclimb/`), 24 global ideas. A second, older copy (20 968 B, 03:42) sits in `~/.vidpulse-studio` (plain-Node fallback dir, not used by the app) | parsed, ids/names only |
| `%APPDATA%` env | **empty in the tool shell** — scripts that derive paths from `%APPDATA%` need the literal path | `$env:APPDATA` |

---

## 8. What would break or degrade a live end-to-end run on @alex_lastclimb

1. **Old yt-dlp wins** (高置信 impact): PATH resolution picks pip `yt-dlp 2026.10.26` over the app-managed `2026.11.23`. yt-dlp releases track YouTube changes weekly; a caption/extractor regression yields no VTT for all 3 videos → `transcripts-unavailable` → the run dies at "Researching channel" with "Public captions could not be read…". Fix options: upgrade/remove the pip entry, or make `videoDubber.ytDlp()` prefer the newest of PATH/bundled/own.
2. **Caption failure is reported as research failure** (确定): `fetchResearchContextWithTranscripts` collapses caption failure into the research context (`youtubeDataApi.js:284-285`); the engine attributes it to `research` (`autopilotEngine.js:1327-1331`, no `lookupFailure.stage`); `transcripts` stays `pending`. Users will debug the API key/quota instead of captions.
3. **UI controls ignored** (确定): `transcriptLimit` → 3 captions hard-coded (`main.js:1251`); `videosToStudy 30` → 9 videos hard-coded (`youtubeDataApi.js:216`, cap 15 at `:162`); `scope 'latest30'` cosmetic. Evidence to the AI is further capped at 3 transcripts × 4 000 chars (first ~17 % of a 24 k-char caption) and 12 videos.
4. **Proxy/account freshness** (待证): the running proxy (started 12:49) predates the account-file rewrite (13:12). Management API shows both credentials active, so it is probably hot-reloading; if an AI call returns `AG_AUTH`, trigger `antigravity-proxy-restart` (`main.js:1381-1385`) first.
5. **Generic error toast** (确定): engine chain failures return `message`; `autopilot.js:262` reads `res.error` → banner says `Could not complete "channel-research-start".` while the tracker shows the real text.
6. **Tracker ordering** (确定, cosmetic): `transcripts` completes after the four AI stages; progress bar sits at 1/8 during all AI work, then jumps to 8/8.
7. **Legacy saved row** (确定): the existing channel row has 7 stage rows / empty `automation.completed|total`; any UI that indexes `stageStatus.transcripts` must handle its absence until the next successful run rewrites 8 rows.
8. **Quota** (确定): 101 units per Analyze; `yt-data-key-test` adds 1. Not a blocker for a single run.
9. **Stale-channel overwrite** (behaviour note): Analyze reuses `ch-ddd8357d74` (same `@alex_lastclimb` key / identity `UCEOWFVbnM2lSwOtTm3o_JYA`) with `force:true` — previous research/ideas/metadata/brand are replaced, `selectedTranscripts` pruned, `channel.handle` becomes `@thelastclimbyoutube`.

---

## 9. Open items (待证) and suggested next steps

- **Caption availability on this channel today** — the saved run proves captions existed on 2026-11-30 for videos `yy1WisbkFZw, c7i1Z0QfUhA, PuB327QhKKY`; new uploads since then are unverified. Suggested read-only check: run `scripts/live-autopilot-transcripts-r49.js` (uses the real key, `fetchResearchContextWithTranscripts(TARGET, key, 3)`, isolated `VIDPULSE_SETTINGS_DIR`) — it never calls AI or writes state.
- **Whether the detached proxy hot-reloads `~/.cli-proxy-api`** — verify by `antigravity-test-account` or `antigravity-proxy-restart` before blaming accounts.
- **AI stage wall-time** — the saved run shows all 6 stages in ≈23 s (18:14:06→18:14:29) on `gemini-3-flash`; validate with a real run and watch `calls[].truncated` in `generated.workspace` (not persisted today).
- **Not persisted but generated**: `video_ideas[].rationale/sourceVideoIds`, `workspace.calls`, `workspace.model`. If the UI needs to show "which competitor video backs this idea", `normalizeIdeas` output must be carried into `buildAiIdeas` (`autopilotEngine.js:1125-1136`).
- Suggested harnesses already in the repo: `scripts/live-autopilot-transcripts-r49.js` (captions, read-only), `scripts/repro-autopilot-ai-workspace-r49.js` (full chain, `LIVE` flag), `scripts/test-round55-control-room.js` (stage shapes).
