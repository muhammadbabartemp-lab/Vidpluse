# Scout report — Niche Copier vs Autopilot Control Room "home" UI

Date: 2026-12-01 · Read-only investigation · No product file modified · Workspace: `D:\Downloads\Vidpluse`

> Path note: the requested target `.zwork/derived/scout-ui-compare.md` was refused by the workspace tooling (".zwork/ is reserved for runtime state and cannot be written"), so the report lives at the repo root under the same file name.

## 1. 结论摘要

**Overall confidence: high** (every statement below is backed by a file:line citation; the only items not verified by running code are listed in §8).

1. **First landing is NOT home.** Clicking the sidebar item "Autopilot Control Room" calls `showView('autopilot')` → `AutopilotUI2.load()` with `UI._tab = 'research'`, so the **Research legacy tab** is shown first. The "Overview" home tab button is permanently `hidden`; home is only reachable via the rail buttons `#ar-rail-home` ("Analyze / saved channels") or `#ar-rail-add` ("+"). Because `UI` is a singleton, `_tab` persists, so re-entering after visiting home shows home again.
2. **The `show-legacy` class is visually inert in the real app.** Every CSS rule keyed on it uses `#ap2-root.show-legacy > .ap2-tab-bar` / `> .ap2-panel` (direct children), but in `index.html` the tab strip and panels are nested under `.ar-layout > .ar-workspace`, so those selectors never match. Panel switching works anyway because `_setTab()` toggles `hidden`/`.active` directly and `autopilot-v2.css:220–221` enforces `[hidden]{display:none!important}`. Side effect: the intended "home mode hides the legacy tab strip" rule (`autopilot-home.css:22`) is equally dead, so **the 13-tab legacy strip is always visible, with no tab active, while home is shown**.
3. **No live channel-info preview on the home Analyze tab.** `home-source` only stores the typed value. A video-level IPC exists (`youtubeInfo` → yt-dlp `--print title/channel/duration/thumbnail`); a channel-level IPC exists (`ytDataChannelLookup` → YouTube Data API `channels.list`, returns id/handle/description/subscribers/videoCount/thumbnail/publishedAt) but is **key-gated and has zero call sites in the renderer**.
4. **Saved-channel card buttons:** Start · View channel · Create video · Delete (→ Confirm delete + Cancel). **No "AI" button.** No thumbnail on the card (initial-letter logo instead).
5. **Detail ("View channel") = summary rows + buttons that open legacy tabs.** 16 inspector rows across 3 cards, aspect buttons, a 9-button "Open a workspace" grid, ideas grid, preview-only template gallery, avatar card. Videos table, transcripts text, script-template text, full metadata, thumbnail template and channel/brand draft are **not** rendered inline.
6. **Tracker is animated** (`arStepSpin` ring on the active row, `.ar-bar > i` width transition 220 ms, in-place updates on real `stage` events). Visual language differs from Niche Copier (vertical 8-row list, digit badge + ring, flat bar) — Niche has a horizontal 4-step track with pulse ring, spinner, digit→check swap, gradient glow bar, 600 ms transition, and **no** reduced-motion guard (CR has one).
7. **Best harness to reuse:** `scripts/qa-round55-control-room.js` — the only real-Electron harness that boots the real `index.html` + real `preload.js`, drives the **real engine** with paced stage events, photographs a *running* tracker frame, and asserts the animation. No script uses Playwright `_electron.launch`; `playwright-core` 1.65.1 is installed and `qa-antidetect-real-proxy-playwright.js` shows the `spawn(electron.exe . --dev) + chromium.connectOverCDP` pattern for a zero-stub run.

---

## 2. Scope & method

- Question restated: *What does the Control Room home (Analyze / Saved / Detail) actually render and do today, versus Niche Copier, and what would a lead need to change to make home look and behave like Niche Copier?*
- Materials: first-hand code only (`src/app/index.html`, `src/app/assets/js/{tools,ap-home,control-room,autopilot-v2}.js`, `src/app/assets/css/{autopilot-home,control-room,autopilot-v2}.css`, `preload.js`, `main.js`, `src/engine/{videoDubber,youtubeDataApi}.js`, `scripts/*`). No web sources were needed.
- Evidence tiers used below: **[A]** first-hand code in this repo · **[C]** inference · **[?]** unverified.
- Line numbers are 1-based file lines from grep/read (PowerShell `Measure-Object -Line` undercounts blank lines; grep anchors are authoritative).
- Stylesheet cascade order (`index.html:402–406`): `theme-v2.css` → `image-generator.css` → `autopilot-v2.css` → `autopilot-home.css` → `control-room.css` (later wins on equal specificity). Script order: `tools.js` (17) … `autopilot.js` (2683) → `control-room.js` (2689) → `ap-home.js` (2693) → `autopilot-v2.js` (2694).

---

## 3. Part A — Niche Copier (the reference the user likes)

### 3.1 Markup: `#view-niche` — `src/app/index.html:2025–2101` [A]

| Lines | Element | Notes |
|---|---|---|
| 2026–2032 | Header: `<h2>` "Niche Copier" + lede + `btn-ghost` "All tools" (`showView('tools')`) | |
| 2033 | `.niche-layout` | max-width 1040, column flex |
| 2034–2037 | `#niche-tabs.niche-tabs` — 2 buttons `data-tab="analyze"` (`.is-active`) / `data-tab="saved"` + `#niche-count.niche-count` | Pill tab strip |
| 2040–2052 | `[data-npane="analyze"].niche-pane` | |
| 2041–2050 | `.dub-card`: `.dub-label` "YouTube video from the niche"; `.niche-row` with `#niche-url` (`input[type=url].form-input.dub-url`) + `#niche-analyze-btn` (`btn btn-primary`, "Analyze niche"); **`#niche-yt-info.yt-info`** (2047); **`#niche-tracker.niche-tracker`** `style="display:none"` (2048); `.dub-note` | |
| 2051 | `#niche-result.dub-card.niche-result` `display:none` | Analysis result |
| 2055–2099 | `[data-npane="saved"].niche-pane` → `#niche-saved-list > #niche-saved.niche-saved` (2056), `#niche-view.dub-card` (2057), `#niche-create.dub-card.niche-create` (2059–2098) | Create panel out of scope |

### 3.2 Behaviour: `NicheTool` — `src/app/assets/js/tools.js:274–551` (exported 877) [A]

