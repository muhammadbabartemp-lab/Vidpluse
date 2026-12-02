# CONTRACT.md — Internal API Contract (Electron main ↔ renderer)

## Voice ID conventions
- TikTok: `tiktok-<tiktokVoiceId>` (routed by `engineOf` prefix `tiktok-`)
- Google Vids: `gvids-<VoiceName>` (e.g. `gvids-Kore`)

## Storage (app.getPath('userData'))
- `tiktok_accounts.json` — `{ accounts: [{ id, label, profileDir, addedAt, active }], activeId }`
- `tiktok_profiles/<id>/` — persistent Chrome user-data-dir per account
- `gvids_accounts.json`, `gvids_profiles/<id>/` — same shape
- Seed: `src/engine/vids_request_template.json` (copied protobuf template), `src/engine/seedTiktokVoices.json` (optional offline cache)

## Module APIs (src/engine, used by main.js)
- `TiktokAccountManager.list() / addAccount() / remove(id) / setActive(id) / getActive() / openStudio() / ensureSession(id)`
  - `addAccount()` spawns real Chrome/Edge with `--user-data-dir=tiktok_profiles/<id>` (same pattern as flowAccountManager.openLoginWindow), polls CDP for ads.tiktok.com login, persists account, emits `tiktok:account-updated`.
  - `openStudio()` opens ads.tiktok.com in the active account's profile with CUSTOMIZED UI injected via CDP (Page.addScriptToEvaluateOnNewDocument + CSS: hide clutter, clean studio look).
  - `ensureSession(id)` relaunches the profile window to refresh expired cookies (auto-renew), returns `{ ok, refreshed }`.