- Entry: `ToolsHub.open(id)` `tools.js:41` — `if (id === 'niche' && window.NicheTool) { NicheTool.open(); return; }`.
- State `tools.js:275–290`: `tab:'analyze'`, `result`, `niches`, `busy`, `stepIdx`, and `STEPS` (290) = **4 steps**: `details` "Reading video details" · `transcript` "Getting the transcript" · `analyze` "AI: hook, script & visual style" · `profile` "Building the niche profile".
- `open()` `298–319`: `showView('niche')`; binds `#niche-url` **`input` → 500 ms debounce → `showInfo(value)`**, `Enter → analyze()`; subscribes `electronAPI.onNicheProgress → progress()` once.
- `setTab(tab)` `320–327`: toggles `.is-active` on `#niche-tabs [data-tab]`; shows/hides `#view-niche [data-npane]` via `style.display`.
- **`showInfo(link)` `329–337`** (the live preview): regex gate `^https?://(www.|m.)?(youtube.com|youtu.be)/`; `#niche-yt-info.classList.add('is-on')`; placeholder "Getting video details..."; `await electronAPI.youtubeInfo(link)`; **stale-guard** `if ($('niche-url').value.trim() !== link) return;`; renders `<img src=thumbnail>` + `<b>title</b>` + `<small>channel · m:ss</small>` (`fmtLen` 339); error → "Could not read this link."
- **`renderTracker()` `347–353`**: `<div class="niche-bar"><i></i></div><ol class="niche-track">` + per step `<li data-step class="is-pending"><span class="nt-dot"><b>N</b><i data-lucide="check" class="nt-check"></i><span class="nt-spin"></span></span><span class="nt-label">…</span></li>` + `<div class="niche-progress-msg">`; `lucide.createIcons()`.
- **`progress({percent,message,step})` `355–369`**: `percent==null → hide`; bar width `clamp(3..100)%`; step index from event or derived (≥15/60/95/100); **monotonic** `idx = max(idx, stepIdx)`; rows: `i<idx → is-done`, `i==idx → is-active`, else `is-pending`.
- `analyze()` `384–412`: validates URL; `#niche-analyze-btn.disabled = true`; `renderTracker()`; `progress({percent:2, step:'details'})`; `electronAPI.nicheAnalyze(url, await loadStyles())`; success → `progress({percent:100, step:'done'})`, `renderResult()`; finally re-enable; on failure hide tracker.
- Render helpers `415–417`: `chips()` → `.niche-chips > .niche-chip`; `row()` → `.niche-kv > span + p`; `sec()` → `<details class="niche-sec"><summary><i lucide>title<i chev></summary><div class="niche-sec-body">`.
- **`analysisHtml(a)` `431–462`**: `.niche-summary` → `.niche-chips` (settingChips 419–429, icon chips) → `<details>` sections: *Audience & tone* (open), *Hook & first seconds* (open; `.niche-template`, `.niche-quote` list, `.niche-timeline > div > b + span`), *Script structure* (`<ol class="niche-steps">`), *Pacing & retention*, *Visual style*, *Titles & thumbnails*.
- `renderResult()` `464–478`: `#niche-result` ← `.niche-head` (`.dub-label` "Niche found", `h3.niche-title`, `small.niche-muted` "From …", `btn-primary` "Save this niche") + `analysisHtml`.
- `save()` `480–495`; `loadNiches()` `497–502`; **`renderNiches()` `503–521`**: `#niche-saved` ← `.niche-card` per niche: `.niche-card-top` (`img` 96×54 or `.dub-thumb-ph` + `.niche-card-meta > b(name) + small(videoTitle) + small(date)`) + `.niche-card-actions` (**"Create video on this"** `btn-primary btn-sm` sparkles · **eye "View"** `btn-ghost btn-sm` → `view(id)` · **trash-2 "Delete"** `btn-ghost btn-sm` → `remove(id)`).
- **`view(id)` `523–535`** (full read-only): hides `#niche-saved-list` & `#niche-create`; `#niche-view` ← `.niche-head` ("Saved niche" + title + muted + **"Create video on this"** + **"Back"** `arrow-left` → `showSavedList()`) + `analysisHtml(n.analysis)`.
- `remove()` `546–551`: `confirm()` → `electronAPI.nicheDelete` → `loadNiches()`.

### 3.3 CSS: ALL `.niche-*` / `.nt-*` / `.yt-info` rules are inline in `src/app/index.html` `<style>` **lines 82–180** [A]

Grep of `src/app/assets/css/**` for `.niche-`/`.nt-` → **0 matches**. Not in `style.css`, `theme-v2.css`, or any other file.

| Lines | Selector → property |
|---|---|
| 82–86 | `.yt-info { display:none … }` · **`.yt-info.is-on { display:flex }`** · `.yt-info img {128×72, object-fit:cover}` · `b` / `small` |
| 93–96 | `#view-niche`, `.niche-layout`, `.niche-pane` |
| **97–102** | `.niche-tabs` (pill container) · `.niche-tabs button { transition: background .2s, color .2s }` · `:hover` · **`.is-active { background:rgba(190,255,0,.1); box-shadow: inset 0 0 0 1px rgba(190,255,0,.35) }`** · `.niche-count` |
| 103–107 | `.niche-warn`, `.niche-row` |
| **108–128** | **Tracker**: `.niche-tracker` · **`.niche-bar i { width:3%; background:linear-gradient(90deg, rgba(190,255,0,.55), var(--primary)); transition:width .6s ease; box-shadow:0 0 10px rgba(190,255,0,.45) }`** (110) · `.niche-track { grid-template-columns:repeat(5,1fr) }` (111) · **`.niche-track li { color:#6b7280; transition:color .3s }`** (112) · `.nt-dot {30×30 circle; transition:all .3s}` (113) · `.nt-dot b` (114) · `.nt-check,.nt-spin {display:none}` (115) · **`.is-active { color:#fff }`** (116) · **`.is-active .nt-dot { border-color/color:var(--primary); animation:ntPulse 1.4s ease-in-out infinite }`** (117) · `.is-active .nt-dot b{display:none}` (118) · **`.is-active .nt-spin{display:block}`** (119) · `.is-done { color:#cfd3da }` (120) · **`.is-done .nt-dot { background:var(--primary); color:#0b0d12 }`** (121) · `.is-done .nt-dot b{display:none}` (122) · **`.is-done .nt-check { display:block; 15×15 }`** (123) · **`.nt-spin {14×14; border 2px; border-top-color:var(--primary); animation:ntSpin .8s linear infinite}`** (124) · `.nt-spin.is-inline` (125) · **`@keyframes ntSpin { to{rotate(360deg)} }`** (126) · **`@keyframes ntPulse { 0%,100%{ box-shadow:0 0 0 0 rgba(190,255,0,.35)} 50%{ box-shadow:0 0 0 6px rgba(190,255,0,0)} }`** (127) · `.niche-progress-msg` (128) |
| 129–159 | Analysis: `.niche-head` (129) · `.niche-title` (130) · `.niche-muted` (131) · `.niche-summary` (132) · `.niche-chips`/`.niche-chip`/`.is-click` (133–136) · `.niche-sec` `<details>` (137) · `summary` (138) · `::-webkit-details-marker` (139) · `summary > svg:first-child { color:var(--primary) }` (140) · `.chev { transition:transform .2s }` (141) · `[open] summary .chev { rotate(180deg) }` (142) · `.niche-sec-body` (143) · `.niche-kv span/p` (144–145) · `.niche-template` (146) · `.niche-quote` (147) · `.niche-timeline` (148–150) · `.niche-steps` (151–156) |
| 160–170 | Create panel: `.niche-create`, `.niche-create-grid`, `.niche-opts`, `.niche-opt`, `.niche-seg`, `.niche-search`, `.niche-textarea` |
| **170–180** | Saved: `.niche-saved { grid auto-fill minmax(280px,1fr) }` · **`.niche-card { flex column; padding 12; radius 12; border rgba(255,255,255,.08); bg rgba(255,255,255,.02); transition:border-color .2s }`** · `:hover { border-color:rgba(190,255,0,.35) }` · `.niche-card-top` · **`img, .dub-thumb-ph { 96×54 }`** · `.niche-card-meta b/small` · `.niche-card-actions { flex; gap 6 }` · `.niche-card-actions .btn-primary { flex:1 }` |

Note: the only `prefers-reduced-motion` block in `index.html` (line 398) covers `.uc2-*`, not the niche tracker → **Niche tracker ignores reduced-motion** [A].

---

## 4. Part B — Autopilot Control Room "home" (current state)

### 4.1 Markup — `src/app/index.html` [A]

`#view-autopilot` **2225–2341**; `#ap2-root.ap2-shell.ar-control-room` **2226–2340**.

```
#ap2-root                                                     2226
├─ button.ap2-back-home#ap2-back-home  [hidden]               2227   (direct child ✔)
└─ div.ar-layout                                               2228
   ├─ aside.ar-rail#ar-rail                                   2229–2236
   │   ├─ .ar-rail-head > "Workspace" + #ar-rail-count        2230–2231
   │   ├─ button.ar-rail-add#ar-rail-add [data-ap2-local] "+" 2232   → _setTab('home') + focusAnalyze()
   │   ├─ div.ar-rail-list#ar-rail-list [role=list]           2234   (rendered by _renderRail)
   │   └─ button.ar-rail-home#ar-rail-home [data-ar-go=home]  2235   "Analyze / saved channels"
   └─ section.ar-workspace                                    2237
       ├─ header.ar-workspace-head (h2 "Control Room", #ar-context) 2238–2240
       ├─ nav.ar-tabbar.ap2-tab-bar#ap2-tabs [role=tablist]  2241–2256   ← NOT a direct child of #ap2-root
       │   ├─ button.ap2-tab.ar-tab.ap2-home-tab#ap2-tab-home [data-ap2-tab=home] [hidden] "Overview"  2242
       │   └─ 13 × button.ap2-tab.ar-tab[data-ar-num=1..13]  2243–2255 (Research … Settings)
       └─ div.ar-panels                                       2257–2337
           ├─ div.ap2-panel#ap2-panel-home [data-ap2-panel=home] [hidden] > .ap2-card > #ap2-body-home   2258
           ├─ div.ap2-panel.is-active#ap2-panel-research      2259–2264   ← static HTML pre-selects Research
           └─ …transcripts 2265 / niche 2271 / template 2277 / ideas 2283 / metadata 2289 / thumbnails 2295 / channels 2301 / jobs 2307 / publishing 2313 / history 2319 / daily 2325 / settings 2331
```

### 4.2 Controller — `src/app/assets/js/autopilot-v2.js` [A]

- `KEYS` 10–15 (14 incl. `home`). Copy constants 27–29: `NO_BRIDGE` "Autopilot is unavailable in this build. Please use the desktop app." · `LOAD_FAILED` · `ACTION_FAILED` · `NO_MODULE` "This section is not available."
- **`UI._tab: 'research'`** `autopilot-v2.js:91` (initial tab).
- `init()` 117–134: binds root click/change, `_subscribe()`, **`this._setTab(this._tab, true)`** (132).
- `load()` 136–163: `init()` → `_paintLoading()` → `_busy(true,'Loading Autopilot state…')` → `api.autopilotState()` → `_restoreSelection()` → `_renderAll()`.
- Helpers 253–288: `openLegacy(key,id)` **294–303** → `root.classList.add('show-legacy')`, `_setCurrent(id)`, `_setTab(key)`, `view.scrollTop=0`; `showHome()` **304–308** → `classList.remove('show-legacy')`, `_setTab('home')`.
- `_busy()` 435–438: toggles **`is-busy` on `#ap2-root`** — no CSS targets it (see C6).
- `_renderAll()` 446–452 renders all 14 panels + rail. `_renderPanel(key)` 454–494: **preserves the `.ar-tracker` node while `AP2.home.isRunning()`** (456–463), builds a fresh `.ap2-panel-inner` (466–470), `mod.render(state, helpers)`, re-inserts the preserved tracker and calls `ControlRoom.tracker.update` (471–483), then `mod.bind(inner, helpers)` (485–489).
- `_renderRail()` 499–524: `#ar-rail-list` ← `.ar-rail-item[data-ar-channel]` buttons (avatar initial + name + handle/status); `.is-active` only when `_tab !== 'home'`; empty → "No saved channels yet. Use + to analyze one."
- **`_setTab(key, force)` 526–566**: `tabViewActive = key !== 'home'` (538) → when on home **no strip tab gets `.active/.is-active/aria-selected`**; `#ar-rail-home` gets `aria-current="page"` (549); panels get `.active/.is-active/.hidden/hidden` (551–560); `ControlRoom.tabs.reveal(key)` (565). It never touches the `hidden` attribute of the "Overview" tab button → that button stays hidden forever.
- `_handleClick` 570–655: `[data-ap2-tab]` → `_setTab`; `#ap2-back-home` → remove `show-legacy` + `_setTab('home')` (584–591); `[data-ar-channel]` → `_setCurrent`; **`#ar-rail-add` → `_setTab('home')` + `AP2.home.focusAnalyze()`** (597–607); `[data-ar-go]` → `_setTab('home')` (609–614); `[data-ap2-action]` → module `onAction(action, el, helpers, payload)` (632–647), skipping `[data-ap2-local]`.
- `_handleChange` 657–664: `#ap2-channel-select` → selection; any `[data-ap2-action]` input → routed through `_handleClick`.
- `AutopilotUI2.showHome(view)` 680–695: removes `show-legacy`, calls `AP2.home.onAction('home-tab', …, {key:'analyze'|'saved'})`, `_setTab('home', true)`. **No caller in `src/app`** (grep: only definition).

### 4.3 Home module — `src/app/assets/js/ap-home.js` [A]