- `TiktokTtsEngine.listVoices()` → `{ ok, voices: [{ voice_id: 'tiktok-...', name, gender: 'male'|'female', locale, country, provider: 'tiktok', provider_name, sample_url? }] }` (BFF assets/list assetType:13 via in-page CDP fetch; 24h disk cache; seed fallback)
- `TiktokTtsEngine.synthesize({ voiceId, text, outputPath, speed? })` → `{ ok, path }` (POST script/voiceover via in-page fetch; chunk long text; on 401 → ensureSession → retry once → else error `cookie-expired`)
- `TiktokTtsEngine.preview({ voiceId })` → `{ ok, path }` (short sample, temp file)
- `GvidsAccountManager.*` — identical shape (login detection on google.com, profiles in gvids_profiles)
- `GvidsTtsEngine.listVoices()` → static 30 Gemini voices `{ voice_id: 'gvids-...', name, gender, locale, provider: 'gvids' }`
- `GvidsTtsEngine.synthesize({ voiceId, text, outputPath, language? })` → `{ ok, path }` (in-page SAPISIDHASH fetch from docs.google.com in the account's profile window; template mutation; on 401/403 → ensureSession → retry once)
- `GvidsTtsEngine.preview({ voiceId })` → `{ ok, path }`

## Session-runner lifecycle (added 2026-11-27, BUG-027)
Both session-based TTS modules export the SAME pair of job-level functions so VoiceEngine can hold one browser for a whole batch:
- `beginSession()` — increments a persistent hold on the active account's hidden runner. Multiple overlapping jobs are counted.
- `endSession()` — releases one hold; when the hold count and all in-flight leases reach zero the runner is closed immediately. No more TTS calls may start after the last `endSession()` of a job.
- Each `synthesize()`/`preview()` still takes its own short lease (`withRunner`); leases alone must NEVER close the runner while a session hold exists. For callers that never use `beginSession()` (preview, catalog probes), an idle grace timer closes the runner after a short quiet period instead of between two calls.
- `VoiceEngine.synthesizeAll()` owns one hold for the full batch whenever the effective voice is `tiktok-*` or `gvids-*`; it releases it in `finally` on success, failure and STOPPED/cancel, and only after ALL workers have stopped. This must not affect Edge/Speechma/HeyGen voices.

## Session-voice batching (added 2026-11-27, BUG-029)
- Only `tiktok-*` and `gvids-*`: `VoiceEngine.concurrencyFor()` defaults to **50** workers (`VIDPULSE_VOICE_CONCURRENCY` may override, clamped to a sane range). Edge/Speechma/HeyGen concurrency and behavior stay exactly as before.
- A failed session-engine scene is retried with the SAME provider up to `VIDPULSE_VOICE_RETRIES` attempts (default 20) with capped exponential backoff; `no-account` fails fast because retries cannot fix it. The Edge/secondary fallback is used only if all session retries are exhausted.
- The 50-worker loop does not delimit a session: one `beginSession()` hold spans all batches inside a `synthesizeAll()` call, so no Chrome restart occurs at a 50-scene boundary.
- A STOPPED/cancel signal stops workers cooperatively; the session hold is released only after all workers have exited so the idle timer cannot close the runner mid-drain.

## Antigravity-first policy (added 2026-11-27, ROUND 5)
- An Antigravity account is "connected" when `AntigravityManager.listAccounts()` returns at least one non-disabled, non-expired account file in `~/.cli-proxy-api`.
- When such an account exists, scene planning and AI image prompt writing must NOT call the cloud AI endpoints (`desktop_plan.php` / `desktop_image_prompts.php`). If Antigravity fails, use the existing LOCAL fallbacks (sentence split / narration-derived prompt) and emit one concise status line. Cloud AI stays available only when no account is connected.
- A 503 response whose body contains `MODEL_CAPACITY_EXHAUSTED` (even if it also says `no auth available`) is `AG_CAPACITY`, not `AG_AUTH`; the model cascade must stop instead of retrying every model. A genuine `AG_AUTH` from a connected account still surfaces "sign in / account needs attention" but does not trigger cloud AI.
- No narration text may be dropped; all fallbacks must produce one scene/narration per source chunk.

## Antigravity proxy restart (ROUND 5)
- `antigravity-proxy-restart` / `preload.antigravityRestartProxy()` → `{ ok, ...status }` — calls `AntigravityManager.restartProxy()`; used once after a newly detected account file during sign-in so the daemon reloads auth. On failure it logs a warning and the existing success flow continues.

## Local-only policy (added 2026-11-27, ROUND 6)
- The desktop build has NO first-party backend connection. There is no update check, no full-installer check, no stats ping, no cloud AI, no cloud sync, no account migration, and no remote trial grant. The legacy website host is BLOCKED in the Electron session layer, the main-process http/https layer, and the renderer fetch shim; the only remaining references to that host are intentional blocklists.
- `config.apiBaseUrl` is the inert string `local://offline`; the `VIDPULSE_API_URL` override is ignored in both dev and packaged builds so no build can be pointed back online.
- `ApiClient` keeps every method name/return shape but performs no network I/O: job authorization/progress/reporting resolve locally with unlimited plan data; AI/cloud/account methods reject with `code: 'LOCAL_ONLY'` so local pipeline fallbacks run.
- `ota/updater.js` is inert: `pickCodeRoot()` always returns the bundled code, and `api().check()` returns a current/local-only status without fetching. No patch is downloaded or applied.
- Renderer `api.js` installs `window.__VP_LOCAL_ONLY__ = true` and a `window.fetch` shim: first-party `api/*.php` URLs are answered from local data (localStorage for history/preferences/settings), legacy-host URLs are refused, all third-party/service URLs pass through unchanged.
- `auth.js resolveUrl()` never emits a legacy-host URL. `pricing` resolves to a local-only hash; static assets resolve to local files.
- Startup opens the Studio directly with a local offline session saved in Electron userData. Master-key activation/check and offline session creation happen through local IPC; no server is contacted. All user edits stay on this PC.

## Local-only IPC channels
| IPC channel | preload method | in | out |
|---|---|---|---|
| `local-license-activate` | `localLicenseActivate(keyCode, deviceId)` | string, string | `{ success, message, token?, user?, lease? }` — HMAC master-key verification only |
| `local-license-check` | `localLicenseCheck(lease, deviceId)` | obj, string | `{ success, valid, message, token?, user?, lease? }` — local-only leases are valid without network |
| `local-offline-session` | `localOfflineSession(deviceId)` | string | `{ token, user, lease }` — unlimited local session, `lease.is_local_offline === true` |

## IPC channels (main.js ipcMain.handle) + preload electronAPI methods
| IPC channel | preload method | in | out |
|---|---|---|---|
| `tiktok-accounts-list` | `tiktokAccountsList()` | – | `{ ok, accounts, activeId }` |
| `tiktok-accounts-add` | `tiktokAddAccount()` | – | `{ ok, id?, error? }` |
| `tiktok-accounts-remove` | `tiktokRemoveAccount(id)` | id | `{ ok }` |
| `tiktok-accounts-set-active` | `tiktokSetActiveAccount(id)` | id | `{ ok }` |
| `tiktok-open-studio` | `tiktokOpenStudio()` | – | `{ ok }` |
| `tiktok-voices` | `tiktokVoices()` | – | `{ ok, voices }` |
| `tiktok-generate` | `tiktokGenerate({voiceId,text,outputPath,speed})` | obj | `{ ok, path?, error?, code? }` |
| `tiktok-preview` | `tiktokPreview({voiceId})` | obj | `{ ok, path? }` |
| `gvids-accounts-list` | `gvidsAccountsList()` | – | same as tiktok list |
| `gvids-accounts-add` | `gvidsAddAccount()` | – | `{ ok, id? }` |
| `gvids-accounts-remove` | `gvidsRemoveAccount(id)` | id | `{ ok }` |
| `gvids-accounts-set-active` | `gvidsSetActiveAccount(id)` | id | `{ ok }` |
| `gvids-open-studio` | `gvidsOpenStudio()` | – | `{ ok }` |
| `gvids-voices` | `gvidsVoices()` | – | `{ ok, voices }` |
| `gvids-generate` | `gvidsGenerate({voiceId,text,outputPath,language})` | obj | `{ ok, path? }` |
| `gvids-preview` | `gvidsPreview({voiceId})` | obj | `{ ok, path? }` |

Events (main → renderer, via webContents.send + preload `on*` unsubscribe pattern like `onFlowAccountUpdated`):
- `tiktok:account-updated` → payload `{ accounts, activeId }`
- `gvids:account-updated` → payload `{ accounts, activeId }`

## Error shape
`{ ok: false, error: string, code?: 'no-account' | 'cookie-expired' | 'session-lost' | 'profile-open-failed' }`

## Frontend voice UI contract
- `Dashboard.PROVIDER_LABELS` gains `tiktok: 'TikTok'`, `gvids: 'Google Vids'`.
- `fetchVoices()` gains IPC branches: `tiktokVoices()` / `gvidsVoices()`; each voice object carries `provider`, so provider tabs/cards/filters render automatically (language select, search, All/Male/Female).
- `playPreview()` handles `tiktok-` / `gvids-` ids via preview IPC (not https sample_url).
- Wizard/`voice_providers` defaults include `tiktok` and `gvids`.
- Tools → Voice Studio reuses the same provider list (ToolsHub.loadVoices / drawVoices include new providers).
- Accounts page (antigravity.js): two new cards BELOW the Model Assignment card — "TikTok Accounts" and "Google Vids Accounts", each: Add Account btn, account rows (active radio, Open Studio btn, Remove), empty state hint, subscribe to `*:account-updated`.

## ROUND 7 — video quality contract (main ↔ renderer ↔ engine)

### Video settings object (the only shape used everywhere)
```js
{ resolution: '1080p' | '720p' | '480p', fps: 30 | 24 | 29.97 | 23.976 | 23, kbps: 200..10000 (integer) }
```
Defaults: `{ resolution: '1080p', fps: 30, kbps: 6000 }` (preserves current 1080p/30 output; 6000 kbps ≈ old CRF 21).
Storage: `app.getPath('userData')/video-settings.json`, written by `src/engine/videoSettings.js`; no server calls. The module MUST also work under plain Node for the harness: `process.env.VIDPULSE_SETTINGS_DIR` overrides the directory, and when Electron's `app` is unavailable it falls back to `config.paths.userData`. The harness sets this env var to a temp folder before requiring the module and never touches real user settings.

### `src/engine/videoSettings.js` exports (Builder A owns the file; B/C/F only require it)
- `defaults()` → fresh copy of the default object.
- `normalize(input)` → validated copy; throws `Error` with `.code` = `invalid-resolution` | `invalid-fps` | `invalid-kbps` and a short user-facing message. Accepts numeric strings for fps/kbps. Rejects non-integer kbps and anything outside 200–10000.
- `load()` → saved settings or defaults; a corrupt/partial file falls back to defaults (never throws to callers).
- `save(input)` → normalizes, writes JSON, returns the normalized settings.
- `resolveDimensions(resolution, aspectRatio)` → `{ width, height }`, both even. 1080p: short edge 1080; 720p: 720; 480p: 480. `16:9` → 1920x1080 / 1280x720 / 854x480; `9:16` → 1080x1920 / 720x1280 / 480x854; `1:1` → 1080x1080 / 720x720 / 480x480. Other `W:H` ratios: scale by short edge, round to even integers.
- `fpsInfo(fps)` → `{ value: number, arg: string }`; args: `30`→`30`, `24`→`24`, `23`→`23`, `29.97`→`30000/1001`, `23.976`→`24000/1001`.
- `withDefaults(payload, settings)` → copy of payload with `videoSettings` set to `settings` when absent/invalid; never mutates its input.

### IPC channels (new)
| IPC channel | preload method | in | out |
|---|---|---|---|
| `video-settings-get` | `videoSettingsGet()` | – | `{ ok: true, settings, defaults }` |
| `video-settings-save` | `videoSettingsSave(settings)` | settings object | `{ ok: true, settings }` or `{ ok: false, error, code }` |
| `jobs-apply-settings` | `applyJobSettings(id, settings)` | id, settings object | `{ ok: true, job, reRenderStarted }` or `{ ok: false, error, code }` |
Existing `jobs-update(id, changes)` now also accepts `changes.videoSettings` (validated); title/folder behaviour unchanged.
`jobs-enqueue(payload)` merges global settings into `payload.videoSettings` when missing.

### Per-item behaviour
- Job summary includes `videoSettings` (the resolved per-job object). `jobQueue.update()` accepts it; `jobQueue.readProject()`/`project.json` also stores `videoSettings`.
- `applyJobSettings`: validate first; update job + project; if status is `completed`, `ready`, `failed` or `error`, start `jobQueue.renderById(id)` in the background (same id, same output file) and return `reRenderStarted: true`; if `queued`/`running`/`paused`, do NOT interrupt — return `reRenderStarted: false` and the stored spec is used by the next render/retry.

### Engine behaviour
- `localPipelineWorker` passes `videoSettings` from its payload/project into `FfmpegRenderer.renderVideo({...})`.
- `FfmpegRenderer` resolves dimensions with `resolveDimensions(resolution, aspectRatio)` and fps with `fpsInfo(fps)`; ALL frame math uses `fpsInfo.value` and ALL `-r` arguments use `fpsInfo.arg`. Caption PlayResX/Y and any hardcoded 1920x1080 in `captionStyle.js` must receive the resolved width/height.
- `HardwareDetector.encoderArgs(encoder, kbps)` returns the existing quality args when `kbps` is null/undefined; with a valid kbps it returns args containing `-b:v <kbps>k` and NO `-crf`, `-cq`, `-qp_i`, `-qp_p`, `-global_quality`, or `-b:v 0` flags (those conflict with fixed bitrate). FfmpegRenderer passes the job kbps for every scene clip and the final join. Audio bitrate stays 192k.
- Missing/invalid `videoSettings` anywhere → use defaults; no crash, no change to old jobs.

### Renderer UI contract
- Sidebar item: `<a class="sidebar-item" href="#" onclick="showView('settings')">` with id/label "Settings"; `showView` gains `settings: 'Settings'` in the title map, the active-link map, and the hash whitelist; `view-settings` pane exists.
- New module `src/app/assets/js/video-settings.js` exposes `window.VideoSettingsUI = { init(), load(), save() }`, loaded via `<script>` with cache-bust query after `desktop-adapter.js`.
- Shared modal classes added to `index.html` and used by per-item menus: `.vp-quality-modal` (backdrop), `.vp-quality-card`, `.vp-quality-field`, `.vp-quality-error`, `.vp-quality-actions`. Buttons use existing `.btn/.btn-primary/.btn-secondary` classes. Icons via `lucide.createIcons()` after injection.
- Per-item menu in `DesktopAdapter.openMore`: add `['sliders-horizontal', 'Change quality…', () => this.openQuality(id), false]` for BOTH `kind === 'video'` and the job branch. `DesktopAdapter.openQuality(id)` renders `.vp-quality-modal`, prefilled from `job.videoSettings` or `videoSettingsGet()` defaults, validates 200–10000 kbps locally, calls `applyJobSettings(id, settings)`, shows the result and refreshes the list on success. Card meta shows `resolution · fps · kbps` when `videoSettings` exists.

### Error shape (shared)
`{ ok: false, error: string, code?: 'invalid-resolution' | 'invalid-fps' | 'invalid-kbps' | 'invalid-id' | 'render-failed' }`. UI must show `error` and send no IPC when its own validation fails.

---

# ROUND 9 CONTRACT — Autopilot Control Room, YouTube Publishing, Stock media

## Global rules
- Every new IPC handler returns `{ ok: true, ... }` on success and `{ ok: false, error: string, code?: string }` on failure. Legacy `media-search`/`media-download` keep their existing `{ success: ... }` shape.
- New modules run in the main process. No first-party VidPulse server calls. Allowed third-party hosts: `api.pexels.com`, `images.pexels.com`, `videos.pexels.com`, `pixabay.com`, `cdn.pixabay.com`, `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com`, `youtube.googleapis.com`, `upload.youtube.com`. No cookies are read or used for stock media.
- Secrets (Pexels key, Pixabay key, YouTube client secret/refresh token) are stored via Electron `safeStorage` in `%APPDATA%/vidpulse-ai-studio/` and never printed/logged. UI receives only booleans/masked previews.
- All writes are atomic (`tmp` + rename) and state files carry `schemaVersion: 1`. Corrupt/missing files load safe defaults without crashing.
- Renderer text from any remote source must be escaped (`window.escapeHtml`) before `innerHTML`.

## Autopilot state shape (single source of truth)
`src/engine/autopilotStore.js` owns `autopilot-state.json` with this shape:
```js
{
  schemaVersion: 1,
  enabled: false,
  parallelism: 3,
  channels: [{
    id, name, url, handle, scope: 'latest30'|'all', transcriptLimit, voice,
    auto: true|false, status: 'idle'|'researching'|'ready'|'error',
    research: [], transcripts: [], selectedTranscripts: [],
    angles: [], niche: null, brand: { name, description, logo, banner },
    children: [], ideas: [], schedule: { timezone, days: [], times: [], videosPerDay },
    prompts: {}, template: {}, metadata: {}, thumbnails: {}, notes: '', createdAt
  }],
  ideas: [{ id, channelId, title, summary, score, status: 'new'|'approved'|'used'|'archived', source, createdAt }],
  jobs: [{ id, channelId, title, status, stage, error, createdAt }],
  run: { status: 'idle'|'running'|'paused'|'stopped', startedAt, finishedAt, progress, logs: [] },
  publishing: { enabled: false, destinations: [], queue: [], calendar: [] },
  history: [], daily: [], prompts: {}, settings: {}, updatedAt
}
```

## Engine APIs (called only by IPC builder)
```js
AutopilotStore.load(); AutopilotStore.save(state); AutopilotStore.defaultState();
AutopilotEngine.getState();
AutopilotEngine.dispatch(action, payload); // async, returns plain object
AutopilotEngine.setEmitter(fn);            // fn(type, payload) injected by IPC builder
AutopilotScheduler.start(); AutopilotScheduler.stop(); AutopilotScheduler.refresh();
```
`dispatch` actions (unknown action → `{ ok:false, code:'unknown-action' }`):
- `settings-update` `{ patch }` → `{ ok, state }`
- `channels-add` `{ source, scope?, transcriptLimit?, voice?, auto? }` → `{ ok, channel, state }`
- `channels-update` `{ id, patch }`; `channels-delete` `{ id }`
- `channels-research` `{ id, force? }` → `{ ok, result, state }`
- `transcripts-select` `{ id, transcriptIds, use? }`
- `angles-suggest` `{ id, kind: 'micro'|'bend'|'same', count? }` → `{ ok, angles, state }`
- `niche-pick` `{ id, angleId, createChild? }` → `{ ok, channel, child?, state }`
- `brand-generate` `{ id, step: 'name'|'description'|'logo'|'banner', count?, styleId? }` → `{ ok, text?, names?, best? }`
- `brand-create` `{ id, draft, howMany?, names?, styleId? }` → `{ ok, channels, state }`
- `ideas-generate` `{ id, count? }` → `{ ok, ideas, state }`
- `ideas-update` `{ id, ideas }`
- `template-save` / `metadata-save` / `thumbnails-save` `{ id, patch }`
- `run-start` `{ channelIds?, settings? }`; `run-control` `{ action: 'pause'|'resume'|'stop' }`
- `run-history` `{ limit? }`; `daily-history` `{ date? }`
- `test-all` `{ id? }` → `{ ok, results: [{ step, ok, message }] }`
- `export-channel` `{ id }` → `{ ok, path }`

Events: main sends `autopilot-event` with `{ type: 'state'|'log'|'run', payload }`. Renderer subscribes with `window.electronAPI.onAutopilotEvent(cb)` returning an unsubscribe function. No 2-second full-state polling; event-driven refresh only.

## YouTube Publishing APIs
`src/engine/youtubePublishEngine.js` exports:
```js
getStatus();
setEmitter(fn);                        // fn(type, payload) injected by IPC builder
saveOAuthClient({ clientJson });       // installed-app OAuth JSON
startOAuth({ destinationId });         // -> { ok, authUrl, state }
completeOAuth({ code, state });        // -> { ok, account }
disconnect({ destinationId });
saveDestination({ destinationId, settings });
testUpload({ jobId, metadata });       // metadata: { title, description, tags, visibility, thumbnailPath }
publish({ jobId, destinationId, scheduledAt?, metadata });
queueAction({ id, action: 'start'|'retry'|'cancel'|'release', patch? });
getQueue();
```
- `getStatus()` → `{ ok, enabled, ready, destinations: [{ id, name, connected, email? }], queueCounts: {...} }`.
- Queue rows: `{ id, jobId, channelId, destinationId, title, metadata, state: 'queued'|'scheduled'|'uploading'|'done'|'failed'|'cancelled', progress, scheduledAt, youtubeUrl, youtubeVideoId, error, createdAt }`.
- `startOAuth` returns Google consent URL; `completeOAuth` exchanges code via `oauth2.googleapis.com/token` and stores refresh token encrypted.
- `publish` and `testUpload` use YouTube Data API v3 resumable upload; `videoPath` comes from existing completed jobs only. Never guess or create paths outside job folders.
- Scheduler checks queued/scheduled items every 30s (cancellable timer), emits `youtube-progress` events with `{ id, state, progress, youtubeUrl?, error? }`.
- Renderer module `window.YouTubePublishUI = { init(), load() }`; DOM root `#view-youtube`, inner IDs prefixed `yt-`.

## Stock media APIs
`src/engine/stockMediaEngine.js` exports:
```js
getKeyStatus();                        // -> { ok, pexels: boolean, pixabay: boolean }
saveKeys({ pexelsKey?, pixabayKey? });  // empty string clears that key; returns status only
search({ query, kind: 'photo'|'video', count?, source?: 'auto'|'pexels'|'pixabay', aspectRatio? });
fetchSceneAssets({ videoId, scenes, source, aspectRatio?, topic? });
download({ url, dest, type: 'image'|'video', filename?, attribution? });
```
- Provider rules (from source scrapers, no cookies):
  - Pexels photos `GET https://api.pexels.com/v1/search` with header `Authorization: <key>` (raw key, not `Bearer`), params `{ query, per_page: count }`; choose `src.large2x || src.original`.
  - Pexels videos `GET https://api.pexels.com/videos/search` with same auth; choose highest `height <= 1080` else smallest; link from `video_files[].link`.
  - Pixabay photos `GET https://pixabay.com/api/` with query `key`, `{ q, image_type: 'photo', per_page: count }`; choose `largeImageURL`.
  - Pixabay videos `GET https://pixabay.com/api/videos/` with query `key`, `{ q, per_page: count }`; choose `videos.large.url || medium.url || small.url`.
  - Ranking: relevance = fraction of query words longer than 2 chars found in title/tags; then larger pixel area. Waterfall `auto`: Pexels first, then Pixabay when a provider is missing, fails, or returns fewer than requested. 6s search timeout, 15s download timeout.
- `search()` items: `{ id, provider: 'pexels'|'pixabay', type: 'image'|'video', url, thumbnail, width, height, duration?, sourcePage, license: 'Pexels License'|'Pixabay License', attribution, query }`.
- `fetchSceneAssets()` returns `[{ scene_number, url, fallback_url?, alternate_urls: [], type: 'image'|'video', search_terms: [], provider, attribution, license }]`; one asset per scene, deterministic cache under `%APPDATA%/vidpulse-ai-studio/stock-cache/`.
- `download()` validates `https` URL and destination inside app roots; writes optional `attribution.json` beside the file; rejects files smaller than 2000 bytes (image) or 10000 bytes (video).
- No provider result caching headers are required; do not hotlink in final renders — download into project/temp folders first.

## IPC channels and preload bridge
| IPC channel | Preload method | Args | Success response |
|---|---|---|---|
| `autopilot-state` | `autopilotState()` | – | `{ ok:true, state }` |
| `autopilot-action` | `autopilotAction(action, payload)` | action, payload | engine dispatch result |
| `youtube-status` | `youtubeStatus()` | – | `{ ok:true, enabled, ready, destinations, queueCounts }` |
| `youtube-oauth-start` | `youtubeOAuthStart(payload)` | `{ destinationId }` | `{ ok, authUrl, state }` |
| `youtube-oauth-complete` | `youtubeOAuthComplete(payload)` | `{ code, state }` | `{ ok, account }` |
| `youtube-save-destination` | `youtubeSaveDestination(payload)` | `{ destinationId, settings }` | `{ ok, destination }` |
| `youtube-disconnect` | `youtubeDisconnect(payload)` | `{ destinationId }` | `{ ok }` |
| `youtube-test-upload` | `youtubeTestUpload(payload)` | `{ jobId, metadata }` | `{ ok, upload }` |
| `youtube-publish` | `youtubePublish(payload)` | `{ jobId, destinationId, scheduledAt?, metadata }` | `{ ok, queueItem }` |
| `youtube-queue-action` | `youtubeQueueAction(payload)` | `{ id, action, patch? }` | `{ ok, queueItem }` |
| `youtube-queue` | `youtubeQueue()` | – | `{ ok, items }` |
| `stock-media-keys-get` | `stockMediaKeysGet()` | – | `{ ok, pexels, pixabay }` |
| `stock-media-keys-save` | `stockMediaKeysSave(payload)` | `{ pexelsKey?, pixabayKey? }` | `{ ok, pexels, pixabay }` |
| `stock-media-search` | `stockMediaSearch(payload)` | search args | `{ ok, items }` |
| `stock-media-fetch-scenes` | `stockMediaFetchScenes(payload)` | fetch args | `{ ok, assets }` |
| `stock-media-download` | `stockMediaDownload(payload)` | download args | `{ ok, path }` |

Existing `media-search` gains: `source === 'stock_images'` → `stockMediaEngine.search({kind:'photo'})`; `source === 'videos'` → `kind:'video'`; return `{ success:true, items }` using the stock item shape. Existing `web`/`web_images` branch is unchanged.

Events: `onAutopilotEvent(cb)`, `onYoutubeProgress(cb)` both return unsubscribe functions.

## Renderer DOM contract
- Sidebar exact inline handlers: `onclick="showView('autopilot')"` (upper, directly after Create Video) and `onclick="showView('youtube')"` (directly before Settings).
- `showView()` title map adds `autopilot: 'Autopilot Control Room'`, `youtube: 'YouTube Publishing'`; active-link map and hash whitelist add both names; load hooks call `AutopilotUI.load()` / `YouTubePublishUI.load()`.
- Panes: `#view-autopilot`, `#view-youtube`; inner IDs use `ap-` / `yt-` prefixes because `showView()` hides every nested `id^="view-"`.
- Autopilot section tabs (exact labels): Research, Transcripts, Niche choice, Script template, Video ideas, Metadata, Thumbnail Template, Channel creation, Jobs, Publishing, Run history, Daily history, Settings.
- Reuse existing classes: `.card`, `.card-header`, `.data-table`, `.form-input`, `.form-select`, `.btn`, `.modal-overlay`, `.modal`, `.hidden`, `.sidebar-item`, `.badge`, `window.Toast`; icons via `lucide.createIcons()`.

## Out of scope
- Cookie-based Google Vids Picker (`Brain/vids_media`, `vidsStock`/`vidsImages`/`vidsGifs`), Google image-generation changes, Web Images logic, dead source-app panel functions (`apPanelsHtml`), 2-second polling, and any first-party server endpoint.

## ROUND 11 — Autopilot "Add Variety" contract (2026-11-28)

Both renderer and engine change in this round. NO new IPC channel, NO new preload method, NO .exe build.

### Transport (unchanged)
- Renderer calls `window.electronAPI.autopilotAction(action, payload)` and adopts `res.state`.
- `window.electronAPI.onAutopilotEvent(cb)` delivers `{ type: 'state', ... }`. Event-driven only — no polling.
- Engine dispatch lives in `src/engine/autopilotEngine.js dispatch()`; unknown action returns `{ ok:false, error:'unknown-action' }`.

### New actions (all through autopilotAction)
| action | payload | success | error codes |
|---|---|---|---|
| `variety-add` | `{ source, sources?, scope:'latest30'|'all', transcriptLimit:1..20, videosToStudy:1..500, voiceMode:'automatic'|'manual', voiceGender:'man'|'woman', voiceId?, visualMode, testMode:bool, avatar:bool, uniqueVoice:bool }` | `{ ok:true, state, added, skipped }` | `invalid-source`, `duplicate-source`, `invalid-payload` |
| `variety-update` | `{ id, patch:{ ...any per-channel field... } }` | `{ ok:true, state }` | `not-found`, `invalid-payload` |
| `variety-bulk` | `{ operation:'assign-unique-voices'|'test-mode-all'|'select-all'|'clear-all'|'delete-selected'|'restore'|'clear-work-with', ids?:string[], value?, slots?:string[] }` | `{ ok:true, state, count }` | `unknown-operation`, `invalid-payload` |
| `variety-delete` | `{ ids:string[] }` | `{ ok:true, state, count, problems:[] }` | `invalid-payload` |
| `variety-restore` | `{ slots:string[] }` | `{ ok:true, state, count }` | `not-found` |

- `variety-add` with `sources:[...]` = "Add many": dedupe casefolded, report `added/skipped`. "Import channel" accepts JSON text/paste; unsupported ZIP must return `invalid-payload` (never fake success).
- `assign-unique-voices` picks distinct voice IDs from `src/speechma_voices.json` (583 entries, gender `Male`/`Female`), preserving each channel's `voiceGender`; deterministic and deduped.
- `test-mode-all`: selected ids get `testMode:value`, unselected get `false`.
- `delete-selected` moves deleted channels to a recycle list inside autopilot state (`deletedAt`, `recycleSlot`) so Restore works; never delete files outside userData.
- Every bulk action is ONE dispatch, not a renderer loop.

### Per-channel fields (src/engine/autopilotStore.js defaultChannel)
`videosToStudy:number=30`, `transcriptLimit:number=3`, `voiceMode:'automatic'|'manual'='automatic'`, `voiceGender:'man'|'woman'='man'`, `voiceId:string=''`, `visualMode:string='inherit'`, `testMode:bool=false`, `avatar:bool=false`, `selected:bool=true`, `deletedAt:string|null=null`, `recycleSlot:string|null=null`, `videosPerDay:number=1` (only if absent).
- Reuse existing fields (`selected`, `voice`, `auto`, `videos_per_day` if present) — never duplicate them.
- DO NOT bump `SCHEMA_VERSION` (currently 1): `load()` returns `defaultState()` and WIPES saved data on mismatch. Add all new fields to `defaultChannel()` so `normalize()` keeps them.
- `VIDPULSE_SETTINGS_DIR` override must keep working.

### Visual mode values
`inherit`, `flow_vids_yt`, `perchance_yt_vids`, `flow_yt_vids`, `flow_vids`, `flow`, `perchance`, `vids`, `youtube_clips`.

### Renderer DOM contract
- `window.AP2.variety = { render(state, helpers) -> HTML string, bind(root, helpers) }`.
- Tab key `'variety'` must be FIRST in `KEYS` (`autopilot-v2.js:11-14`); first button `data-ap2-tab="variety"`; panel `#ap2-panel-variety`; body `#ap2-body-variety`; script tag loaded BEFORE `autopilot-v2.js`.
- Existing 13 tabs stay present and renumber 1..13 → 2..14. Header/hero, status strip and banner elements are removed; tab bar moves to top of `#ap2-root`.
- Modules use `helpers` only (helpers.toast is an OBJECT). No direct bridge calls, no polling, no inline `onclick`.

### Exact required labels
Tab `1. Add Variety`; form `Add a YouTube channel`, `Channel URL, @handle, or channel ID`, `Videos to study`, `Transcripts to download`; buttons `Add channel`, `Add many`, `Import channel`, `Assign unique voices`, `Test mode all channels`; bulk bar `Select all`, `Clear all`, `Clear work with`, `Delete selected`, `Restore`; table headers `Channel name`, `Voice`, `Voice gender`, `Videos`, `Visual mode`, `Test mode`, `Avatar`.

## ROUND 12 CONTRACT — Add Variety visual redesign (UI-only; 2026-11-28)

Frozen: no new IPC, no preload method, no engine action, no state field, no tab/shell edit, no `.exe`. Only `ap-variety.js` markup/bind and the Add Variety CSS section may change. The 5 existing `variety-*` engine actions and all payload shapes stay byte-compatible.

### DOM selectors that MUST remain (harness compatibility)
- Module: `window.AP2.variety = { render, bind }`; root `.ap-variety-panel`; form card `.ap-variety-form-card`; table `table.data-table.ap-variety-table` with the exact 7 `<th>` labels above; body rows `.ap-variety-table tbody tr`; selection input `[data-ap2-action="variety-row-select"]`; name span `.ap-variety-name`; count badge `.ap-variety-count-badge`; empty state `.ap-variety-empty`; error `.ap-variety-error`.
- Field IDs: `ap2-var-source`, `ap2-var-scope`, `ap2-var-limit`, `ap2-var-count`, `ap2-var-voicemode`, `ap2-var-gender`, `ap2-var-visual`, `ap2-var-avatar`, `ap2-var-unique`, `ap2-var-many`, `ap2-var-import`, `ap2-var-file`.
- Button actions (exact): `variety-add`, `variety-add-many`, `variety-import`, `variety-assign-voices`, `variety-test-all`, `variety-select-all`, `variety-clear-all`, `variety-clear-work-with`, `variety-delete-selected`, `variety-restore`, `variety-row-testmode`, `variety-row-avatar`, `variety-delete`; row-field/row-select actions keep `data-id` / `data-field`.
- Test/Avatar toggle buttons must keep literal text `On` / `Off` (Electron QA reads `textContent.trim()`); table selection uses `data-id` on the row controls; draft field events stay on `data-ap2-action="variety-field"` with `input`/`change` capture.
- One optional local action: `variety-focus-source` focuses the channel URL input; it MUST NOT call `helpers.action` or any bridge method.

### Visual class contract (new, scoped under #ap2-root)
Builders may add `av-*` classes for presentation only: `av-page`, `av-header`, `av-title`, `av-subtitle`, `av-grid`, `av-card`, `av-card-head`, `av-card-title`, `av-card-subtitle`, `av-field`, `av-field-label`, `av-input`, `av-select`, `av-switch`, `av-btn`, `av-btn-primary`, `av-btn-tonal`, `av-btn-text`, `av-advanced`, `av-toolbar`, `av-table-wrap`, `av-row`, `av-empty`, `av-snackbar`. Every new selector must use existing `--ap2-*` / `--font-*` tokens; no hardcoded hex, no dark-only background, no remote font/icon asset. Icons must be inline SVG or existing `lucide` markup and must not change action handling.

### Behaviour contract
- All mutations still go through `helpers.action(...)` exactly once per bulk operation; no polling, no direct bridge calls, no inline `onclick`.
- Draft values still live in module-scoped `ui.draft` so a core re-render cannot lose them; toggling Test/Avatar continues to read the visible On/Off text and dispatch `variety-update`.
- Layout: desktop two-column (compose form + quick actions/settings), single column below 900px; table horizontally scrollable at narrow widths with no page-level horizontal overflow; 14 tabs remain discoverable (ROUND 11 BUG-212 override stays at the end of the CSS file).
- States: loading, empty, error and busy are visibly distinct; keyboard focus rings must remain visible.

---

## ROUND 17 — Anti-detect browser local contract (frozen before build)

### Scope
Pure addition: one sidebar item, one view, one scoped stylesheet, one renderer module, one engine module, one browser-window preload, and additive IPC in `main.js` / `preload.js`. No existing channel, view, engine behaviour or network guard is changed. No first-party network call. The browser window may reach `http(s)` sites chosen by the user, except the blocked legacy VidPulse host.

### Storage
- Config: `<userData>/antidetect.json` = `{ schemaVersion: 1, root: "<absolute path>" }`.
- Default root: `<userData>/anti-detect-browser`. `antidetect-storage:pick` uses `dialog.showOpenDialog({properties:['openDirectory','createDirectory']})`; on change, existing profiles are copied to the new root before it is persisted. No data is deleted when changing folders.
- Per profile: `<root>/profiles/<id>/profile.json`, `fingerprint.json`, `proxy.json`, `browser-data/`, `extensions/`. Deleted profiles move to `<root>/_trash/<id>-<timestamp>/`, never `fs.rmSync` in v1.
- `browser-data/` is an Electron `session.fromPath(absolutePath, {cache:true})` path, so cookies, localStorage, IndexedDB and cache stay under the user-chosen root.
- Every JSON write uses tmp → rename → one `.bak`. Unknown future `schemaVersion` fails with code `E_SCHEMA_UNKNOWN`; corrupt JSON falls back to `.bak` once, then `E_PROFILE_CORRUPT`.
- All paths are realpath-validated to stay inside the active root before read/write/delete/open. Reject symlinks that escape the root.

### Data shapes
```js
// profile.json
{ schemaVersion: 1, id: "adp_<timestamp>_<hex>", name: "Amazon Store A",
  note: "", tags: [], createdAt: "2026-11-29T...", lastUsedAt: null,
  status: "closed", template: "windows11", locale: "en-US", timezone: "America/New_York" }
// status vocabulary: 'closed' | 'opening' (transient) | 'open' (live window).
// 'running' is read-only compatibility: summaries set running:true only while
// a window is actually tracked in memory. On init a stale persisted
// 'opening'/'open'/'running' is swept to 'closed' (lastUsedAt is preserved).

// fingerprint.json — ported from the external project's deterministic model
{ schemaVersion: 1, fingerprintVersion: 1, template: "windows11", seed: 832194,
  ua: { os: "Windows NT 10.0; Win64; x64", platform: "Win32", platformVersion: "15.0.0" },
  language: { tag: "en-US", languages: ["en-US", "en"], source: "user" },
  timezone: { iana: "America/New_York", source: "user" },
  geolocation: { latitude: null, longitude: null, accuracyM: null, permission: "ask" },
  screen: { width: 1920, height: 1080, mode: "custom" },
  hardware: { concurrency: 8, deviceMemoryGb: 8 },
  webgl: { vendor: "...", renderer: "...", imageNoise: true },
  noise: { canvasSeed, audioSeed, clientRectsSeed, webglSeed },
  mediaDevices: { mode: "masked", audioinput: 2, videoinput: 1, audiooutput: 3 },
  webrtc: { mode: "protected" }, fonts: ["Arial", ...], dnt: false,
  speechVoicesMasked: true, portScan: { protect: true, allow: [] } }

// proxy.json
{ schemaVersion: 1, enabled: false, type: "http", host: "", port: 0,
  username: "", password: "", usernameEncrypted: null, passwordEncrypted: null, check: null }
```
Proxy v1 supports HTTP/HTTPS/SOCKS5. Credentials are accepted only in the main process, encrypted with Electron `safeStorage` (DPAPI on Windows), and stored as base64 ciphertext. Plaintext `username`/`password` fields are always empty. The renderer receives only `hasCredentials` and a masked username; secrets are never returned, logged, or placed in a browser window. If `safeStorage` is unavailable, supplying credentials fails with `E_NO_SAFE_STORAGE`. A WebShare-style `.txt` proxy list (`host:port:user:pass`) can be imported; only host, port, type and a masked username are shown in the UI. Cookie values are never written to `profile.json` or logs.

### Editable profile settings
`profile.json` may additionally contain `identitySeed`, `country`, `city`, `languageMode` (`auto`|`manual`), `timezoneMode` (`auto`|`manual`). `fingerprint.json` may additionally contain flat `cpuThreads`, `ramGb`, `gpuVendor`, `gpuRenderer`, `screenWidth`, `screenHeight`, `cameraNoiseSeed`, `audioNoiseSeed`, `clientRectsSeed`, `webglNoiseSeed`, `cameraCount`, `micCount`, `speakerCount`, `country`, `city`, `webrtcMode`, `latitude`, `longitude`. Each profile receives a unique uint32 identity seed. GPU vendor/renderer values must be one of the real, coherent ANGLE/D3D11 pairs in the engine's `GPU_TABLE`; mismatched pairs are rejected. The four identity fields may also be supplied to `antidetect-profile-create`; they are validated with the same rules as updates, and `country`/`city` are reflected into `fingerprint.json`.

### IPC channels (all `invoke`, kebab-case, allowlisted in preload)
| Channel | Request | Response |
|---|---|---|
| `antidetect-state` | – | `{ok:true, root, defaultRoot, profiles:[ProfileSummary]}` |
| `antidetect-storage-pick` | `{copyExisting:true}` | `{ok:true, root, copied}` or `{ok:true, canceled:true}` |
| `antidetect-storage-reveal` | – | `{ok:true}` opens the root in Explorer |
| `antidetect-profile-create` | `{name, note, template, locale, timezone, seed?, proxy?, country?, city?, languageMode?, timezoneMode?}` | `{ok:true, profile:ProfileSummary}` |
| `antidetect-profile-detail` | `{id}` | `{ok:true, root, profileDir, profile, fingerprint, proxy:{enabled,type,host,port,hasCredentials,usernameMasked,check}}` |
| `antidetect-profile-update` | `{id, ...settings, proxy?, proxyFileToken?, proxyFileIndex?}` | `{ok:true, profile:ProfileSummary}` |
| `antidetect-profile-clone` | `{id, name?}` | `{ok:true, profile:ProfileSummary}` |
| `antidetect-proxy-file-pick` | – | `{ok:true, token, entries:[{index,type,host,port,usernameMasked}]}` or `{ok:true,canceled:true}` |
| `antidetect-profile-remove` | `{id}` | `{ok:true, trashedTo}` |
| `antidetect-profile-open` | `{id, url}` or `{id, action:"focus"\|"close"}` | open: `{ok:true, windowId}`; focus: `{ok:true, windowId, focused:true}` or `{ok:false, code:"E_NOT_OPEN"}`; close: `{ok:true, closed:boolean}` |
| `antidetect-profile-extensions` | `{id}` | `{ok:true, path}` opens folder in Explorer |
| `antidetect-cookies-export` | `{id, format:"json"\|"netscape"}` | `{ok:true, content, filename}` |
| `antidetect-cookies-import` | `{id}` opens a native file picker | `{ok:true, imported, skipped}` or `{ok:true, canceled:true}` |
| `antidetect-profile-event` | main→renderer push | `{type:"opening"\|"opened"\|"closed"\|"error", profileId, message?}` |

`ProfileSummary = {id, name, note, template, locale, timezone, identitySeed, country, city, languageMode, timezoneMode, proxyEnabled, proxyHost, proxyPort, status, extensionCount, createdAt, lastUsedAt}`.
Deleted profiles remain recoverable on disk under `<root>/_trash/`; no restore IPC or UI is exposed in v1, and the UI does not promise an in-app restore action.

### Error shape
All failures return `{ok:false, code, message}`; `code` is one of `E_INVALID_INPUT`, `E_NOT_FOUND`, `E_PROFILE_CORRUPT`, `E_SCHEMA_UNKNOWN`, `E_PATH_ESCAPE`, `E_NO_SAFE_STORAGE`, `E_PARSE_FAILED`, `E_OPEN_FAILED`, `E_INTERNAL`. Renderer shows the `message` in an inline error banner and a toast; never logs cookie values or proxy credentials.

### Browser-window contract
- One chrome shell `BrowserWindow` per open profile (1280x820, `show:true`, `skipTaskbar:false`, `autoHideMenuBar:true`, menu bar hidden, app icon). It loads the local `src/app/assets/antidetect-browser.html` (toolbar + tab strip) through `src/engine/antidetectChromePreload.js`. The real page lives in a `BrowserView` positioned below the 84px chrome toolbar; its `webPreferences: {nodeIntegration:false, contextIsolation:false, sandbox:false, webSecurity:true, preload: src/engine/antidetectPreload.js, additionalArguments:['--antidetect-profile=<base64 JSON>'], session: session.fromPath(...)}`. `contextIsolation:false` is confined to that view so the document-start fingerprint preload can patch the main world; no `electronAPI` or Node bridge is exposed there.
- On Windows, `win.setAppDetails({ appId: 'com.vidpulse.antidetect.profile.<profileId>', appIconPath, appIconIndex:0 })` gives every profile its own Windows AppUserModelID, so each window gets its own taskbar button instead of grouping with the studio. `setSkipTaskbar(false)` is always used.
- Before load: validate URL with `/^https?:\/\//i`, block the legacy VidPulse host, call `session.setProxy` from `proxy.json`, load unpacked extensions from `extensions/`, set UA/locale and `webRTCIPHandlingPolicy = 'disable_non_proxied_udp'`, deny new windows, and keep navigation inside http(s) plus the same legacy-host block. Guards are attached to every tab view's `webContents` (`will-navigate`, `will-frame-navigate`, `will-redirect`, `did-redirect-navigation`) with the same block policy; only the active tab's view is attached, and switching tabs detaches/attaches views.
- The fingerprint preload is a self-contained IIFE: idempotent, per-field `try/catch`, patches only navigator/language/timezone/screen/hardware/WebGL/canvas noise fields; no network calls. Known limits (Web Workers, TLS/JA3) are stated in the UI help text.
- `windowId` is tracked in memory only; when closed, profile status returns to `closed` (`running:false`) and a push event is emitted. A stale close event cannot overwrite a newer window's state.
- Two chrome UI channels are deliberately **not** `antidetect-*`, leaving the frozen thirteen-channel boundary intact: `ad-chrome-command` (renderer→main `invoke`, validated against the windowId registry; actions `navigate`, `back`, `forward`, `reload`, `new-tab`, `close-tab`, `select-tab`, `focus-profile`, `close-profile`) and `ad-chrome-state` (main→shell push with active tab url/title/loading/error, tabs and windowId). `src/engine/antidetectChromePreload.js` exposes only `window.adBrowserChrome = {send, onState, getBootstrap}`; it has no fetch, no Node and no credentials. Proxy credentials stay encrypted with `safeStorage` in `proxy.json`; the chrome shell receives only host, port and type, and never username or password.

### Local-only automation (opt-in)
- A normal launch exposes **no** remote debugging port and no CDP endpoint. The only way to enable one is the environment variable `VIDPULSE_ANTIDETECT_DEBUG_PORT`, which must be a decimal integer from 1024 to 65535. If it is absent or invalid, `main.js` appends no debugging switches.
- When enabled, `main.js` appends `--remote-debugging-port=<port>` and `--remote-debugging-address=127.0.0.1`, binding the endpoint to loopback only (never `0.0.0.0`). No first-party network call is made, and no new IPC channel or preload method is added — the thirteen-channel boundary is unchanged.
- Workflow: start the app with `VIDPULSE_ANTIDETECT_DEBUG_PORT=<port>` set, then attach from Playwright with `chromium.connectOverCDP('http://127.0.0.1:<port>')`. The same port is reported as a safe, secret-free descriptor in `antidetect-state`: `automation: {cdpEnabled: boolean, cdpPort: number|null, cdpUrl: string|null}`.
- HTTP/HTTPS proxy credentials are supplied through the app-level `login` event because Electron's `proxyRules` cannot carry userinfo. The engine registers `http=<host>:<port>;https=<host>:<port>` so HTTPS navigation uses the same HTTP proxy. Authenticated SOCKS5 credentials are stored encrypted and protocol-level reachability is verified externally, but Chromium/Electron does not emit a proxy-auth event for SOCKS5 CONNECT; a profile switched to SOCKS5 may fail to browse until Electron supports that challenge.

### Frontend contract
- `#view-antidetect` contains `#antidetect-root`; sidebar item is `<a class="sidebar-item" href="#" onclick="showView('antidetect')">` placed after Help and before Log Out.
- `showView` additions: `titleLabels.antidetect = 'Anti-detect browser'`, short title `Browser`, `links.antidetect = "showView('antidetect')"`, hash whitelist entry, and `if (name === 'antidetect' && window.AntiDetectUI) AntiDetectUI.load();`.
- Renderer module exposes `window.AntiDetectUI = {init, load, render}` and calls only `window.electronAPI.antidetect*` methods. It never imports Node modules and never reads profile files directly.
- Scoped CSS lives in `src/app/assets/css/antidetect.css` using existing theme tokens; classes are prefixed `ad-`. No gradients, neon glows, mixed icon sets, heavy shadow + border, or text below 14px. Mobile actions are at least 44px tall.

### Acceptance
- A user can change the storage folder, create a profile, open it to an internet URL, import and export cookies in both JSON and Netscape formats, add an extension folder, edit every profile setting, clone a profile, import a WebShare proxy list, and delete a profile recoverably with confirmation.
- Each profile has a unique seed. Inline name editing selects the whole name on first click. The overflow menu appears on row hover (always visible on touch widths), and the Edit action opens all settings. The Open browser dialog defaults to an IP-check URL and offers direct **Check my IP** and **DNS leak test** presets.
- Existing harnesses remain green; new static and real-Electron harnesses prove the 13-channel IPC contract, secure credential handling, unique seeds, real GPU pairs, and the 375/768/1440 empty and populated states.

## ROUND 22 — Image Generator batch IPC (additive; frozen before build)

This section covers **only new channels** for the Tools Hub Image Generator. The existing `ai-image-generate` single-prompt channel, every other channel, and all stored data are unchanged. Both sides build against this contract.

### Preload bridge (renderer -> main)
```js
window.electronAPI.aiImageGenerateBatch(args)            // invoke('ai-image-generate-batch', args)
window.electronAPI.onAiImageBatchProgress(cb)            // on('ai-image-batch-progress', (_e, data) => cb(data)); returns unsubscribe
```

### Request: `ai-image-generate-batch`
```js
{
  prompts: string[],              // required, non-empty after trim; each sliced to 1200 chars (same rule as single-prompt IPC)
  aspectRatio: '16:9'|'9:16'|'1:1', // optional, default '16:9' (same values as Create Video)
  style: string                   // optional, default '' (same image-preset style string used by FlowImageEngine)
}
```
No `workDir` is accepted from the renderer. Main always writes to `path.join(config.paths.output, 'Images')` and creates it recursively. No cookies, tokens, or credentials cross this boundary.

### Success response
```js
{
  ok: true,
  outputDir: string,                        // absolute path for the folder button
  items: [
    { index: number,                        // 0-based, same order as the submitted prompts
      prompt: string,                       // trimmed prompt as sent
      path?: string,                        // absolute PNG path when generated
      error?: string }                      // only when this prompt failed
  ]
}
```
`items.length === prompts.length` always. A prompt with `error` is a partial failure, not a top-level failure; the renderer must show both successes and failures.

### Error response
```js
{ ok: false, code?: string, message: string }
```
Standard codes from `FlowImageEngine`: `flow_cookies_needed` / `signed_out` (user must connect Google Flow), `STOPPED`, `HALTED`. The renderer shows `message` verbatim in an inline error banner with a secondary **Connect Google Flow** action that calls `showView('antigravity')`. Validation of an empty prompt list returns `{ ok:false, code:'empty_prompts', message:'Add at least one visual prompt.' }`.

### Progress event: `ai-image-batch-progress`
```js
{ done: number, total: number, message: string, index?: number, path?: string, error?: string }
```
Emitted from main while `FlowImageEngine.generate()` runs, with `onProgress(done,total,msg)` forwarding engine progress and `onImageReady(key,path)` emitting `{index,path}` for a finished image. **Amendment (BUG-332):** `error` is not emitted on the progress stream; per-image failures are delivered only in the final `items[i].error` of the success response. Consumers must not rely on a progress event for errors. The renderer must unsubscribe after settle (success or error) and must not start a second batch while one is running.

### Engine reuse (non-negotiable)
Main calls `FlowImageEngine.generate(items, { aspectRatio, style, onProgress })` with `items = prompts.map((p,i) => ({ key: i, prompt: p, outPath: path.join(outputDir, 'image_' + (i+1) + '_' + Date.now()) }))`. Results are mapped back by `key`. This is the exact engine invoked by Create Video → Visuals & Motion → AI images.

### Renderer-owned names (used by markup and module, both builders)
- View: `#view-image-generator`, title label `Image Generator`, tool id `image`.
- IDs: `#ig-prompts`, `#ig-count`, `#ig-ratio` (buttons with `data-ratio`), `#ig-generate`, `#ig-progress`, `#ig-bar`, `#ig-msg`, `#ig-status`, `#ig-results`, `#ig-error`, `#ig-retry`, `#ig-open-folder`.
- Global: `window.ImageGeneratorTool = { open(), generate() }`; `window.ToolsHub.open('image')` delegates to it.
- All generated DOM uses the `ig-*` class prefix.

## ROUND 23 — target contract (frozen 2026-11-29, after trace)

### Shot templates (auto, not manual)
- UI shows **catalogue count** (`window.SHOT_TEMPLATES.templates.length`, currently 2050), a single enable switch, and preview-only cards. No `Use`/`Selected`/`Apply templates` action.
- Channel storage: `channel.template.shotTemplatesEnabled` (boolean; default false). Old `channel.template.shotTemplates` choices are kept as data but never used for selection.
- Create Video payload: `shot_templates_enabled: boolean`, `shot_direction: string`. When enabled, renderer computes `shot_direction` from the catalogue itself; when disabled it sends `''`.
- `desktop-adapter.js` MUST copy both keys; this is BUG-401.
- Pipeline (`localPipelineWorker.js`): for every scene, resolve one template per catalogue category using deterministic scene-text scoring (ported from `templates.ts pickForScene`). `null` selection = auto. Store on each scene:
  - `scene.template_ids` — `{ [categoryId]: templateId }`
  - `scene.shot_direction` — `Category: Name · …` for that scene
  - `scene.motion` — mapped ffmpeg mode from camera_motion (only when camera templates are on; `scene.motion` still wins over the project setting)
  - `scene.film_look` — base id from film_looks, applied as a restrained ffmpeg colour filter
- `project.json` retains `shotDirection` summary plus `shotTemplatesEnabled`.

### Visual sources
- Allowed values: `web`, `stock_images`, `videos`, `ai_images`. `ai_videos` remains in Create Video but is NOT stored as an Autopilot visual mode.
- Channel field `visualMode` is a comma-separated string, e.g. `web,stock_images`; `inherit` remains valid and means Create Video default (`web`).
- Old legacy values map: `youtube_clips|flow_vids_yt|flow_vids|flow_yt_vids|perchance_yt_vids|youtube|yt_*` → `web`; `flow|flow_vids|ai_videos` → `ai_images`; unknown → `web`.
- Create Video continues to use `image_source` comma string; `openCreateVideo()` sets all matching cards active.

### Presenter avatar
- Create Video presenter (script mode) payload: `avatar: { path, loop:true, layout, name, windowed:true, introSeconds:4, repeatSeconds:40, enabled:true }`.
- Own-avatar-video mode keeps `windowed:false` because that clip supplies the narration and runs in step with it.
- Reference timing: overlay video only, audio muted, 0:00–0:04 then every 40 s; longer source clips are trimmed to the first 4 s.
- Channel-level storage: `channel.avatarPath`, `channel.avatarOn` (boolean), `channel.avatarName`. Upload uses new additive IPC `avatar-save-channel({ id, path })` → `{ ok:true, path }`; main copies the clip into `<userData>/avatars/channel_<id>_<timestamp><ext>` and never sends secrets.
- `openCreateVideo()` applies a saved channel avatar as `AvatarPicker` custom choice when `avatarOn && avatarPath`.

### Long-form pacing
- UI appears only when effective duration > 25 minutes; source of truth is max(explicit length, script word count / 150 WPM, JSON scene estimate).
- Payload keys: `long_form_pacing_enabled: boolean`, `long_form_threshold_minutes: 25`, `long_form_visuals_per_minute: 4`.
- Pipeline after pacing/scene split: merge scenes whose estimated start is ≥ 1500 s so no more than 4 visuals/minute (≈15 s per visual); narration text is concatenated, never dropped.
- Stock videos are excluded for scenes at/after minute 25. `web`, `stock_images`, and `ai_images` remain valid. If only `videos` is selected, UI blocks generation with a clear message; unattended runs fall back to `web` and log one warning.
- ROUND 28B: `#long-form-badge` is a `button` with `aria-pressed`; clicking it toggles `#long-form-pacing-enabled`, writes `vidpulse_long_form_pacing_enabled` to localStorage, updates the recap and is read by both `generateVideo()` and `desktop-adapter.js`.

### Lock independence (ROUND 28B)
- `visual_style_lock:false` clears the style string but never clears `character_lock`.
- `character_lock:false` leaves prompts unchanged and passes `character:null` to Flow; `#ccToggle` stays OFF.
- `character_lock:true` prepends the character description and attaches the reference portrait through Flow's `#ccToggle` + Character 01 file input, regardless of the style switch.
- `visual_style_lock:true` applies the preset via Flow's style UI and a `Visual direction:` prompt line, regardless of the character switch.
- Flow uploads use the Runtime `objectId` directly because the app runs in an isolated blob iframe where `DOM.querySelector` cannot resolve the input.

### Compatibility
- No existing handler, stored field, or payload key is removed. Old manual template choices remain readable but are not applied. Old single visual modes are normalized. Old projects without new keys behave exactly as before.

## ROUND 24 — keyless visual source contract

### Provider preferences (new)
- IPC `visual-provider-prefs-get` → `{ ok:true, bing:boolean, google:boolean }`; default `{bing:true, google:false}`.
- IPC `visual-provider-prefs-save` payload `{bing:boolean, google:boolean}` → same shape. At least one provider may be off; both off is allowed and must produce a visible "No web image provider selected" state, never a silent empty result.
- Stored in `<userData>/visual-provider-prefs.json`; atomic write; no secrets.

### Search (existing channels, new implementations)
- `media-search` payload `{query, source:'web'|'stock_images'|'videos', aspectRatio?, page?}` → `{ success:boolean, items:[...], warning? }`.
- `stock-media-search` / `stock-media-fetch-scenes` keep `{ok, items|assets}` shapes. No key fields in any request or response.
- Normalized item: `{url, thumb, type:'image'|'video', width?, height?, title, domain?, provider, source_page?, duration? }`. `url` is a plain https URL downloadable without cookies or tokens.
- Web images: enabled providers run in parallel; results dedup by URL and ranked by title/aspect ratio; Bing and Google Images can both be on.
- Stock images: Wikimedia Commons API → NASA fallback. Stock videos: Wikimedia Commons video files → Archive.org fallback. Failures are per-provider warnings, never a thrown error that kills the UI.

### Removed
- `stock-media-keys-get` / `stock-media-keys-save` IPC and the Settings key card. Existing key files are ignored and never read; deletion is not required and no user data is destroyed.

### Autopilot
- Canonical source values are exactly the Create Video five: `web,stock_images,videos,ai_images,ai_videos` (comma list allowed).
- Legacy/inherit values normalize on read to `web`; no “inherit” or `flow_*` option is rendered. `channel.visualMode` stays the stored field name for old data.

### Round 24 verification notes
- Google Images is attempted as a plain HTTPS HTML request. If Google serves a JS/challenge page, `searchWeb` falls back to Wikimedia Commons / NASA, marks the result `degraded:true`, and returns a visible warning. It never claims the fallback results came from Google.
- Both web providers off returns `{ok:false, code:'no-web-provider'}` with user-facing text and zero network calls.
- `media-search` returns `{success, items, warning?, providers?}`; `stock-media-search`/`fetch-scenes` retain `{ok, items|assets}`; no key field exists in any request or response.
- `normalizeVisualMode('inherit'|legacy)` now returns `web`; `ai_videos` is canonical. Old stored channels remain readable.

## ROUND 25 — New Tab page + in-browser Extensions manager (additive, 2026-11-29)

**Frozen boundary remains unconditional:** exactly 13 `antidetect-*` `ipcMain.handle`
channels, no `antidetect-profile-close`/`restore`/`launch` channels, the canonical
15 engine exports are unchanged, and `preload.js` is untouched. Everything below
uses only the two non-antidetect channels `ad-chrome-command` (already documented)
and the new `ad-extension-command`, plus the main→renderer pushes `ad-chrome-state`
and `ad-extension-state`. No new engine export is added; `setExtensionDispatcher(fn)`
is a hook on the existing `chromeHooks` object passed to `antidetectEngine.init()`.

### New Tab page
- Local page shipped by the UI builder: `src/app/assets/antidetect-newtab.html`
  (with `assets/css/antidetect-newtab.css` and `assets/js/antidetect-newtab.js`).
- `ad-chrome-command` action `new-tab` creates a `BrowserView` on the profile
  session, sets `tab.title = 'New tab'` and loads the page with the canonical
  `file://` URL built from `path.join(__dirname, '..', 'app', 'assets', 'antidetect-newtab.html')`.
  If the file is absent, the tab falls back to `about:blank`.
- The local-only navigation guard is extended for profile sessions ONLY: it
  allows that exact new-tab file URL plus `.css`/`.js` assets under `src/app/assets/`.
  All other `file://` URLs, non-http URLs and the legacy VidPulse host stay blocked.
- State `tab.url` stays `'about:blank'` while the local page is loaded, so the
  address bar stays empty; the `file://` path is never exposed in chrome state.

### Extensions manager window
- `ad-chrome-command` action `manage-extensions` → engine calls
  `chromeHooks.openExtensionManager(spec)` and returns `{ ok: true }`.
  `spec = { windowId, profileId, profileName, extensionRoot }`; `windowId` is the
  owner chrome window. The engine remembers that mapping in memory so the
  internal dispatcher can resolve the profile from the manager's windowId.
- `createExtensionManagerWindow(spec)` (main) opens a ~760x620 BrowserWindow,
  title `Extensions — <profileName>`, `show:true`, `skipTaskbar:false`, loading
  `src/app/assets/antidetect-extensions.html` through
  `src/engine/antidetectExtensionPreload.js` with `contextIsolation:true`,
  `sandbox:true` and `additionalArguments: ['--ad-extension-window=<windowId>']`.
  A registry keyed by the owner windowId validates IPC and is cleaned on `closed`;
  requesting a second manager for the same profile focuses the existing window.
- `src/engine/antidetectExtensionPreload.js` exposes only
  `window.adExtensionManager = { send(action, payload), onState(cb), getWindowId() }`.
  `send` invokes `ad-extension-command`; `onState` subscribes to `ad-extension-state`
  and returns an unsubscribe function. No fetch, no Node, no secrets.

### IPC channels (new, both non-antidetect)
| Channel | Direction | Request / payload | Response |
|---|---|---|---|
| `ad-extension-command` | renderer → main `invoke` | `{ windowId, action, payload }` | engine dispatcher result |
| `ad-extension-state` | main → manager `webContents.send` | `{ windowId, extensions, root }` | – (push) |

`ad-extension-command` validates `windowId` against the extension-manager registry
before delegating to the engine's internal `dispatchExtensionCommand(windowId, action, payload)`.
After any successful command that returns a list (`list`, `add`, `remove`) main pushes
the refreshed list on `ad-extension-state`.

### Extension actions (engine-internal, not exported)
- Loaded extensions are tracked in an in-memory `Map` keyed by profileId; each
  entry holds the Electron extension `id`, the absolute directory and the profileId.
  `openProfile` records every successful `ses.loadExtension()` result there.
- `list` → reads `<root>/profiles/<id>/extensions/*/manifest.json` and returns
  `{ ok:true, extensions:[{ id, name, version, path, loaded }], root }`. `id` is the
  tracked Electron id when loaded, otherwise a deterministic directory hash.
  Only `name` and `version` are read from the manifest — never credentials.
- `add` → `payload.path` must exist, be a real directory (not a symlink), contain
  `manifest.json`, and be outside the app bundle (`__dirname/../..`,
  `process.resourcesPath`, `process.execPath` dir). It is copied recursively into
  `<profile>/extensions/<safe-dir-name>` (symlinks are never followed/copied;
  `fs.cpSync({recursive:true,dereference:false,filter})` or `copyTree` fallback),
  then `await ses.loadExtension(dest)`; the returned id is recorded. A failed load
  removes the copied directory. Fail-closed safe messages only.
- `remove` → `payload.id` or `payload.path`. The target must pass realpath
  containment inside the profile extensions dir (`assertSafeChild` + `isWithin`);
  `ses.removeExtension(id)` is called when tracked, then `fs.rmSync(force,recursive)`
  removes the directory only if it is under that dir. Tracking is updated and the
  refreshed list is returned.
- `manage-extensions` reaches the engine through the existing `ad-chrome-command`
  channel; no new `antidetect-*` channel is introduced.



## ROUND 27 — provider and lock contract
- `visual-provider-prefs.json` schemaVersion 2: `{ bing, google, web:{bing,google}, stock_images:{gvids,commons,nasa}, stock_videos:{gvids,commons,archive} }`. Legacy v1 `{bing,google}` is migrated in memory; no file is rewritten on read.
- `media-search` and `stock-media-search` return `{ success, items, warning?, providers[] }`. A failed provider is a warning plus an alternative provider, never a silent empty success.
- Character lock payload: `{ visual_style_lock:boolean, character_lock:boolean, character_prompt:string, character_image_path:string }`. `character_image_path` is an app-owned absolute path; the renderer never receives account secrets.
- Flow auto-start condition: `await FlowImageEngine.status(true)` reports `connected`. If false, the manual Start Rendering fallback remains.

## ROUND 29 — queue overlap, Groq captions, GPU and key contract
### Queue overlap
- `jobQueue` keeps `running` as the render/primary lane and `preparing` as one secondary preparation lane. `kick()` fills the render slot first; while the running job is `task:'render'` and has reached `stage:'encoding_scenes'` (or later render stage), one queued `task:'prepare'` job may start in `preparing`. No second preparation lane while a preparation is already active.
- The overlapping job keeps the same `status:'running'`, `task:'prepare'`, normal progress/stage events and `jobs-update` event shape. Completion moves it to `ready` exactly as before; stop/cancel/resume/pause work on both lanes, and persisted `jobs.json` recovers both on restart.

### Groq captions
- New `src/engine/groqCaptionEngine.js` exports `transcribeWords(audioPath, { apiKey, lang, onProgress })` → `[{ word, start, end }]` seconds. Endpoint `POST https://api.groq.com/openai/v1/audio/transcriptions`; model `whisper-large-v3`; `response_format:'verbose_json'`; `timestamp_granularities:['word']`; timeout 45s per request; 24MB upload cap; >1h audio split into 48kbps mono chunks with at most 4 parallel workers, offsets merged; one retry with 2s backoff.
- `SttAligner` tries Groq first only when a saved key exists; any failure (network, auth, timeout, empty words) falls back to the existing bundled whisper.cpp path. The key is entered once through the dedicated save IPC below; it is never placed in a job payload, renderer DOM/state, or log line.
- IPC: `groq-key-status` → `{ ok:true, configured:boolean, masked:string|null }`; `groq-key-save` accepts `{ apiKey:string }` or `{ clear:true }` → `{ ok, configured, masked, error? }`. Key is encrypted at rest with Electron `safeStorage`; renderer receives only masked status.
- `src/engine/groqKeyStore.js` exports `getKey()` → string|null, `isConfigured()` → boolean, `status()` → `{configured,masked}`, `saveKey(value)` where `value` is a string or `null` to clear. It is main-process only; `SttAligner` lazy-requires it and never passes the key across IPC. `preload.js` exposes `groqKeyStatus()` and `groqKeySave(payload)` mapping to the two channels above.

### GPU / CPU policy and display
- `videoSettings` gains `gpuEnabled:boolean` (default true). Derived policy: `gpuEnabled && workingHardwareEncoder` → hardware encoder preferred with no artificial throttle and x264 threads `max(2, floor(cores/2))`; otherwise libx264 with full available threads. If GPU is on but no hardware encoder works, UI says "GPU unavailable"; the 50% CPU cap applies only when a GPU encoder is actually used, so this fallback uses full CPU threads and rendering still succeeds.
- `src/utils/hardware.js` exports a pure `hardwarePolicy(settings, info)` → `{ gpuEnabled, hasGpu, useGpu, statusLabel, cpuThreads }`, where `info` is the object from `getSystemInfo` (`availableEncoders`, `cores`). `statusLabel` is exactly `GPU on`, `GPU off` or `GPU unavailable`. `ffmpegRenderer.js` consumes this helper so the UI and render path cannot disagree.
- Top bar element `#gpu-status-pill` and job-card element `.vp-job-gpu` show one of `GPU on`, `GPU off`, `GPU unavailable`. Values come from `video-settings-get` plus `get-system-info.availableEncoders`; older jobs without a stored setting use the global setting.

### UI copy and IDs
- Settings → Visual sources: the entire card is removed by explicit user request — no heading, provider summary, status copy or no-key chip in Settings. Provider on/off controls remain in Create Video step 3.
- Video Quality: heading scoped smaller (14px/600 rather than the shared 16px card title) without changing control IDs, save handler or card-height harness targets.
- Connect Accounts: Groq card owns `#groq-api-key-input` (password), `#groq-key-save`, `#groq-key-status`, `#groq-key-clear`; it is the only place the key is entered. All existing account IDs and handlers remain unchanged.

## ROUND 29C — exact download contract
- Web Images: Bing results are downloaded through the allow-listed Bing image proxy; the publisher URL stays in `sourceUrl` metadata. Google Images uses the keyless Picker/HTML path. Both providers can run in parallel and both may be off.
- Stock Images: requested counts in the proof are 4 Google Vids + 4 Wikimedia Commons + 4 NASA files per scene search. Stock Videos: 2 Google Vids + 2 Wikimedia Commons + 2 Archive.org short clips.
- Commons search order: MediaWiki API on `en.wikipedia.org` → `api.wikimedia.org` gateway → legacy `commons.wikimedia.org` → bundled verified Commons CDN index. The last step sets a visible warning; it never claims the bundled files came from a live query.
- Commons video URLs must be playable media, not JPG thumbnails. The engine derives `.480p.vp9.webm` transcodes and probes them before returning them.
- Archive URLs must pass a ranged GET probe; candidates are sorted smallest-first and video downloads use a 60-second cap while images use 30 seconds.
- Every returned item remains an https URL with no key, cookie or sign-in requirement. Downloads re-check the final URL after redirects and write attribution metadata.
- `qa-round29-live-downloads.js` is the canonical proof: 8/8 provider jobs and 26/26 real files, with magic-byte validation and per-provider evidence.

## ROUND 31 — output aspect-ratio contract
- The three supported frames are exactly `16:9`, `9:16` and `1:1`. Every other value normalizes to `16:9` at the IPC boundary.
- `16:9` is strict: an item is returned only when its real dimensions are within 6% of 16:9, or an unknown-size image passes a ranged JPEG/PNG/GIF/WebP byte probe. Non-matching items are skipped with a visible warning; provider pools are over-fetched so exact scene counts can still fill.
- `9:16` and `1:1` stay permissive because short-form/square output is produced by scaling/cropping the source in the renderer.
- Google Vids video results carry `aspect_ratio_guaranteed` because the Picker video tab applies its own 16:9 gate. Google Vids image results choose a size matching the requested frame.
- Bing downloads keep `sourceUrl`, use a frame-sized proxy URL, and qualify against the unsized natural thumbnail in `probe_url`.
- Autopilot persists `aspectRatio` on the channel, restores the matching Create Video ratio button/hidden input/Dashboard state, and the desktop job payload carries the same `aspect_ratio` used during media search.

## ROUND 32 — installed-app OAuth client contract
- New IPC channel `youtube-save-client`, preload method `youtubeSaveClient(payload)`, payload `{ clientJson: string }`, response `{ ok:true, configured:true }` or `{ ok:false, error, code }`. Engine errors remain `invalid-client-json`, `invalid-redirect-uri`, `no-safe-storage`, or `storage-failed`. No secret is returned to the renderer.
- Storage is unchanged: `<storageDir>/youtube-oauth-client.enc`, encrypted with Electron `safeStorage`. `storageDir()` honors `VIDPULSE_YOUTUBE_DIR` / `VIDPULSE_SETTINGS_DIR` in harnesses, otherwise Electron userData. No file is copied from another install or profile.
- `youtubeStatus().enabled === true` means a valid client is configured in THIS app's storage root. The Connect Accounts flow checks this before opening the sign-in modal.
- Connect Accounts behavior: if a client is configured, "Add Gmail" keeps the existing one-click `youtubeOAuthStart({ destinationId })` path. If not, it shows an installed-app OAuth client JSON field in `#ag-ytc-modal`; saving calls `youtubeSaveClient`, then starts sign-in. A save failure stays in the modal with the exact engine error and does not start OAuth.
- For backward compatibility, `youtubeOAuthStart({ destinationId, clientJson })` still saves an inline JSON through `saveOAuthClient()` when a build lacks the dedicated save-client channel. This remains an additive fallback, not a second source of truth.
- Existing account/channel IDs, `youtube-oauth-complete`, token storage, channel registry and upload contracts are unchanged.

## ROUND 34 — one asset from every keyless provider
- The live proof downloads exactly one uncached asset from each of eight source/provider pairs: Web Images Bing, Web Images Google Images, Stock Images Google Vids, Stock Images Wikimedia Commons, Stock Images NASA, HD Stock Videos Google Vids, HD Stock Videos Wikimedia Commons, and HD Stock Videos Archive.org.
- A job passes only when the search result is live (`cached:false`), the selected item's `provider` matches the requested source, the download succeeds, and the bytes match a real image/video magic signature.
- Google Images Picker results are labeled `Google Images`; Google Vids Stock remains a separate stock source. A Picker video is marked `aspect_ratio_guaranteed` only when an actual 16:9 size tuple was found.
- HTTP 429 on a Wikimedia download retries with bounded backoff and switches between the allow-listed `thumb.wikimedia.org` and `upload.wikimedia.org` CDN hosts. Redirect targets are still re-checked against the allow-list.
- A passing subset run of the older exact-count harness must not overwrite canonical `evidence.json`; only the full eight-job plan may do so.
- Evidence root: `screenshots/after/round32-one-from-all/`, with `evidence.json` and one saved asset per provider under `files/`.

## ROUND 33 — network-only Gmail connection (supersedes ROUND 32 UX)
- New IPC channel `ytc-network-connect`, preload method `ytcNetworkConnect()` with no arguments, response `{ ok:true, email, name, destinationId, connected:true }` or `{ ok:false, error, code }`. No OAuth client JSON and no user-supplied YouTube Data API key.
- `youtubeChannelManager.connectNetworkAccount()` opens one visible Electron sign-in window at `https://accounts.google.com/ServiceLogin?service=youtube&continue=https://www.youtube.com/` in a dedicated persistent partition, waits for the operator to finish and close it, then reads domain-filtered YouTube cookies from that same partition. ROUND 35 changed the continue target from Studio to `www.youtube.com` because Studio immediately opens the channel-creation prompt for accounts without a channel. Connect Gmail is connect-only.
- Required cookies are `SID` plus `SAPISID` or `__Secure-3PAPISID`. Cookies are stored only in encrypted `ytc-sessions.enc`; no cookie value is returned to the renderer or written to logs.
- Gmail identity is discovered with an HTTPS POST to `https://www.youtube.com/youtubei/v1/account/account_menu`, using the Innertube key and client version parsed from the live `www.youtube.com` page (`ytcfg.set()` blocks). This is YouTube's own web-client key, not a Google Cloud API key.
- The discovered email/name are upserted into `ytc-channels.json` with `authMode:'network'`, a stable `gmail-<hash>` destinationId, empty/default channel data and an updated timestamp. Existing OAuth records keep their IDs and are untouched.
- `ytcAccounts()` returns OAuth destinations plus network registry accounts, de-duplicated by normalized email. `resolveDestination(email)` prefers an OAuth destination with that email, then a network registry account, then the previous fallback.
- Connect Accounts UI: the only Gmail action is “Connect Gmail”. Clicking it calls `ytcNetworkConnect()`, shows progress feedback, refreshes the account card, and shows an error toast on failure. The OAuth client JSON modal and authorization-code modal are removed from this entry point.
- Channel operations for a network account use the existing encrypted session + first-party YouTube Innertube path (`bootstrap()` / `innertube()`), never Playwright, cookie-file import, first-party VidPulse calls or a user API key. ROUND 35 superseded the earlier "uploads out of scope" note with explicit network-only upload (see below).
- The shared interactive partition `persist:ytc-network-connect` is cleared before each sign-in so the account chooser is shown and a stale login cannot silently add the previous Gmail again. `connectNetworkAccount()` has a single in-flight guard; a second call returns `connect-in-progress`.
- New IPC channel `ytc-network-disconnect`, preload method `ytcNetworkDisconnect(payload)`, payload `{ destinationId?, email? }`, response `{ ok:true, destinationId, email, connected:false }`. It removes the network registry row, encrypted session and shared partition data only for that Gmail. The Connect Accounts disconnect button uses this path for `authMode:'network'` and keeps the OAuth path unchanged.
- Network account rows display the badge `Connected`; OAuth rows keep `OAuth connected`.
- Network sessions are namespaced with `networkSessionKey(email)` (`network:<sessionKey(email)>`). Network connect, account listing, channel info, `bootstrap()` and disconnect use that namespace; the legacy `sessionKey(email)` row used by `ytcSessionConnect()`, `getCreationForm()` and `createChannel()` is never overwritten or deleted by the network flow.
- `disconnectNetworkAccount()` refuses an explicit non-network `destinationId` with `not-network-account`, resolves email matches only among `authMode:'network'` rows, and treats the stored network row's email as authoritative over a mismatched caller email. OAuth registry rows and creator sessions survive network disconnect.
- Superseded ROUND 32 harnesses assert the network-only UX: `test-youtube-oauth-client.js` 13/0 and `qa-youtube-oauth-client.js` 18/0 prove no client-JSON/code-modal hooks or save-client/OAuth-start calls, while `test-youtube-network-connect.js` 17/0 proves session namespacing and disconnect isolation.


## ROUND 35 — network-only channel actions (create / upload / info)
- Connect Gmail must be **connect-only**: the visible sign-in continues to `https://www.youtube.com/`, never `https://studio.youtube.com/`. No channel-creation prompt or second "creator session" window may appear during Connect Gmail. All channel actions reuse `networkSessionKey(email)`; the legacy `sessionKey(email)` remains only for pre-existing OAuth-era rows.
- New IPC channel `ytc-network-create-channels`, preload method `ytcNetworkCreateChannels(payload)`, payload `{ items: [{ destinationId, email, name, handle }] }`, response `{ ok:true, created, failed, results:[{ ok, email, name, handle, channel?, error?, errorType? }] }`. Each item uses `channel/get_channel_creation_form`, `channel_edit/validate_channel_handle` (with YouTube suggestions / random fallback) and `channel/create_channel`. A quota/feature-gate failure stops the batch; other failures do not discard already-created channels.
- Identity tags now match the live web dialog from the reference implementation: `IDENTITY_FOR_ALL_CHANNEL_CREATION_NAME_TAG_CUSTOM`, `IDENTITY_FOR_ALL_CHANNEL_CREATION_HANDLE_TAG_CUSTOM`, `IDENTITY_FOR_ALL_CHANNEL_CREATION_AVATAR_TAG_GOOGLE_DEFAULT_MONOGRAM`.
- New IPC channel `ytc-network-upload`, preload method `ytcNetworkUpload(payload)`, payload `{ destinationId, email, videoPath, channelId, title, privacy, description }`, response `{ ok:true, videoId, upload, warning? }`. `videoPath` comes from the existing native `selectVideoFile()` dialog; no path is guessed or fetched remotely.
- Upload chain is first-party YouTube only: resumable `POST https://upload.youtube.com/upload/studio?authuser=0` (`X-Goog-Upload-Protocol: resumable`, `Command: start`, safe filename `video.mp4`) → `POST <X-Goog-Upload-URL>` (`Command: upload, finalize`, streamed local file) → `POST https://studio.youtube.com/youtubei/v1/upload/createvideo` → `POST .../video_manager/metadata_update`. The returned session URL must be HTTPS on `upload.youtube.com`; anything else is rejected before bytes are sent. Privacy values are `PRIVATE`, `UNLISTED`, `PUBLIC`.
- `ALLOWED_HOSTS` is `www.youtube.com`, `studio.youtube.com`, `upload.youtube.com`. No Google API host, no first-party VidPulse host, no cookie-file import and no Playwright. Channel info adds `creator/get_creator_channels`, `channel_edit/get_channel_page_settings`, `creator/list_creator_videos` and public `browse`, all over the same network session; failures degrade to warnings and never become fake zero values.
- YouTube Channels UI shows network-only tabs and labels: `Info network`, `Upload network`, `Create network`. Create supports one or more rows (select Gmail, name, optional handle) and calls `ytcNetworkCreateChannels` once with all rows. Upload uses `selectVideoFile()` plus a channel picked from channel info. Info renders YouTube-derived channels, description, videos and visibility. Left sidebar YouTube Channels item carries a live saved-Gmail count badge.

### ROUND 37 addendum — bundled random names and network handle check
- `src/app/assets/js/american-names.data.js` is a bundled, offline data file containing 250 written American full names (male and female first names). It is loaded by `src/app/index.html` before `youtube-channels.js`, so it is present in the packaged `.exe`. No API, network fetch or generated-on-demand combination is used to pick a name.
- Create-channel rows offer: a `Random` button per row that picks one name from the bundled 250-name pool, `Fill all with random names`, and a freely editable custom name field. Each row also offers a `Check` button that calls `ytcCreationForm` then `ytcValidateHandle` through the saved Gmail network session (`bootstrapForNetworkAccount`) and fills a YouTube-suggested available handle. Manual handles remain editable.
- Final creation still validates every chosen handle again on the network before `channel/create_channel`, so a stale suggestion can never be sent as an unchecked handle.

### ROUND 41 addendum — live creation token contract
- `channel/get_channel_creation_form` returns a one-time `channelCreationToken` of up to ~1.8 KB; the engine must preserve up to 8000 characters. Truncating it causes YouTube to answer `400 INVALID_ARGUMENT Request contains an invalid argument.`
- For one batch item, form retrieval, handle validation and create must reuse one bootstrapped YouTube session/context. Creation calls use the reference's first-party YouTube header shape (`x-youtube-client-name: 1`, current client version, `VISITOR_DATA`, `SESSION_INDEX`, SAPISID hash and origin/referer) without Studio delegation headers.

### ROUND 42 addendum — network upload contract
- `networkUploadVideo()` must follow the reference order: advisory `upload/get_upload_video_form` for `frontendUploadId`, resumable start on `upload.youtube.com/upload/studio` carrying `video.fileInformation.lengthInBytes/name`, binary finalize with `X-Goog-Upload-Command: upload, finalize`, then `studio.youtube.com/youtubei/v1/upload/createvideo` with title and `privacy.newPrivacy` already in `initialMetadata`.
- The MP4 filename belongs only in the JSON body, never in an HTTP header, because Unicode filenames such as the supplied emoji filename cause `ERR_INVALID_CHAR` in Node.
- If `createvideo` returns `webResponseContextExtensionData.challenge`, the engine must return code `auth-challenge` with Studio reauth/reconnect instructions; it must not report a generic missing video id.

### ROUND 39 contract — motion profile registry and motion policy
- New shared module `src/app/assets/js/motion-profiles.js` (UMD: `module.exports` in Node, `window.MotionProfiles` in the browser). It is the single source of truth for: `MOTIONS` (the 18 existing values with their exact UI labels/icons/hints plus `promptCue`, `searchHint`, `intensity`), `RENDER_MODES` (the ffmpeg-supported mode list), `policy(payload)`, `normalize(value)`, `promptCue(id)`, `searchHint(id)`, `modeOf(id)`, `constrain(ids, opts)`. Rendering modes must stay a subset of the `ffmpegRenderer.js:509-526` switch; no new mode may be introduced in this round.
- `policy(payload)` returns `{ source, templateEnabled, aiEnabled }`:
  - `templateEnabled = payload.shot_templates_enabled === true` (legacy jobs without the key: false).
  - `aiEnabled = payload.ai_motion_enabled === true` (default false, opt-in).
  - `source = templateEnabled ? 'template' : aiEnabled ? 'ai' : 'manual'`.
  This rule is authoritative for UI and backend; the UI may mirror it for display but must not recompute a different precedence.
- New payload key `ai_motion_enabled` (boolean, default false) from `#ai-motion-enabled`. Both `dashboard.js generateVideo()` and `src/app/js/desktop-adapter.js` must include it. All other existing payload keys keep their names and types.
- Scene fields written by `ShotTemplateEngine.resolveScenes`: existing `template_ids`, `shot_direction`, `motion`, `film_look`, plus new `motion_source` (`'template' | 'ai' | 'manual'`) and `motion_cue` (short English string). All are additive and optional; old jobs without them still render via `scene.motion || animationEffect`.
- Planner JSON may add an optional `motion` field (one of the registry ids). Unknown values are discarded, never passed to ffmpeg. When `ai_motion_enabled` is false the field is ignored entirely.
- AI image prompt writer adds a per-scene `Motion: <label> — <cue>` line only when a resolved scene motion/cue exists; the cue is composition language (headroom, framing, subject placement), never a new style tag. Niche style lock and character lock keep their existing precedence.
- Web/stock retry path: `attachStockMedia()` may append `searchHint(motion)` to a scene's query **only on retry rounds**, never to the primary `search_terms`, and must restore the original terms afterwards.
- Logging: resolution emits one concise `console.log` per job with counts by `motion_source`, and a `console.warn` when a template catalogue or motion id is invalid. No secret or credential is logged.
- No IPC channel, database field, endpoint shape, or dependency changes.

### ROUND 40 contract — YouTube Data API key + Autopilot A–Z run
Secrets: the YouTube Data API key is entered only in Connect Accounts. The main process stores it encrypted at rest with `safeStorage` in `<userData>/youtube-data-key.enc`; renderer reads receive only `{ configured, masked }` where `masked` shows at most the last four characters. No key value is written to a ledger, source file, log, job payload, `project.json`, screenshot or test fixture.

IPC channels (all responses are plain objects with `ok`):
- `yt-data-key-status` → `{ ok, configured, masked, error? }`.
- `yt-data-key-save({ apiKey } | { clear: true })` → `{ ok, configured, masked, error? }`; rejects non-string / empty / >300-char values with `code:'invalid-key'`.
- `yt-data-key-test()` → `{ ok, status:'ok'|'missing'|'auth'|'quota'|'network'|'error', error?, channel? }`; calls Google with the stored key and returns only non-secret channel identity.
- `yt-data-channel-lookup({ source })` → `{ ok, channel:{ id, title, handle, description, subscribers, videoCount, thumbnail, publishedAt }, error?, code? }`; `source` may be a full `@handle` URL, `@handle`, or `UC...` id. No key is returned.
- Preload mirrors: `ytDataKeyStatus`, `ytDataKeySave`, `ytDataKeyTest`, `ytDataChannelLookup`.

Autopilot payload extensions, all additive:
- `testMode` (boolean, default false) on a channel; when true, `run-start` produces one real job with `video_length:30`, `image_source:'web'`, `web_image_providers:['bing','google_images']`, `noStockFallback:true`, and a 30-second script.
- `webProviders` (`string[]`) on a channel; only `bing` and `google_images` are accepted for this run.
- `image_source:'web'` plus `web_image_providers` restricts `KeylessMediaEngine.searchWeb()` to those providers and disables the stock fallback when `noStockFallback:true`. Provider identity is recorded on each scene and in `project.json`.
- `run-start` calls an injected `jobQueue.enqueue()` bridge once per queued job and returns `{ ok, jobs, realJobs:[{ jobId, autopilotJobId }], state }`. If the bridge is absent it returns `code:'render-bridge-missing'` and never claims a video was created.
- Quality report for each run: `{ idea, script, metadata, thumbnail }` with `passed:boolean`, `score:0..100`, `issues:string[]`. Stored on the Autopilot job and rendered in the run panel.

Thumbnail contract: the pipeline asks Google Flow through the existing account manager for one 1280x720 thumbnail image when a Flow account is active. The result is saved under the job output directory and recorded as `thumbnail_path` in `project.json`. If no Flow account is active, the pipeline extracts a frame from the rendered MP4, marks `thumbnail_source:'rendered-frame'`, and surfaces a clear warning; it never fabricates a Flow thumbnail.

## ROUND 38 contract — recover and rename
- `ytc-network-recover` / `ytcNetworkRecover()` with no arguments returns `{ok:true,email,name,destinationId,connected:true}` or `{ok:false,error,code:'no-saved-session'}`; it never opens a sign-in window and never contacts a non-YouTube host.
- `ytc-rename-account` / `ytcRenameAccount({destinationId,name})` with `name` 1..80 chars returns `{ok:true,destinationId,name,email}` or `{ok:false,error,code}`; only `authMode:'network'` rows can be renamed.
- Network disconnect keeps the saved registry row with `connected:false`; channels/uploads/name survive.

- Account/session `ytc-event` notifications refresh both Connect Accounts and YouTube Channels without navigation. A saved network Gmail remains listed with `connected:false` after disconnect.

## ROUND 40 contract addendum — reviewer fixes
- `normalizeWebProviders()` treats `[value]` entries literally; an explicit `['google_images']` remains `['google_images']`. Only `bing` and `google_images` are valid; an empty/invalid list falls back to both in that order.
- `run-start` returns `partialError:string|null`. When a queue rejects a job, only jobs that were actually enqueued are returned in `jobs`/`realJobs`; `state.settings.runChannelIds` contains only channels with a queued job. A total bridge failure still returns `code:'render-bridge-missing'` before any state mutation.
- The pre-render Autopilot job's `quality.thumbnail` is `{score:null,status:'pending',issues:[...]}`. The worker's `project.json` `qualityReport.quality` is the authoritative final report with `passed`, numeric `score` and `issues`.
- Live render evidence reads job logs from `l.text` (the `JobQueue.log()` field) and asserts a thumbnail fallback warning whenever `thumbnail_source !== 'flow'`.
- UI evidence includes scrolled, on-screen captures of the Accounts key card and Autopilot Run defaults at 768px and 375px, plus a square-checkbox assertion at 375px.

## ROUND 43 contract — competitor-informed thumbnail workflow
- `youtubeDataApi.listRecentVideos(source, key, limit)` returns `{ok, channel, videos:[{id,title,publishedAt,thumbnail}]}` from `search.list`; it never returns the key and never logs request config.
- A thumbnail template is derived from the competitor contact sheet and title formula (`named figure + downfall — What happened to family?`), then combined with a video-idea summary into a single Flow prompt. Prompt quality is scored `/100` on specificity, style match, subject grounding, actionability and reference use.
- `FlowImageEngine.generate()` accepts `opts.character = { label, prompt, imagePath, instruction }` for a general visual reference, not only a face portrait. The harness proves the image was attached (`fileCount:1`).
- Autopilot test-mode payload may carry `thumbnail_template`, `thumbnail_prompt` and `thumbnail_reference`; the worker uses them for the final Flow thumbnail and falls back to the generic prompt when absent.
- The optimizer loop scores ideas, script and metadata against the competitor formula plus `autopilotQuality`; every gate must reach 100/100 before the loop exits.

## ROUND 45 contract — one-click Autopilot Research/Start
### Actions
- `autopilotAction('research-start', payload)` — runs the whole chain for an existing channel. Payload: `{ id: string, force?: boolean }`. Response: `{ ok:true, channel, stages:[{key,label,status,detail}], state }` or `{ ok:false, code, message }`.
- `autopilotAction('channel-research-start', payload)` — creates a new channel from a URL and immediately runs the same chain. Payload: `{ source, transcriptLimit?, videosToStudy?, scope?, testMode?, webProviders?, visualMode?, aspectRatio?, force? }`. Response: same as `research-start` plus `created:true`.
- Both actions are awaited end-to-end and persist state once at the end. They must not emit a state event per stage; stage progress is returned in `stages` and written to `channel.automation`.

### Stage order and required outputs
1. `research` — existing `channels-research` logic; `channel.research[0]` must contain titles/topics.
2. `script_template` — `channel.template.prompt` with only recognized placeholders `{topic}`, `{audience}`, `{hook}`, `{cta}`; four recognized, zero unknown.
3. `video_ideas` — six ideas with competitor formula; each idea `{id, channelId, title, summary, score, status, source}`; score must be numeric.
4. `metadata` — `channel.metadata = {title, description, tags, audience, quality}`.
5. `thumbnail_template` — `channel.thumbnails = {promptInstructions, headline, subline, style, referencePath, quality}` and `channel.thumbnailTemplate`, `channel.thumbnailPrompt`, `channel.thumbnailReference`.
6. `channel_creation` — local best-effort child draft under `channel.children`; no live YouTube channel is created without user-visible sign-in.
7. `saved` — final `state.channels` entry; UI Saved channels list must show it.

### State shape
- New persisted channel fields: `automation: {status:'idle'|'running'|'complete'|'failed', stages:[...], updatedAt, error}` and `stageStatus` map. Both must be added to `autopilotStore.defaultChannel()`.
- `SCHEMA_VERSION` remains `1`; no migration that would wipe existing user state.
- Existing action contracts (`channels-add`, `channels-research`, `ideas-generate`, `template-save`, `metadata-save`, `thumbnails-save`, `run-start`) remain unchanged.

### UI contract
- Analyze button in `ap-home.js` calls `channel-research-start` once; it does not call the seven-step chain itself.
- Saved-channel card gets a `Start` button that calls `research-start` with that channel id.
- UI state uses the existing `helpers.action()` path and one `_renderAll()` per completed action.

### Evidence contract
- Static harness asserts both actions exist, stage order, persisted fields, recognized placeholders, and no raw secret.
- Electron/CDP harness captures before/after screenshots at 1440/768/375, URL entry, running state, each completed stage list, Saved channels visibility, ideas at 100/100, metadata, script template, thumbnail prompt, and zero console errors.
- No claim of success without persisted state and screenshots; no `.exe`; no reference workspace modification.

## ROUND 46 contract — true second-channel run
- Scope: run the ROUND 45 one-click chain twice in the SAME isolated Electron profile, first `https://www.youtube.com/@afterthecrown-j6q`, then `https://www.youtube.com/@alex_lastclimb/`. No live YouTube channel, sign-in, API key or `.exe` is created.
- `syncGlobalIdeas()` keys channel-owned ideas by `channelId + ':' + id`; unowned/legacy ideas keep plain-id dedup. Re-running `research-start` for either channel must not duplicate or drop the other channel's ideas.
- `home-analyze-open` clears stale `ui.draft.source`, `ui.success` and `ui.error` so the second channel's Analyze form starts clean.
- The ROUND 46 Electron harness drives real Analyze and saved-card Start gestures for both channels, asserts two saved channels coexist, each has six ideas with its own `channelId`, global `state.ideas` contains both channels' ideas, second-channel Start succeeds, and first-channel artifacts remain intact.
- Evidence is written to `screenshots/after/round46-second-channel/evidence.json` with before/after screenshots at 1440/768/375, both detail views, zero console errors and zero fallbacks.

## ROUND 55 contract — reference-parity Control Room + live Analyze stages
### Frozen stage contract
- `channel-research-start` and `research-start` keep their ROUND 45/46 request/response shapes. They remain single awaited actions with one final persist; no renderer-side polling and no per-stage re-render.
- During the awaited action the engine emits `autopilot-event` messages on the existing bridge with this shape:
  `{ type:'stage', actionId:string|null, channelId:string, stage:string, status:'running'|'complete'|'failed', label:string, detail:string, completed:number, total:number, at:ISO8601, error:{code,message,retryable}|null }`.
- Stage keys, order and labels are canonical:
  1. `research` — `Researching channel`
  2. `transcripts` — `Preparing transcripts`
  3. `script_template` — `Generating script template`
  4. `video_ideas` — `Generating video ideas`
  5. `metadata` — `Generating metadata`
  6. `thumbnail_template` — `Building thumbnail template`
  7. `channel_creation` — `Preparing channel draft`
  8. `saved` — `Saving workspace`
- Every stage emits `running` with `completed:0`, then `complete` with `completed:total`, or `failed` with `completed:0` and a typed error. Progress never decreases. A failed stage stops the chain and the final action response returns `{ok:false, code, message, stage, retryable}`.
- `channel.automation` and `channel.stageStatus[key]` gain `completed`, `total`, `error` and `at`. `stageStatus` keys use the canonical keys above. No `SCHEMA_VERSION` bump; missing fields default safely on load.

### UI event contract
- `ap-home.js` owns one module-level tracker state. It subscribes once to `onAutopilotEvent`; only `type:'stage'` events matching the active `actionId`/`channelId` mutate the tracker. Existing `run`, `state` and `log` events keep their current behavior.
- Tracker DOM is scoped under `#ap2-root` with `ar-*` classes. It reuses the Niche Copier interaction pattern: `.ar-bar > i` monotonic width, `.ar-track li.is-pending|is-active|is-done`, spinner on active, check on done, and `.ar-progress-msg`. No global `.niche-*` or `.nt-*` selectors are reused.
- Reduced motion is honored: `prefers-reduced-motion` removes pulse/spin but keeps label/check/status changes.
- No tracker DOM is destroyed by ordinary `helpers.refresh()` calls during Analyze; once the action resolves, the completed tracker remains visible until another Analyze starts.

### Tab and action contract
- The Control Room exposes 13 tabs in this order: `research`, `transcripts`, `niche`, `template`, `ideas`, `metadata`, `thumbnails`, `channels`, `jobs`, `publishing`, `history`, `daily`, `settings`. Existing tab keys and handlers stay valid; `history` and `daily` become first-class tabs backed by `run-history` and `daily-history`.
- All `[data-ap2-action]` buttons are handled exactly once. Modules with their own delegated listener must not also be routed by `autopilot-v2.js`; add `data-ap2-local` to locally handled controls or remove the duplicate listener.
- Research/Transcripts: `channels-research`, `transcripts-select` and `channels-add` remain the only mutating actions. CSV export, wipe and source-test controls are either wired to a real local action or removed; no "not available in this build" controls are visible.
- Niche choice: `angles-suggest`, `niche-pick`, `channels-research` and `channels-update` keep their payloads. Suggestion sets are persisted on the channel; `Copy settings from…` copies only the safe settings list (avatar, voice, videos/day, weekdays, times, test mode, visual mode, aspect ratio, providers), never identity or generated content.
- Script template: `template-save` persists the prompt; `Generate/Regenerate` must call the real AI chain via a single `phase-run` action with `{id,phase:'script_template'}` or be disabled until generated by Analyze. Template validation requires the four recognized placeholders and reports unknown placeholders explicitly.
- Video ideas: `ideas-generate`, `ideas-update`, `ideas-import`, `ideas-approve` and `run-start` keep existing shapes. Metrics (`fresh stock`, `with script`, `avg world-class`, `avg curiosity`, `ad-risk`) are derived from real idea records, not hardcoded.
- Metadata: `metadata-save`, `metadata-generate`, `metadata-save-result` keep their payloads. Generation uses the real AI action; the UI shows editable prompt, generated result, required-placeholder validation and Copy/Save actions.
- Thumbnail template: `thumbnails-save`, `thumb-derive`, `thumb-approve`, `thumb-test` keep their action names; local-only controls that only hand off to Create Video must say so explicitly. Packaging variants are derived from real channel research and persisted on the channel.
- Channel creation: `brand-generate`, `brand-create`, `channels-add` keep their shapes. Analyze writes a best-effort `brandAuto` draft; it never creates a live YouTube channel.
- Jobs/Publishing: `run-start`, `run-control`, `jobs-*`, `publish-*` and `youtube-*` IPC remain unchanged. This round ports presentation, filters, preflight copy and error states; it does not bypass the existing YouTube publishing engine.
- Settings/Test: `settings-update`, `test-all` and `export-channel` remain unchanged. `test-all` reports 13 named checks with `{name,detail,elapsed_ms,status}`; it runs on an in-memory clone and changes no real data.

### Persisted additions
- Per channel: `researchSnapshots[]`, `researchedAt`, `researchErrors[]`, `viralPackagingPatterns[]`, `templateDraft`, `templateVersion`, `formulasApplied[]`, `brandAuto`, `thumbnailTemplateId`, `packagingShelf[]`, `angleSuggestions[]`, `savedAngleSets[]`, `analysisQueuePosition`.
- Top level: `analysisQueue{running,waiting}`, `jobsRetentionDays`, `run{completed,total,errors}`. Existing fields are never removed or renamed.

### Evidence contract
- `scripts/qa-round55-control-room.js` drives real UI gestures: all 13 tabs, Analyze tracker states, duplicate-dispatch guard, real primary actions, 375/768/1440 captures, and zero console errors.
- `scripts/test-round55-control-room.js` is a dependency-free static harness over source contracts and built artifacts.
- No harness may use a silent fallback that substitutes a success; fallback use fails the check.

### ROUND 55 final A–Z clarifications
- Stage-event ownership is exclusive: `main.js` owns `research`, `script_template`, `video_ideas`, `metadata` and `thumbnail_template` (running and terminal); `autopilotEngine.js` owns `transcripts`, `channel_creation` and `saved`. The engine still persists all eight `stageStatus` rows. No stage/actionId has duplicate `running`, `complete` or `failed` events.
- For a brand-new channel analyzed by source/`@handle`, pre-creation bridge events may carry an empty `channelId`; the stable `actionId` is the authoritative correlation key. Engine-owned events after channel creation carry the persisted channel id.
- Final stage results must never invent success: if any canonical stage is `failed`, the tracker is failed, progress reflects real completed stages, and a `complete -> failed` transition is allowed while the run is active; `failed` is terminal.
- `test-all` returns exactly 13 named rows with `{name,detail,elapsed_ms,status}` (`settings`, `channels`, the 11 target checks), using `skip` rows when no channel is available. It does not mutate state.

### ROUND 55 post-closure A–Z clarifications
- Unreported stages are `pending`, never `complete`; a successful action response alone cannot fabricate stage success. A `failed` stage is terminal; `complete -> failed` is allowed only while active.
- Progress is the contiguous done prefix in canonical stage order. Exactly one row may carry `is-active`; any out-of-order later `done` row is demoted until earlier stages are done. The spinner is shown only for the canonical active row while its status is `running`.
- Source links are rendered as anchors only for absolute HTTPS URLs; bare IDs or non-HTTPS values render as inert text.
- Persisted channel additions include `avatarPath`, `avatarName`, `avatarPrompt`, `angles`, `angleSuggestions`, `savedAngleSets`; all stage rows are preseeded as `pending` in stored `stageStatus`.
- Evidence records `actionId` on every observed IPC action. The non-null analyze `actionId` must match every stage event it owns; reduced-motion evidence must show status/progress changes with animation disabled.
- Legacy harnesses accept hidden `home` plus 13 visible Control Room tabs (14 total) and eight canonical stages. Retired Variety UI contracts are not enforced; only retained-module safety checks remain.

### ROUND 55 final return-path and evidence clarifications
- Analyze entry actions (`home-analyze-open`, rail Add) clear only Autopilot's own `Autopilot finished` completion toasts; unrelated notifications are preserved.
- `window.AutopilotUI2.showHome()` is a required public return path. It removes `show-legacy`, routes the home module to the `saved` view, and selects the hidden compatibility home view. The resulting evidence must show the saved-channel list, not a detail or legacy workspace panel.
- Screenshot evidence must be captured from the live surface, must clear stale PNGs before a run, and must prove both the named panel heading and unique PNG hashes across different tabs at the same width. A running tracker frame must be captured before later stage events advance.

## ROUND 56 — Niche-Copier-style Control Room: Analyze channel / Saved channels (2026-12-01)

### Goals
- The Autopilot Control Room lands on **Analyze channel**. Its tab strip starts with two tabs in this order: `Analyze channel`, `Saved channels`; the 13 workspace tabs (`research` … `settings`) follow unchanged.
- One click on **Analyze channel** runs the eight canonical stages **in order** with an animated Niche-style tracker (digit → spinner → check, pulse ring, glowing bar), using the saved YouTube Data API key, real yt-dlp captions and the connected Antigravity account. On success the UI lands on the analyzed channel's **View** (detail) inside **Saved channels**.
- Every saved channel card has **View** (eye) and **AI analysis** (sparkles) buttons plus Create video and Delete. **View** renders every phase output inline in collapsible sections; no tab jumps are required to read the channel.

### Tab keys and shell (autopilot-v2.js, index.html)
- New panel keys `analyze` and `saved` are added to `KEYS` before `home`. `home` remains a hidden compatibility tab (its combined view with `.ah-tabs` stays as-is for legacy harnesses).
- index.html adds `#ap2-tab-analyze[data-ap2-tab="analyze"]` ("Analyze channel", lucide `scan-search`) and `#ap2-tab-saved[data-ap2-tab="saved"]` ("Saved channels", lucide `bookmark`) as the first two buttons of `#ap2-tabs` (no `data-ar-num`), and panels `#ap2-panel-analyze[data-ap2-panel="analyze"] > .ap2-card > #ap2-body-analyze` and `#ap2-panel-saved[data-ap2-panel="saved"] > .ap2-card > #ap2-body-saved` as the first two panels of `.ar-panels`. The research panel keeps no static `is-active`.
- `UI._tab` defaults to `'analyze'`. Rail: `#ar-rail-home` and `#ar-rail-add` → `_setTab('analyze')` (add also calls `AP2.home.focusAnalyze()`); a rail channel click sets the current channel, calls `AP2.home.openDetail(id)` and switches to `'saved'`.
- Helpers gain `setTab(key)` (KEYS only, no-op otherwise) so a module can switch tabs (used after Analyze). `AutopilotUI2.showHome(view)` → `AP2.home.showSavedList()` when `view==='saved'`, then `_setTab(view==='saved' ? 'saved' : 'analyze', true)`.
- `_setTab(key)` for `analyze`/`saved` tells the home module which view to render (`AP2.home.setView(key)`): `analyze` → the analyze view; `saved` → the detail when `ui.tab==='detail'`, else the saved list.
- `_renderPanel` preserves the live `.ar-tracker` node (and re-runs `ControlRoom.tracker.update`) for keys `analyze`, `saved` and `home` while `AP2.home.isRunning()`.
- `AP2.analyze` and `AP2.saved` are thin modules: `render(state, helpers)` → `AP2.home.renderView('analyze'|'saved', state, helpers)`; `bind`/`onAction` delegate to the home module. The in-panel "Channel workspace" page head and the `.ah-tabs` bar are not rendered inside the `analyze`/`saved` panels (the real tab strip carries navigation).

### Analyze view (ap-home.js)
- Hero with `#ap2-home-source` and the primary **Analyze channel** button (`[data-ap2-action="home-analyze"]`), the `.ar-tracker`, alerts, and the existing Advanced `<details>`. The "What happens next" guide section is removed (the tracker lists the stages).
- Live channel preview `#ap2-channel-preview.ah-preview` (hidden until `.is-on`): 500 ms debounce on input → `electronAPI.ytDataChannelLookup({ source })`; stale-guard on the current input value; renders `<img class="ah-preview-avatar">`, `<b>` title, `<small>` `@handle · N subscribers · N videos`; "Looking up channel…" while loading; `code:'missing'` (no key) → hide silently; other failure → "Could not look up this channel yet. Analyze will still try." Typing updates `ui.draft.source` on `input`; Enter starts Analyze.
- After a successful `channel-research-start`: `ui.tab='detail'`, select the channel, then `helpers.setTab('saved')` so the user lands on the detail; success alert + toast as today.
- Failure text uses `res.error || res.message || 'Autopilot research could not be started.'`.

### Saved channels (ap-home.js)
- List: `.ah-saved-head` (count, hint, **Add channel** → `helpers.setTab('analyze')`) and `.ah-channel-grid` of `.ah-channel-card`. Card: logo shows `<img>` of `research[0].channelIdentity.thumbnail` when present (initial letter otherwise); status chip (`Ready` when `automation.status==='complete'`, `Needs attention` when `failed`, `Not analyzed yet` otherwise); meta line `@handle · subscribers · N videos · N transcripts · N ideas`; actions **View** (`home-view`, primary, eye), **AI analysis** (`home-channel-start`, secondary, sparkles, "Running…" while busy), **Create video** (`home-create`, secondary), **Delete** (`home-delete`, ghost icon-only with `aria-label`, inline Confirm/Cancel as today).
- Detail `.ah-detail`: **Back to saved channels**, `.ah-page-head` (avatar, name, handle, actions: AI analysis / Create video / Start daily run), tracker card when `live.channelId===cid || stageChannel===cid || automation.status!=='complete'`, alerts, then one `<section class="ah-card ah-sec ah-sec-<key>">` per phase with `.ah-subhead` (title, status chip, optional ghost "Open in workspace" via `home-open-legacy`) and these bodies — `ah-sec-research` (brief, topic/hook/opportunity chips, audience rows, `.ah-video-table` with `.ah-video-row` rank/thumb/title link/published), `ah-sec-transcripts` (`.ah-transcript-item` with state chip ready/derived/rate-limited/unavailable, language, words, `.ah-transcript-text` first 600 chars + `home-transcript-toggle` show-full-text, local only), `ah-sec-template` (prompt, structure, style, `.ah-script-sample` toggle), `ah-sec-ideas` (all `.ah-idea-card`s with Create video), `ah-sec-metadata` (title, description, tag chips, audience, formatting rules, quality chip), `ah-sec-thumbnail` (promptTemplate, headline, subline, style, maxWords, observed patterns), `ah-sec-channel` (brand name/description/handle hint, logo/banner prompts, angles, niche chip), `ah-sec-stages` (`.ah-stage-list` of the eight `stageStatus` rows; legacy 7-row states tolerated), then the existing output-format card, "Open a workspace" grid, template gallery and avatar card. A channel without an analysis shows "Not generated yet — run AI analysis." with the sparkles button in each phase section.

### Tracker (control-room.js, control-room.css)
- Row markup: `<li class="is-pending|is-active|is-done|is-failed" data-stage><span class="ar-step-dot"><b class="ar-step-num">n</b><span class="ar-step-spin"></span><i data-lucide="check" class="ar-step-check"></i></span><span class="ar-step-label">…</span><span class="ar-step-detail">…</span></li>`. `update()` changes classes/text only; icon visibility is CSS-driven.
- Look: horizontal stepper on wide screens (`grid-template-columns: repeat(auto-fit, minmax(120px, 1fr))`), vertical list under 1024px; digit hidden while active (spinner + `arPulse` ring) and while done (check); failed row shows a red ring with `circle-alert`; `.ar-track li { transition: color .3s }`, `.ar-step-dot { transition: all .3s }`, `.ar-bar > i { transition: width .6s ease }` with the brand gradient/glow; `.ar-step-detail` is a small muted line. `prefers-reduced-motion` keeps removing pulse/spin/transition.
- The tracker remains visible after completion until another Analyze/AI analysis starts.

### Stage ownership and bridge order (main.js, autopilotEngine.js)
- `main.js` owns `research`, `transcripts`, `script_template`, `video_ideas`, `metadata`, `thumbnail_template`; the engine owns `channel_creation` and `saved`. The engine still persists all eight `stageStatus` rows and never emits an event for a bridge-owned stage (also not the late `running` in its catch path).
- Bridge order: `research/running` ("Reading channel and recent uploads") → `youtubeDataApi.fetchResearchContext(source, key, videoLimit)` → `research/complete` ("<n> recent uploads from <channel>") → `transcripts/running` ("Reading public captions with yt-dlp") → `youtubeDataApi.fetchTranscriptsWithYtDlp(key, videos, transcriptLimit)` → `transcripts/complete` ("<n> real captions") or `transcripts/failed` (`code:'transcripts-unavailable'`, `stage:'transcripts'`, message lists the videos without captions) → AI stages → engine. `lookupFailure.stage` is `'transcripts'` for caption failures so the engine marks that stage, not research.
- `videoLimit = clamp(payload.videosToStudy, 1, 15)` (default 9) and `transcriptLimit = clamp(payload.transcriptLimit, 1, 5)` (default 3) replace the hard-coded 9/3. The research-only path (`channels-research` without `full`) still fetches captions but makes no AI calls.
- `videoDubber.ytDlp()` picks the newest available binary among PATH, bundled and app-managed copies by probing `--version` once per process; on any probe failure it keeps the previous order.
- `autopilot.js` dispatch shows `res.error || res.message || 'Could not complete "<action>".'`.

### Evidence
- `scripts/e2e/control-room-analyze.e2e.js` (run with real Electron, `ELECTRON_RUN_AS_NODE` unset) boots the REAL `bootstrap.js`/`main.js` in an isolated userData (`app.setPath` before require; the encrypted `youtube-data-key.enc` is copied from the real `vidpulse-ai-studio` folder, never decrypted outside Electron), drives the real window: lands on Analyze channel, types the channel URL (`VP_E2E_CHANNEL`, default `https://www.youtube.com/@alex_lastclimb/videos`), sees the preview card, clicks Analyze, photographs the running tracker, waits for `data-state="done"`, lands on the detail in Saved channels, asserts every `ah-sec-*` section has real content, captures 1440/768/375, records every stage event in order, writes `screenshots/after/round56-e2e/evidence.json`.
- `scripts/test-round56-control-room.js` (plain Node) asserts the tab order/keys, panel ids, preview wiring, detail sections, tracker markup and stage ownership from source.
- Legacy harnesses are updated to the new landing (`[data-ap2-tab="analyze"]` first) and keep passing.

## ROUND 56c addendum - two-tab Control Room (supersedes the 13-tab strip)

The user rejected the 13-tab workspace: it duplicated every phase globally and
let a legacy panel steal the selection after Analyze. The contract is now:

### Tab strip
- `#ap2-tabs [data-ap2-tab]` is exactly `analyze`, `saved`.
- `Saved channels` carries `<span class="ap2-tab-count" id="ap2-saved-count">`.
- No `#ar-rail`, no `#ar-rail-list`, no `home` tab, no legacy tab buttons.
- Legacy panels (`#ap2-panel-research` ... `#ap2-panel-settings`) stay in the
  DOM, hidden, only as mount points; they are never tab targets and never
  receive `hidden=false`.

### Shell
- `#ap2-root.ar-control-room.ap2-shell` is flush (no border, radius, padding,
  background).
- `.ar-workspace-head` = icon tile + title + subtitle, left aligned.
- `AutopilotUI2.openLegacy(key, id)` opens that channel's View (no legacy tab).
- `AutopilotUI2.showHome()` returns to Analyze.

### Analyze channel
- One card: `.ah-nc-card` with `.ah-nc-eyebrow` = "YouTube channel to analyze",
  `#ap2-home-source`, `.ah-nc-cta` (`data-ap2-action="home-analyze"`), helper.
- `#ap2-channel-preview.ah-preview[data-status]` preview card, 500 ms debounce,
  stale-lookup guard, avatar fallback glyph behind the image.
- The 8-step tracker renders only when a run exists:
  `ui.live.active || ui.live.finished || ui.live.failed || ui.stages.length ||
  ui.stageChannel`. Step markup stays `.ar-step-dot` > `.ar-step-num` /
  `.ar-step-spin` / `check` / `alert-circle`.

### Saved channels
- `.ah-channel-list` > `.ah-channel-card[data-channel-id]`, one row per channel,
  with logo, name, status chip, meta line, and actions:
  `home-view` (View), `home-channel-start` (AI analysis), `home-delete` /
  `home-delete-confirm` / `home-delete-cancel`.
- The row tracker appears only while that channel runs
  (`ui.startBusyId === id || (ui.live.channelId === id && ui.live.active)`).

### View (per channel)
`detailView` must render, in this order and all present:
`research, transcripts, niche, template, ideas, metadata, thumbnail, channel,
jobs, publishing, history, daily, settings`, then `stages` (8 rows), the
template gallery and the avatar card. Every section carries
`data-ah-sec="<key>"`; stage rows live in `.ah-sec-stages .ah-stage-list li`.

### Evidence contract
- `scripts/test-round56-control-room.js` - 26 static checks.
- `scripts/test-round55-control-room.js` - 113 checks (two-tab strip).
- `scripts/e2e/control-room-analyze.e2e.js` - live chain on a real channel,
  isolated profile with the encrypted key + `Local State`, asserts two tabs,
  no rail, tracker running, 13 phases, 8 stage rows, persisted artifacts.
- `scripts/e2e/ui-probe.js` - screenshot after every step, scroll offsets and
  overflow asserted.

### ROUND 66 — YouTube channel source-clips contract (intake draft)
- Frozen before parallel build; exact method names follow the app's existing
  `contextBridge` / `DesktopAdapter` naming convention and will be recorded
  here after the read-only scouts report.
- Shared record shapes planned: `sourceState` (global URL, last video ID,
  remaining count, storage path), `clipRecord` (ID, source video ID/title,
  file path, duration, used flag), `uploadRecord` (clip ID, title, description,
  channel ID, privacy, result video ID/URL, timestamp).
- Hard invariants: duplicate clip uploads are rejected globally; metadata is
  generated only when a clip is selected; UI shows count only, never a clip
  list; privacy defaults to public and is remembered.

### ROUND 66 — frozen IPC contract (parallel build uses this)
All methods are exposed on `window.electronAPI` through `preload.js`. Every
response is `{ ok: true, ... }` or `{ ok: false, error, code? }`. The renderer
never sees file paths for clips except the single currently selected clip, and
never receives a clip list.

#### `ytcClipsState()` → IPC `ytc-clips-state`
Request `{}`. Response:
```
{
  ok: true,
  sourceUrl: string,
  storagePath: string,
  remaining: number,
  total: number,
  currentVideo: { id, title, url, duration } | null,
  privacy: 'public' | 'unlisted' | 'private',
  lastError: string | null
}
```
No clip array, clip IDs, or clip file paths are returned.

#### `ytcClipsSourceSave({ url })` → IPC `ytc-clips-source-save`
Accepts only YouTube channel video-list URLs
(`https://www.youtube.com/@handle/videos`, `https://www.youtube.com/channel/UC.../videos`).
Response `{ ok:true, sourceUrl, storagePath }`; otherwise
`{ ok:false, error, code:'invalid-source-url' }`.

#### `ytcClipsPick()` → IPC `ytc-clips-pick`
Ensures clips exist. If `remaining === 0` and a source is set, it downloads the
next newest un-downloaded 16:9 long video and creates clips first. Then selects
one random unused clip reserved for this renderer and generates metadata on
demand (cached per clip; no batch generation). Response:
```
{
  ok: true, clipId, videoPath, duration,
  sourceVideoId, sourceTitle,
  title, description, remaining
}
```
Errors: `no-source-url`, `no-candidate-video`, `download-failed`,
`clip-failed`, `duplicate-upload`, `AG_*`.

#### `ytcClipsPrefsSave({ privacy })` → IPC `ytc-clips-prefs-save`
Valid values `public|unlisted|private`. Response `{ ok:true, privacy }`.
Default is `public`; the saved value is restored on load.

#### `ytcNetworkUpload(payload)` — extension only
Existing payload is unchanged plus optional `clipId` from `ytcClipsPick()`.
`youtubeChannelManager.networkUploadVideo()` must:
1. call `youtubeClipEngine.authorizeUpload({ clipId, videoPath })` **before**
   any `pureHttpUpload` network request;
2. return `{ ok:false, code:'duplicate-upload', error }` on a duplicate;
3. call `commitUpload({ clipId, videoPath, videoId, url, title, description,
   channelId, destinationId, privacy })` after a successful upload;
4. call `releaseUpload({ clipId })` on upload failure.
Manual PC-file uploads without `clipId` still use the same global file-hash
duplicate ledger.

#### Storage reveal
Reuse existing `window.electronAPI.openFolder(storagePath)`; no new IPC.
The UI shows a clickable storage location but never a clip list.

#### Engine-internal API (not IPC)
`youtubeClipEngine` exports `state`, `sourceSave`, `ensureClips`, `pickClip`,
`metadataFor`, `authorizeUpload`, `commitUpload`, `releaseUpload`, and
`setTestHooks`. Test hooks may stub command execution, fs root, clock, random,
and Antigravity; no network/yt-dlp/ffmpeg is required for static tests.

#### Metadata normalization
Prompt receives `sourceTitle`, `sourceVideoId`, `sourceUrl`, `clipDuration`.
Title must be English, high-CTR, easy to read, 60–70 characters inclusive,
topic-aware from the source title, but not a keyword copy. Description must be
exactly two lines, no source credit/link. The engine parses JSON, repairs once
when constraints fail, and otherwise uses a deterministic conforming fallback;
both fields remain editable in the UI.