- `ui` state 9–45: `tab:'analyze'` (analyze|saved|detail), `selectedId`, `draft{source, transcripts:3, videos:30, perDay:1, visualMode:'web', aspectRatio:'16:9', testMode:false, webProviders:['bing','google_images']}`, `busy`, `step`, `error`, `success`, `confirmDelete`, `showAllIdeas`, `templateCategory/Query/Limit`, `stages`, `stageChannel`, `startBusyId`, **`live{active,finished,failed,actionId,channelId,progress,steps,seen,message}`**, `lastHelpers`.
- `FALLBACK_STAGES` 47–56 = same 8 stages as `ControlRoom.ANALYSIS_STAGES`.
- Markup helpers: `button()` 251–255 (`data-ap2-action`, icon + `<span>label</span>`), `chip()` 256, `pageHead()` 259–263 (`header.ah-page-head > h2.ah-title + p.ah-lede + .ah-actions`), **`tabBar()` 264–272** (`div.ah-tabs[role=tablist]` → 2 × `button.ah-tab[data-ap2-action=home-tab][data-key=analyze|saved]`, "Analyze channel" / "Saved channels"; saved is active when `tab==='detail'`).
- Tracker bridge: `canonicalStages()` 336, `donePrefix()` 348–357, **`trackerMarkup(esc)` 359–366** → `ControlRoom.tracker.markup(ui.live)` (fallback: bare `.ar-tracker > .ar-progress-msg`), **`paintTracker()` 367–376** → `#ap2-root .ar-tracker` → `ControlRoom.tracker.update(el, ui.live)`.
- Live events: `subscribeStageEvents()` 379–390 (one `onAutopilotEvent` subscription), `onAutopilotStageEvent(evt)` 391–447 — accepts only `type==='stage'`, drops when `!live.active || live.finished`, matches `actionId`/`channelId`, drops stale `at < startedAt`, dedupes `key:status`, **complete→running and failed→anything are refused**, progress = `donePrefix/8`, then `paintTracker()` in place.
- `beginTracker` 449–460, `finishTracker` 461–522 (reconciles engine `stages` with observed events; unreported → `pending`), `failTracker` 523–530, `resetTracker` 531–537, `completeRun` 541–553, `focusAnalyze()` 554–564, `isRunning()` 565.
- **`analyzeView(esc)` 567–615**: `section.ah-hero > .ah-hero-icon(radar) + .ah-hero-main` → `h3.ah-hero-title` "Analyze a YouTube channel" · `p.ah-hero-note` · `label.ah-field.ah-hero-field > span.ah-label` "YouTube channel URL" + `.ah-input-row` → **`input#ap2-home-source.ah-input[data-ap2-action=home-source]`** (placeholder `https://www.youtube.com/@channelname`, disabled when busy) + **`button[home-analyze]` "Analyze channel"** `.ah-btn.ah-btn-primary.ah-btn-lg` (label "Analyzing…" + disabled when busy) · `p.ah-hint` "Takes a few seconds. The channel is saved automatically and appears under Saved channels." · error/success alerts · `ui.step` progress · **`trackerMarkup(esc)`** · `details.ah-advanced` "Advanced setup defaults" (videos / transcripts / perDay / aspect / run defaults: test mode, Bing, Google Images / visual sources) ‖ `section.ah-guide` "What happens next" `ol.ah-steps` (Research / Angle / Ideas & template). **No preview element anywhere.**
- **`channelCard(esc,c,state)` 617–645**: `article.ah-channel-card > .ah-channel-logo` (initial letter) `+ .ah-channel-body` → `h3.ah-channel-name` + status chip (`c.status` or **"needs setup"**) + `p.ah-channel-meta` ("{handle} · N videos researched · N ideas · N jobs" or "… · Ready to research — open View channel to continue") + `.ah-channel-actions`: **"Start"** `[home-channel-start]` primary sm (play; "Starting…" + `is-busy` + disabled while `startBusyId===id`) · **"View channel"** `[home-view]` primary sm (eye) · **"Create video"** `[home-create]` secondary sm (plus) · **"Delete"** `[home-delete]` ghost sm (trash-2) — replaced by **"Confirm delete"** (danger) + **"Cancel"** when `confirmDelete===id` · then `trackerMarkup` if `live.channelId===id || stageChannel===id`.
- **`savedView` 647–659**: empty → `section.ah-empty` ("No saved channels yet" + button `[home-tab data-key=analyze]` "Analyze a channel"); else `section.ah-saved-head` ("N saved channel(s)" + hint + **"Add channel"** `[home-analyze-open]`) + `div.ah-channel-grid` (minmax 340px).
- `inspector(esc, rows)` 660–664 → `.ah-inspector > .ah-inspector-row > span + strong` (`'—'` fallback).
- `ideaCard` 665–676, `templateGallery` 678–736 (preview-only, `stg-*` shared UI), `avatarCard` 738–760.
- **`detailView(esc,state,channel)` 762–841**: `.ah-detail > .ah-detail-back` (**"Back to saved channels"** `[home-tab data-key=saved]`) + `pageHead(name, handle, ["Analyze channel" home-analyze-open] + ["Create video" home-create primary] + ["Start daily run" home-run])` + optional `.ah-autopilot-card` tracker + **`section.ah-section-grid`**: `.ah-card.ah-identity` (logo-lg, h3, notes, inspector **Status / Videos per day / Voice / Visual sources / Aspect ratio / Added**) · "Research snapshot" card (+ **"Open research"** `[home-open-legacy data-key=research]`, inspector **Videos studied / Transcripts / Topics / Audience tone / Angle** — counts only) · "Metadata & template" card (+ **"Edit metadata"** `[home-open-legacy data-key=metadata]`, inspector **Title / Audience / Template tone / Shot templates / Structure**) + `.ah-card.ah-format-card` (3 aspect buttons `[home-aspect]`) + "Open a workspace" card → **`.ah-workspace-grid` 9 × `[home-open-legacy]`** (research, transcripts, template, ideas, metadata, thumbnails, channels, jobs, publishing) + "Video ideas" card (+ Show more/less; `.ah-idea-grid` first 4, or empty "No ideas yet. Open Video ideas to generate a fresh set.") + `templateGallery` + `avatarCard` + alerts.
- `render(state, helpers)` 843–857: `div.ah-root > pageHead("Channel workspace", "Turn one competitor channel into a ready-to-publish content line.", ["Open Control Room" home-open-legacy research]) + tabBar() + body`.
- Actions `875–990`: `deleteChannel` (875, `channels-delete`), `queueChannelRun` (885, `run-start`), `setAspectRatio` (890, `channels-update`), **`analyze(helpers)` 913–949** — early return if `busy||startBusyId`; `validSource()`; `beginTracker(helpers,'','Starting Autopilot research...')`; **single awaited `act('channel-research-start', {source, transcriptLimit, videosToStudy, scope:'latest30', testMode, webProviders, visualMode, aspectRatio})`**; on ok → `ui.tab='detail'`, `helpers.setCurrent(id)`, `completeRun(...)`; **`startChannel(helpers,id)` 964–990** → `act('research-start',{id,force:true})`.
- **`onAction` 1261–1396**: `home-tab` (1265) · **`home-source`: `ui.draft.source = el.value` only** (1274–1276) · `home-option` · `home-visual-source` · `home-test-mode` · `home-provider` · `home-analyze` · `home-channel-start` · `home-analyze-open` · `home-view` (sets `tab='detail'`, `setCurrent`) · `home-delete` / `-cancel` / `-confirm` · `home-create` (→ `openCreateVideo`, toast "Opened Create Video with the script, title and visual source prefilled.") · `home-open-legacy` (→ `helpers.openLegacy`) · `home-show-more` · `home-run` · template/aspect/avatar actions.
- `bind(root, helpers)` 1398–1421: visual-source + run-default checkbox sync.
- Dead code: `stageList` (300) is only called by `stageBox` (313), and **`stageBox` and `stageSummary` (320) are never called** (ROUND 45 leftovers).

### 4.4 Scoped helpers — `src/app/assets/js/control-room.js` [A]

- `ANALYSIS_STAGES` **9–18** (8): research "Researching channel" · transcripts "Preparing transcripts" · script_template "Generating script template" · video_ideas "Generating video ideas" · metadata "Generating metadata" · thumbnail_template "Building thumbnail template" · channel_creation "Preparing channel draft" · saved "Saving workspace".
- `stepState` 32–38 (`is-done` / `is-active` / `is-done is-failed` / `is-pending`), `doneCount` 42–52 (contiguous prefix only), `activeIndex` 53–68.
- `tabs.reveal(key)` 76–86 (scrolls the strip; requires `#ap2-root.ar-control-room`).
- **`tracker.markup(state)` 92–123**: `<div class="ar-tracker" data-ar-tracker="1" data-state="{waiting|running|done|failed}" role="status" aria-live="polite">` → `.ar-tracker-head > .ar-tracker-title "Autopilot progress" + .ar-tracker-count "n/8"` → **`.ar-bar > i[style="width:X%"]`** → `<ol class="ar-track">` of `<li class="{state}" data-stage>` → `.ar-step-num` (digit) + `.ar-step-label` + optional `.ar-step-detail` → `.ar-progress-msg`.
- **`tracker.update(el,state)` 125–155**: in-place — bar width, count, each row's `className`, label/detail text, message, `data-state`.
- `status.text` 158–168; `motion.reduced/onChange` 169–180; export 189.

### 4.5 CSS locations & scoping [A]

**`src/app/assets/css/autopilot-home.css`** (≈440 lines) — header 1–5 states isolation relies on the `.ah-*`/`.an-*` prefix, **not** a `#ap2-root` wrapper.

| Lines | Content | Scoped to `#ap2-root`? |
|---|---|---|
| 7–19 | `--ah-*` tokens on `#ap2-root, #view-analytics` | yes |
| **22–23** | `#ap2-root > .ap2-tab-bar { display:none }` · `#ap2-root > .ap2-panel:not([data-ap2-panel="home"]) { display:none !important }` | yes — **DEAD** (direct-child) |
| **37–41** | `#ap2-root.show-legacy > .ap2-tab-bar { display:flex }` · `… > .ap2-panel[home] { display:none !important }` · `… > .ap2-panel:not(home) { display:none !important }` · `….active/.is-active { display:block !important }` | yes — **DEAD** (direct-child) |
| 45–68 | `.ap2-back-home` base + `#ap2-root.show-legacy > .ap2-back-home` | matches (direct child) but overridden by `control-room.css:285 display:none !important` |
| 70–72 | unwrap home `.ap2-card`/`.ap2-card-body` | yes — **DEAD** (direct-child) |
| 72–78 | `.ah-root`, headings, `.ah-page-head`, `.ah-title`, `.ah-lede`, `.ah-actions` | **no** |
| 79–111 | `.ah-btn` (+`:hover/:active/:focus-visible/:disabled`), **96–106 `#ap2-root .ah-btn-primary`**, `.ah-btn-secondary/-ghost/-danger/-lg/-sm` | mixed |
| 112–122 | `.ah-chip`, `.ah-chip-status`, `.ah-chip-score`, `.ah-hint`, `.ah-section-title`, `.ah-subhead` | no |
| **125–131** | **`.ah-tabs`** (flex, border-bottom) · **`.ah-tab`** · `:hover` · **`.ah-tab.active`** | no |
| 134 | `#ap2-root .ah-root:has(> .ah-detail) > .ah-tabs { display:none }` (tabs hidden on detail) | yes |
| **137–144** | **`.ah-hero`**, `.ah-hero-icon`, `.ah-hero-title` (20px), `.ah-hero-note` | no |
| 145–153 | `.ah-field`, `.ah-label`, `.ah-input-row`, `.ah-input` (+`::placeholder`, `:focus`) | no |
| 183–209 | `.ah-switch*` | no |
| 210–216 | `.ah-alert(-error/-success)`, `.ah-progress` + **`@keyframes ah-spin` (216)** | no |
| 217–241 | `.ah-advanced*`, `.ah-visual-*` (reduced-motion 241) | no |
| 243–256 | `.ah-format-grid/-btn`, `.ah-guide`, `.ah-steps` | no |
| 259–267 | **`.ah-saved-head`**, **`.ah-channel-grid`** (auto-fill 340px), **`.ah-channel-card`** (48px + 1fr), `.ah-channel-logo`, `.ah-logo-lg`, `.ah-channel-heading/-name/-meta/-actions` | no |
| 271–288 | `.ah-stage-*` (ROUND 45; unused markup), `.ah-btn.is-busy` (287) | no |
| 290–294 | `.ah-empty`, `.ah-empty-small` | no |
| 300–315 | `#ap2-root .ah-detail-back` (+`::after` full-width hairline) | yes |
| 316–327 | `.ah-section-grid` (3 cols), **`.ah-card`**, `.ah-identity`, **`.ah-inspector`**, `.ah-inspector-row`, `.ah-workspace-grid`, `.ah-btn-workspace` | no |
| 329–361 | `.ah-idea-*`, `.ah-template-*`, `.ah-count` | no |
| 364–382 | `.ah-avatar-*` | no |
| 407, 434 | `.an-loading`, reduced-motion | no |

**`src/app/assets/css/control-room.css`** (≈711 lines) — every rule scoped `#ap2-root.ar-control-room …`.

| Lines | Content |
|---|---|
| 285 | `#ap2-root.ar-control-room > .ap2-back-home { display:none !important }` ("Legacy back affordance is replaced by the always-visible tab strip.") |
| **288–315** | `.ar-tracker` (padding 12/16, radius 12, `--ar-surface-2`), `.ar-tracker-head`, `.ar-tracker-title`, `.ar-tracker-count` |
| **316–330** | `.ar-bar { height:8px; radius 999; bg --ar-surface-3 }` · **`.ar-bar > i { width:0; background:var(--ar-primary); transition: width 220ms ease }`** |
| **331–364** | `.ar-track` (single-column grid, gap 8) · `.ar-track li` (flex, 28px min-height, `--ar-muted`, **no transition**) · `.is-pending` · `.ar-step-num` (22px circle, digit) · `.ar-step-label` · `.ar-step-detail` |
| **365–379** | `.is-active { --ar-text }` · `.is-active .ar-step-num { border/color --ar-primary }` · **`.is-active .ar-step-num::after { inset:-4px; 2px ring; border-top-color --ar-primary; animation: arStepSpin 1s linear infinite }`** |
| 380–385 | `.is-done { --ar-text }` · **`.is-done .ar-step-num { bg/border --ar-success; color --ar-primary-ink }`** |
| 386–389 | `.is-failed` (error colours) |
| 392–401 | `.ar-progress-msg`; `[data-state=failed|done] .ar-progress-msg` colours |
| 192–270 | `.ar-tabbar` (nowrap, overflow-x auto, thin scrollbar), `.ar-tab` (44px, `::before` number badge), `[aria-selected=true]/.is-active`, focus rings |
| 273–282 | `.ar-panels`, `.ar-panels > .ap2-panel` |
| **615–617** | **`@keyframes arStepSpin { from 0deg to 360deg }`** |
| 703–710 | `prefers-reduced-motion`: `transition:none` on bar/tabs/rail, **`animation:none` on the ring** |

**`src/app/assets/css/autopilot-v2.css`** (≈2853 lines): tab bar 128–146 & 198–208 (sticky, scroll-snap) · tabs 148–196 · **panel visibility 213–222**: `#ap2-root [id^="ap2-panel-"], .ap2-panel {display:block}` (215) · `:has()` hides non-active panels (216–219) · **`[hidden] { display:none !important }` (220–221)** · `.ap2-tab[hidden] { display:none !important }` (222) · **show-legacy 2784–2822 — all `>` direct-child → DEAD** (incl. accent bar on `.ap2-card-head`, `overflow-x:clip`). No `.ap2-home-tab` rule anywhere.

---

## 5. Part C — Precise answers

### C1. What is shown first when the sidebar item is clicked? What does `show-legacy` do?

**Shown first: the Research legacy tab (not home).** [A, high]

Trace: sidebar `onclick="showView('autopilot')"` → `showView()` `index.html:2705` → `if (name === 'autopilot') { if (window.AutopilotUI2 && typeof window.AutopilotUI2.load === 'function') { AutopilotUI2.load(); } … }` `index.html:2780–2782` → `load()` `autopilot-v2.js:136` → `init()` 117 → **`_setTab(this._tab, true)` 132 with `_tab = 'research'` (91)** → `autopilotState()` → `_renderAll()` 446. Static HTML also pre-marks `#ap2-panel-research` with `is-active` (`index.html:2259`) and `#ap2-panel-home` with `hidden` (2258). The "Overview" tab button carries the `hidden` attribute (2242) and `_setTab` never clears it; `autopilot-v2.css:222` enforces `display:none!important`. Home is reached only via `#ar-rail-home` (2235 → `_setTab('home')`, 609–614) or `#ar-rail-add` (2232 → 597–607). Startup with `#autopilot` hash follows the same `showView('autopilot')` (`index.html:3396–3398`). `_tab` lives on the singleton `UI`, so after a visit to home, re-entering the view shows home again (no reset in `load()`).

Harness corroboration: every real-Electron harness has to *force* home by clicking the hidden `[data-ap2-tab="home"]` button after `showView('autopilot')` (`qa-autopilot-home-visual.js:165–170`, `qa-autopilot-home-interactions.js:85`, `debug-home-ui.js:35`), and `qa-autopilot-home-interactions.js:88` asserts `control-room-tabs-visible` = `#ap2-tabs` display ≠ none **and 14 `[data-ap2-tab]` buttons** — i.e. the legacy strip is expected to remain visible on home.

**`show-legacy`:** added only in `helpers.openLegacy()` `autopilot-v2.js:298` (triggered by `home-open-legacy` buttons: "Open Control Room", "Open research", "Edit metadata", and the 9 "Open a workspace" buttons — `ap-home.js:1338–1341`); removed in `helpers.showHome()` 305, `#ap2-back-home` click 588, `AutopilotUI2.showHome()` 689. **DOM effect:** only `#ap2-root.classList` toggles; the real switch is `_setTab(key)` on the next line. **CSS effect in the real app: none.** All `.show-legacy` rules use `#ap2-root.show-legacy > .ap2-tab-bar` / `> .ap2-panel…` (`autopilot-home.css:37–41`, `autopilot-v2.css:2784–2822`), but `.ap2-tab-bar` and `.ap2-panel` are descendants of `.ar-layout > .ar-workspace` (`index.html:2228/2237`), not children of `#ap2-root`. The single matching rule (`> .ap2-back-home`, `autopilot-home.css:52–57`) is overridden by `control-room.css:285` (`display:none !important`) and the button's `hidden` attribute. [A, high — static; see §8 for a 10-second DOM check]

Same dead-pattern applies to the "home mode" rules meant to hide the legacy strip and panels (`autopilot-home.css:22–23`): the intended design (comment 19–21: "Normal Autopilot home mode shows only the Home panel and hides the legacy tab strip entirely") is **not what the real DOM gets**. Visibility is actually produced by `_setTab` + `autopilot-v2.css:216–221`.

### C2. Live channel-info preview? Channel-level IPC?

**No preview on home.** [A, high] `analyzeView` (`ap-home.js:567–615`) renders no preview node; the `home-source` action (`ap-home.js:1274–1276`) is `ui.draft.source = el.value` — no debounce, no IPC, no `input` listener in `bind()` (1398–1421). `validSource()` (205–216) only runs when Analyze is clicked.

IPC inventory [A]:
- **Video-level:** `electronAPI.youtubeInfo(url)` → `ipcRenderer.invoke('youtube-info')` `preload.js:80` → `main.js:1597` → `videoDubber.info(url)` `src/engine/videoDubber.js:96–106` — yt-dlp `--no-playlist --skip-download --print "%(title)s\t%(channel)s\t%(duration)s\t%(thumbnail)s"` → `{title, channel, duration, thumbnail}`. Regex gate accepts any `youtube.com|youtu.be` URL (incl. channel URLs) but the output is per-video. Used by Niche Copier (`tools.js:333`) and Dub (`tools.js:148`). Whether it returns anything useful for a channel URL is **untested** (§8).
- **Channel-level:** `electronAPI.ytDataChannelLookup({source})` → `'yt-data-channel-lookup'` `preload.js:76` → `main.js:984–997` → `youtubeDataApi.lookupChannel(source, key)` `src/engine/youtubeDataApi.js:118` → **`{ ok, channel:{ id, handle, title, description, subscribers, videoCount, thumbnail, publishedAt } }`** (`youtubeDataApi.js:65–74`), or `{ok:false, code:'missing'}` when no YouTube Data API key is saved (`main.js:991`). **Zero call sites in `src/app/**`** (grep). Only harnesses stub it (`qa-round55-control-room.js:182`, …). So a channel-info IPC exists and has every field a Niche-style card needs (thumbnail, handle, subscriber/video counts), but it is key-gated and unwired.
- Research enrichment (`main.js:1302–1333`, `autopilotEnrichResearch`) happens inside `autopilot-action` on Analyze, not as a preview.

### C3. Saved-channel card buttons — is there an "AI" button?

**Buttons on `.ah-channel-card`** (`ap-home.js:630–639`): **Start** (`home-channel-start`, `.ah-btn-primary ah-btn-sm`, play icon) · **View channel** (`home-view`, primary, eye) · **Create video** (`home-create`, secondary, plus) · **Delete** (`home-delete`, ghost, trash-2) → swaps to **Confirm delete** (danger) + **Cancel** (ghost). Card header shows initial-letter logo, name, status chip, meta line. **There is no "AI" button** (no action name containing "ai" in `onAction` 1261–1396; grep "AI" in ap-home.js only hits copy such as "AI Images"). The saved-view header adds **"Add channel"** (`home-analyze-open`, 657). [A, high]

### C4. Does the detail view show all phase outputs inline?

**No — summary rows + buttons that open legacy tabs.** [A, high] `detailView` (`ap-home.js:762–841`):

| Phase output | Inline on detail? | Evidence |
|---|---|---|
| Identity / schedule / voice / visual sources / aspect / added | 6 inspector rows | 789–798 |
| Videos researched | **count only** ("Videos studied") | 803 |
| Transcripts | **count only** | 804 |
| Topics / audience tone / angle | count + 2 labels | 805–807 |
| Script template | **tone + structure label only** ("hook → problem → payoff → CTA") | 813–816 |
| Metadata | **Title + Audience only** | 814–815 |
| Thumbnail template | **no** — only "Thumbnail template" button in workspace grid | 829–833 |
| Channel / brand draft | **no** — only "Channel creation" button | 831 |
| Video ideas | **yes** — idea cards (first 4, Show more) | 835–841 |
| Shot templates | preview-only gallery (not an output) | 841 |
| Presenter avatar | card | 841 |
| Tracker | only while `live.channelId === cid` | 776–782 |

Escape hatches: "Open research" (802), "Edit metadata" (812), and the 9-button "Open a workspace" grid (826–834) all call `helpers.openLegacy` → legacy tab + `show-legacy`. Contrast with Niche `view()` (`tools.js:523–535`) which renders the **entire** `analysisHtml` inline with a Back button and no tab jumps.

### C5. Is the tracker animated in the real app?

**Yes.** [A, high] `control-room.css:371–379` spins a ring around the active row's digit (`arStepSpin`, keyframes 615–617); `.ar-bar > i` transitions width over 220 ms (323–330); rows change colour instantly (no transition declared on `.ar-track li`, 339–347). `prefers-reduced-motion` disables both (703–710). JS keeps the node alive across refreshes (`autopilot-v2.js:456–483`) and updates it in place on every `stage` event (`ap-home.js:391–447` → `paintTracker` 367 → `control-room.js:125–155`). Events are real: `main.js:1151–1177 emitAutopilotStage()` sends `{type:'stage', actionId, channelId, stage, status, label, detail, at}` over `autopilot-event` → `preload.js:177 onAutopilotEvent`. `qa-round55-control-room.js` asserts `animation-active-during-tracker-capture`, `tracker-single-active-row`, `tracker-reached-done-state` (lines 596–630).

**Visual gaps vs Niche tracker:** vertical 8-row list vs horizontal 4-step track (`.niche-track` 5-col grid, `index.html:111`); digit stays visible (ring around it) vs digit → **spinner → lucide check** swap (118–123); **no pulse** (Niche `ntPulse` box-shadow ring, 117/127); **no row colour transition** (Niche `transition:color .3s`, 112) and **no badge transition** (`.nt-dot transition:all .3s`, 113); bar flat `--ar-primary` 8 px 220 ms vs gradient + glow 6 px 600 ms (110). CR correctly honours reduced-motion; Niche does not.

### C6. Disabled controls / "not available" copy in home?

[A] In `ap-home.js`: Analyze input + button disabled and relabelled **"Analyzing…"** while `ui.busy` (576–579); Start → **"Starting…"**, `is-busy`, disabled while `startBusyId===id` (630–632); `.ah-btn:disabled { opacity:.55; cursor:not-allowed }` (`autopilot-home.css:91`), `.ah-btn.is-busy { opacity:.65; cursor:progress }` (287). Silent early-returns when busy (`analyze` 914, `startChannel` 965). Copy: chip **"needs setup"** + "Ready to research — open View channel to continue" (624–627); "No ideas yet. Open Video ideas to generate a fresh set." (838); "All existing Autopilot tools stay available here." (827); "Autopilot running…" (318). In `autopilot-v2.js`: **"This section is not available."** (29, module missing), "Autopilot is unavailable in this build. Please use the desktop app." (27), "This section could not be rendered." (479), "Loading Autopilot state…" (144), "Working…" (312). In `index.html:2788–2794`: "Autopilot UI v2 failed to load. Refresh the app or reinstall to restore the Autopilot Control Room." Hidden: `#ap2-back-home` permanently (CSS + `hidden`), "Overview" tab permanently. **`#ap2-root.is-busy`** is toggled (435–438) but **no CSS rule targets it** (only `.ah-btn.is-busy`) → no busy overlay/indicator on the shell.

---

## 6. Part D — Test-harness inventory

All "real-Electron" harnesses below are **Electron main-process scripts** (`electron scripts/x.js`): they create a `BrowserWindow`, load the real `src/app/index.html` with the real `preload.js`, real `ota/master-keys.js` hook and real `src/engine/autopilotEngine.js`, and **replace `main.js` by registering `ipcMain.handle` stubs**. None uses Playwright `_electron.launch`. `ELECTRON_RUN_AS_NODE` must be unset (scripts hard-fail or Electron starts as Node). Windows: `node_modules\.bin\electron.cmd` exists; binary `node_modules\electron\dist\electron.exe` exists.

| # | Script | Run command (from repo root) | Env vars | What it stubs / seeds | Screenshots |
|---|---|---|---|---|---|
| 1 | **`scripts/qa-round55-control-room.js`** (≈920 lines) — *best for tracker/visual check* | `Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue; $env:VARIETY_QA_STATE='populated'; $env:VARIETY_QA_LABEL='round55'; $env:VARIETY_QA_DIR='D:/Downloads/Vidpluse/screenshots/after/round55-control-room'; node_modules\.bin\electron.cmd scripts\qa-round55-control-room.js` (POSIX form in header 5–9) | `ELECTRON_RUN_AS_NODE` (must be unset, 18–21) · `VARIETY_QA_DIR` (default `screenshots/after/round55-control-room`, 33) · `VARIETY_QA_LABEL` (34) · `VARIETY_QA_STATE` (35) · `VARIETY_R55_PACING_MS` (58, default 400) | Real engine + real `jobQueue`/`videoSettings` (109–121). ~45 startup channels stubbed (150–185) incl. `niches-list`, `yt-data-channel-lookup → {ok:false,code:'no-key'}`. **`autopilot-action` boundary stub (186–216) calls real `engine.dispatch` and paces the engine's real `stage` events to the renderer via `webContents.send('autopilot-event')` (102–141)** so a *running* tracker frame can be photographed. Isolated temp `settings/jobs/userdata`. | `tracker-running-1440.png`, `tracker-done-1440.png` (559, 591) + 1440/768/375 captures; evidence JSON with sha256 per shot (901–922); reduced-motion emulation (504, 677–696). Checks include `tracker-rendered-eight-stages`, `tracker-single-active-row`, `animation-active-during-tracker-capture`, `running-and-done-screenshots-distinct`. |
| 2 | **`scripts/qa-autopilot-home-visual.js`** (≈420 lines) — home/detail/Analytics visual | `Remove-Item Env:ELECTRON_RUN_AS_NODE …; node_modules\.bin\electron.cmd scripts\qa-autopilot-home-visual.js` | `VARIETY_QA_DIR` (default `%TEMP%\vp-variety-ui`, 27) · `VARIETY_QA_LABEL` (28) · `VARIETY_QA_STATE` (29; `populated` seeds 3 demo channels 35–45 and runs `channels-research → transcripts-select → angles-suggest → niche-pick → ideas-generate → run-start` 125–144) | ~35 startup channels (50–114); `autopilot-state/action` → real engine. Navigates: load `index.html` hash `autopilot` → `showView('autopilot')` + click hidden `[data-ap2-tab="home"]` (165–170) → click `[data-ap2-action="home-tab"][data-key=analyze|saved]` / `[data-ap2-action="home-view"]` (48–52). **Injects `ANIMATION_OFF` (119–124): `animation:none!important; transition:none!important` → not usable for motion checks.** | `${name}_${viewport}_${STATE}_${LABEL}.png` (326) at 1440×1000 / 768×1000 / 375×900 (53–55); `${LABEL}-${STATE}-metrics.json` (413); overflow / clipped-button / tab-strip-scroll assertions (415–425). |
| 3 | **`scripts/qa-autopilot-home-interactions.js`** (≈165 lines) — home behaviour | `Remove-Item Env:ELECTRON_RUN_AS_NODE …; node_modules\.bin\electron.cmd scripts\qa-autopilot-home-interactions.js` | none beyond unset `ELECTRON_RUN_AS_NODE` (sets `VIDPULSE_SETTINGS_DIR` itself, 11) | ~45 channels (20–54) with real engine; seeds 1 channel (16–19). Forces home via hidden tab click (85). PASS/FAIL: `home-module-rendered`, `control-room-tabs-visible` (strip visible + 14 tabs), `saved-view-cards`, `saved-view-actions` (view/create/delete), `detail-view-opened`, `detail-workspace-buttons` (≥8 `home-open-legacy`), gallery preview-only + 8 categories, template toggle, Create Video prefill (title/script/shot-direction), delete flow, analyze → `.ah-detail`. | none |
| 4 | **`scripts/test-round55-control-room.js`** (≈535 lines) — static contract | `node scripts/test-round55-control-room.js` | none | Pure Node, reads source files (`FILES` 23–39), asserts CONTRACT.md ROUND 55 target (tabs 41–55, stages 57+, …). No Electron, no writes. | none |
| 5 | `scripts/debug-home-ui.js` (≈85 lines) — DOM probe | `node_modules\.bin\electron.cmd scripts\debug-home-ui.js` | none (sets `VIDPULSE_SETTINGS_DIR`) | 22 channels (15–26) with real engine; seeds 1 channel; forces home → saved → `home-view`; dumps computed-style chain JSON for `#ap2-panel-home` (45–80). | none |
| 6 | `scripts/qa-autopilot-visual.js` (≈355 lines) — older sibling of #2 | same pattern (`VARIETY_QA_DIR/LABEL/STATE`) | same | Legacy tabs incl. `home` + Analytics; `ANIMATION_OFF`. | same naming scheme |
| 7 | `scripts/qa-autopilot-workspaces-visual.js` | `electron.cmd scripts\qa-autopilot-workspaces-visual.js` | `VP_UI_PHASE=before|after` (45) · `VP_BASELINE_WORKSPACES_BROKEN=1` (52) · `VP_BASELINE_AP_BROKEN=1` (53) | focused-workspace (legacy panel) visuals | `screenshots/{before,after}/autopilot-workspaces/` |
| 8 | `scripts/qa-autopilot-channel-e2e.js` | `electron.cmd scripts\qa-autopilot-channel-e2e.js` | `VIDPULSE_YT_DATA_API_KEY` (29, optional) | `yt-data-channel-lookup` wired to **real** `youtubeDataApi.lookupChannel` (173–174); PNG via `capturePage` (162) | temp OUT dir |
| 9 | `scripts/cdp-shot.js` (27 lines) — **real `main.js`, zero stubs** | `node scripts/cdp-shot.js <name>` against an app started with `VIDPULSE_ANTIDETECT_DEBUG_PORT=9222` (`main.js:301–305` appends `--remote-debugging-port`) | app-side env above | none — attaches over CDP `Page.captureScreenshot` (10–20) | `screenshots/after/round44-real-app/<name>.png` |
| 10 | `scripts/qa-antidetect-real-proxy-playwright.js` — **only `playwright-core` user** | `node scripts/qa-antidetect-real-proxy-playwright.js` | `VIDPULSE_ANTIDETECT_DEBUG_PORT` (171–174) · `VP_AD_REAL_ROOT` (177) | **spawns the real app** `node_modules/electron/dist/electron.exe . --dev` (183), then `chromium.connectOverCDP('http://127.0.0.1:<port>')` (202, 334). Antidetect-focused, but it is the working template for a zero-stub Playwright-driven run. | evidence JSON |

**Playwright / Electron facts:** `node_modules/playwright-core` present, version **1.65.1** (`package.json` devDependency `^1.56.1`); `playwright` (full) not installed; `electron ^33.2.1`. Grep of `scripts/**` for `_electron.launch|_electron.connectOverCDP|electron.launch` → **0 hits**; only `chromium.connectOverCDP` in #10 and raw CDP in #9 / `round44-cdp-apply.js:22`.

**Recommendation for a real-Electron visual check of Niche vs Control Room home:** copy `qa-round55-control-room.js` to a lead-owned script (do not edit the QA-owned one), keep its stubs + paced stage events, and add a pass that calls `showView('niche')`, types a URL into `#niche-url` (stub `youtube-info` to return `{ok:true,title,channel,duration,thumbnail}`), fires a few `niche-progress` events to photograph the Niche tracker mid-run, then switches to `showView('autopilot')` + home for the side-by-side. If a zero-stub run is required, launch the real app with `VIDPULSE_ANTIDETECT_DEBUG_PORT=9222` and drive it with `chromium.connectOverCDP` as in #10 (or screenshot with #9); note that in that mode a real Analyze needs the real AI/YouTube stack.

---

## 7. Gap list — Niche Copier → Control Room home (ordered by impact)

1. **Landing + double tab strip.** Home is not the first view (C1); the 13-tab legacy strip stays visible with no active tab on home (dead rule `autopilot-home.css:22`). Niche shows a single 2-tab pill strip. Fix candidates: make `_tab` default to `'home'` on first `load()`/rail click, and re-key the strip-hiding rule as `#ap2-root .ar-workspace > .ap2-tab-bar` (or toggle a class in `_setTab`) — *inference only; not applied*.
2. **No live channel preview.** Add a `.yt-info`-style card under the URL input with a 500 ms debounce (`tools.js:299–306`), fed by `ytDataChannelLookup` (key-gated) with `youtubeInfo` as fallback — or accept that no key means no card. Stale-guard pattern: `tools.js:334`.
3. **Tracker visual language.** Horizontal stepper with `.nt-dot` (digit → `.nt-spin` → lucide check), `ntPulse` ring, `transition:color .3s` on rows, gradient glow bar 600 ms (`index.html:108–128`) vs CR vertical list/ring/flat bar. Also Niche lacks the reduced-motion guard CR has — keep CR's guard when porting.
4. **Detail depth.** Niche renders the full analysis inline with `<details class="niche-sec">` sections (`.niche-kv`, `.niche-quote`, `.niche-timeline`, `.niche-steps`) + Back; CR shows 16 summary rows and 11 legacy-tab buttons (C4). Lead needs the channel's `research.videos`, `transcripts[].text`, `template`, `metadata`, thumbnail/brand drafts rendered inline.
5. **Saved card.** Niche card = thumbnail 96×54 + name + source title + date + [Create video on this][eye][trash]; CR card = initial letter + status chip + meta + 4 text buttons, no thumbnail (C3). Status chip "needs setup" has no Niche counterpart.
6. **Chrome around the panel.** CR home adds "Channel workspace" page head + "Open Control Room" ghost button (`ap-home.js:850–853`) and a "What happens next" guide (612–615); Niche has only title + "All tools" back.
7. **Dead CSS / dead code to be aware of before restyling:** `autopilot-home.css:22–23, 37–41, 70–72`; `autopilot-v2.css:2784–2822`; `#ap2-root.is-busy` unstyled; `stageBox`/`stageSummary` unused (`ap-home.js:313–334`).
8. **Copy/animation parity:** Analyze button label "Analyze channel" vs "Analyze niche"; CR hint "Takes a few seconds…" vs Niche "…30 s to 3 min"; CR has Advanced-setup `<details>` Niche lacks (keep).

---

## 8. 待证项 (unverified — do not treat as findings)

1. **Runtime confirmation of the dead `>` selectors.** Static reading is unambiguous, but a 10-second check settles it: in the real app run `getComputedStyle(document.querySelector('#ap2-tabs')).display` while on home → expect `'flex'` (strip visible), and `document.querySelector('#ap2-tabs').parentElement.id` → `'ap2-root'` would falsify the finding. `debug-home-ui.js` already prints the ancestor chain for the home panel and can be extended.
2. **Does `youtube-info` return anything for a channel URL?** `videoDubber.info()` (`videoDubber.js:96–106`) passes `--no-playlist --print …` to yt-dlp; behaviour on `youtube.com/@handle` is not exercised anywhere in the repo. Test: `electronAPI.youtubeInfo('https://www.youtube.com/@somechannel')` from DevTools.
3. **Whether `CONTRACT.md` ROUND 55 still specifies "home hides the legacy strip"** — the CSS comment (`autopilot-home.css:19–21`) says so, but CONTRACT.md was not read for this report. If the contract changed to "always-visible strip" (`control-room.css:284` comment says exactly that), then items 1 and 7 of §7 are intentional, not bugs.
4. **Whether `UI._tab` persistence is relied upon by any flow** (e.g. Analytics "open-autopilot", `channel-analytics.js:133`) before changing the default landing.

## 9. Suggested next steps

1. Run `debug-home-ui.js` (or add two `executeJavaScript` probes to the recommended harness) to confirm §8-1 and capture one real screenshot of home-with-strip for the lead.
2. Decide the contract question (§8-3) first — it determines whether the fix is "default to home + hide strip" or only "default to home".
3. Prototype the preview card against `ytDataChannelLookup` with the `{ok:false, code:'missing'}` path rendering nothing (no error copy), mirroring `showInfo`'s stale-guard.
4. Port the tracker look by reusing `.ar-tracker` markup (already stable and tested) and restyling `control-room.css:316–389` toward the `.niche-bar/.niche-track/.nt-dot` values in `index.html:108–128`, keeping the `prefers-reduced-motion` block at 703–710.

## 10. Search log (rounds)

| Round | Where | Terms | Hit |
|---|---|---|---|
| 1 | `src/app/assets/css/**` | `\.niche-…|\.nt-…` | **0** → led to inline-style discovery |
| 2 | `src/app/**/*.{css,html}` | `nt-spin|niche-bar|niche-track|niche-tabs` | `index.html:82–180` |
| 3 | `src/app/assets/css/**` | `arStepSpin|\.ar-tracker|\.ar-track|\.ar-step-|\.ar-bar|@keyframes ar-` | `control-room.css:288–401, 615–617, 703–710` |
| 4 | `src/app/assets/css/**` | `^\.ah-…|^#ap2-root \.ah-…` | `autopilot-home.css` (table §4.5) |
| 5 | `src/app/assets/css/**` | `show-legacy` | home 37–66 · v2 2784–2822 (all `>`) |
| 6 | `src/app/**` + `preload.js` + `main.js` | `youtubeInfo|ytDataChannelLookup|yt-data-channel-lookup|youtube-info|niche-analyze|autopilot-action|autopilot-event` | preload 76/80/83–92/172–177 · main 984–997/1296–1333/1597–1605/1151–1177 · **no renderer caller for `ytDataChannelLookup`** |
| 7 | `src/engine` | `static async info(|lookupChannel(|sanitizeChannel` | `videoDubber.js:96–106` · `youtubeDataApi.js:60–74, 118` |
| 8 | `scripts/**` | `_electron|electron.launch|connectOverCDP|require('playwright-core')|remote-debugging-port|spawn(…electron` | only #9/#10 above |
| 9 | `node_modules/playwright-core/package.json`, `package.json` | — | 1.65.1 installed; `electron ^33.2.1` |
| 10 | `index.html` | `location.hash|hashchange|AutopilotUI2.|_tab|ap2-home-tab|prefers-reduced-motion|\.yt-info` | 2242, 2771, 2781–2782, 3396–3398, 398, 82–86 |
| 11 | `ap-home.js` | `stageBox(|stageSummary(|stageList(` | defined, **never called** |
