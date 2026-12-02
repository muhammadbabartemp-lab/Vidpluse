# UI_CHANGES.md — visual change ledger

Format: `file — what visually changed — who`

## Intake (2026-11-28)
- `screenshots/before/*.png|jpg` — 13 user-supplied desktop screenshots saved with clear tab names — lead.
- `UI_PLAN.md` (new) — design direction, tokens, task graph and ownership — lead.
- `UI_ISSUES.md` (new) — ranked audit findings — lead/auditors.
- `scripts/qa-autopilot-visual.js` (new) — lead-owned real-Electron screenshot harness for 375/768/1440 widths — lead.
- `src/app/assets/css/autopilot-v2.css` — rebuilt the shared token/type scale, added the scoped `ux-*` component vocabulary, heat/transcript/board/settings visuals, responsive rules, focus states, and re-tokenized Add Variety to the shared scale — builder-css.
- `src/app/assets/js/ap-research.js` — replaced the raw heatmap text with visual intensity cells and a best-slot hero line, collapsed long transcript previews into scannable rows with preserved full-text disclosure, and clarified primary/danger actions — builder-research.
- `src/app/assets/js/ap-channels.js` — rebuilt Niche as a guided three-step flow, rebuilt Template as labelled prompt beats with preview, and simplified Channels actions and empty states — builder-channels.
- `src/app/assets/js/ap-content.js` — compacted the Ideas toolbar/stats, converted Metadata validation into a checklist, and moved advanced Thumbnail prompt controls into disclosure — builder-content.
- `src/app/assets/js/ap-ops.js` — introduced a unified Jobs board, clarified Publishing status, improved History/Daily empty states, and reorganized Settings into grouped cards with a sticky primary action — builder-ops.
- `screenshots/before/` and `screenshots/after/` — added real-Electron 375/768/1440 capture sets for all 14 tabs in minimal and populated states — lead.
- Post-fix review found open layout and two functional regressions; UI-024 through UI-039 were logged in `UI_ISSUES.md` and the dedicated fix loop was started — lead.
- `scripts/qa-autopilot-visual.js` — clarified the 14-tab purpose and added tab-strip reachability and off-screen-button metrics to the real-Electron capture output — lead.
- `src/app/assets/js/ap-ops.js` — converted visible ISO timestamps in Run History and Daily History to readable local dates via `dateText()`/`dateCell()` while preserving raw values in `data-date`; added next-step empty states; removed duplicate Publishing status header/tile — fixer-ops.
- `src/app/assets/js/ap-content.js` — replaced raw `Missing {VIDEO_*}` warnings with friendly validation copy, suppressed dash-only idea metadata, made Ideas/Thumbnail empty states point to existing actions, and removed repeated Preview/advanced/panel headings — fixer-content.
- `src/app/assets/js/ap-research.js` — formatted saved research timestamps and transcript filter labels for humans, removed duplicate page titles, and made Research/Transcript empty states name the existing next step — fixer-research-variety.
- `src/app/assets/js/ap-variety.js` — kept "Add channel" as the filled primary and demoted "Add many"/"Import channel" plus secondary utilities to ghost actions — fixer-research-variety.
- `src/app/assets/js/ap-channels.js` — replaced the offline Lucide tree-toggle icon with a local letter badge, restored existing child-channel Open/Research controls, synchronized Template beat fields from structure edits, and reduced Niche to one bright primary per active step — fixer-channels.
- `src/app/assets/css/autopilot-v2.css` — contained the Autopilot subtree width, wrapped all 14 tabs, equalized card/grid rows, fixed wide table/column sizing, added a 12px metadata floor, 44px mobile settings checkboxes, and channel-row wrapping — fixer-css.
- `src/app/assets/css/style.css` — changed the app grid tracks to `minmax(0, 1fr)` and set `min-width:0` on `.app-header`/`.app-main`, removing the remaining uniform 20px mobile overflow without changing markup — lead.
- `screenshots/after/` — recaptured all 14 tabs at 375/768/1440 in minimal and populated states after the fixes (84 PNGs), refreshed metrics, and generated desktop/tablet/mobile contact sheets — lead.
- `src/app/assets/js/ap-content.js` — removed the last offline Lucide glyph from the Thumbnails empty state so it no longer renders as a broken image box — lead final review.
- `src/app/assets/css/autopilot-v2.css` — widened the Add Variety table's final column and allowed its row actions to wrap so all seven columns, including Avatar, fit inside the desktop card — lead final review.
- `scripts/qa-autopilot-visual.js` — fixed stale/mislabeled capture evidence by using one focused window, verifying the active tab, retrying until the compositor frame changes, and checking output paths before writing metrics — lead final review.
- Final gate — 84/84 unique screenshots with correct tab labels and zero overflow; all harnesses PASS (UI 94, variety integration 78, autopilot 25, autopilot-variety 91, stock 16, YouTube 19, Electron flow 23); no `.exe` build was run — lead.
- `src/app/assets/css/autopilot-v2.css` — scoped `color-scheme: dark` and the lime `accent-color` to `#ap2-root` so native checkboxes/radios no longer paint as bright white squares; made Settings checkbox labels inline with their controls — lead.
- `src/app/assets/css/autopilot-v2.css` — final reviewer polish: hid duplicate shell headers where modules own the title, added separators/ellipsis for Research labels, made tables fit or scroll visibly, fixed fixed-layout column widths, and drew themed checkboxes with a visible checkmark — lead.
- Final evidence — 42 screenshots per state (minimal/populated) at 375/768/1440, refreshed contact sheets, and metrics showing 0 body overflow on all tabs/viewports, 14 tabs reachable, 12px minimum text, and no clipped desktop controls. Static checks 94/91/78/all PASS; real Electron flow 23/23 PASS with only the two pre-existing console notices — lead.

## ROUND 13 — Niche Copier-style Autopilot + Analytics (2026-11-29)
- `screenshots/before/niche-copier-reference.png` — user-supplied reference saved — lead.
- `screenshots/before/*_baseline-redesign.png` — 42 fresh baseline captures at 375/768/1440 — lead.
- `scripts/generate-shot-templates.js` (new) — converts videosprint template names/ids into local catalogue data only — generator.
- `src/app/assets/js/shot-templates.data.js` (new) — 2,050 templates across 8 categories — generator.
- `src/app/index.html` — hidden home tab + panel, removed history/daily tabs and panels, Analytics sidebar item/view, script/CSS tags, video title and shot-direction fields — builder-shell.
- `src/app/assets/js/autopilot-v2.js` — added `home` key/default tab and `openLegacy`/`showHome`/`showAnalytics` helpers plus back-to-home control — builder-core.
- `src/app/assets/js/ap-home.js` (new) — Analyze channel, Saved channels and channel detail with idea disclosure, workspace buttons, visual sources and template gallery — builder-home.
- `src/app/assets/js/channel-analytics.js` (new) — renderer-only channel/job/upload dashboard — builder-analytics.
- `src/app/assets/css/autopilot-home.css` (new) — scoped home/detail/gallery/analytics visual system and legacy-tab hiding — builder-css.
- `src/app/assets/js/dashboard.js` — carries chosen title and shot direction into the job payload — builder-shell.
- `src/engine/localPipelineWorker.js` — appends shot direction to image-prompt context and local fallback — builder-backend.
- `scripts/test-autopilot-ui.js` — updated contract for home + 12 legacy tabs in ROUND 13; the count was later reduced to home + 11 in ROUND 19B — builder-tests.
- `scripts/qa-autopilot-home-visual.js` (new) — focused before/after harness for home views and Analytics — lead.
- `src/app/assets/js/ap-home.js` — fixed `buildScript()` for unresearched channels; added Analyze route to detail, needs-setup guidance on saved cards, category preview glyphs, distinct page heading, and explicit en-US dates — lead verification.
- `src/engine/jobQueue.js` — `enqueue()` now prefers the explicit `payload.title` for `job.title` — lead verification.
- `src/engine/localPipelineWorker.js` — added `resolveTitle()`; chosen Create Video title overrides AI/topic titles in `project.json` and the YouTube metadata object — lead verification.
- `src/app/assets/js/youtube-publishing.js` — completed-job datalist options carry the job title and selecting a job prefills an empty Title field — lead verification.
- `src/app/assets/js/channel-analytics.js` — content heading changed to "Channel performance" so it no longer duplicates the global header — lead verification.
- `src/app/assets/css/autopilot-home.css` — template chips wrap instead of clipping, template preview icons are sized, and Analytics stats use a 2-column grid at <=560px — lead verification.
- `scripts/qa-autopilot-home-interactions.js` — corrected the post-delete Analyze-tab transition; final real-Electron run 20 PASS / 0 FAIL — lead verification.
- `scripts/qa-autopilot-home-visual.js` — populated-only seeding, skip detail shots for empty accounts, honest tab metrics; final captures 18 populated + 9 minimal PNGs with no stale/overflow/clipping warnings — lead verification.
- Final gate — syntax checks clean; `test-autopilot-ui` 96/0, `test-autopilot-variety` 90/0, autopilot/YouTube/stock harnesses all PASS, interaction 20/0; three independent screenshot reviewers found no P0 issues and confirmed all six reported defect classes resolved — lead.

## ROUND 14 — YouTube Channels + Connect Accounts (2026-11-29)
- `src/engine/youtubePublishEngine.js` — extended official OAuth engine with `channels.list(mine=true)`, YouTube Analytics `reports.query`, `userinfo` Gmail identity capture, `getChannelInfo()`, `refreshIdentity()` and the analytics host/scope; OAuth remains the channel-info and upload path — builder-oauth.
- `src/engine/youtubeChannelManager.js` (new) — per-Gmail channel registry, upload queue and in-app Google session used only for `channels.insert` workflows; encrypted session storage, `www.youtube.com`-only allowlist, no Playwright and no cookie-file import — builder-creator.
- `main.js` / `preload.js` — added lazy `ytc-*` IPC handlers, `ytc-event` emitter and the matching renderer bridge — builder-ipc.
- `src/app/index.html` — added the YouTube Channels sidebar view with Channel info / Upload video / Create channel tabs and scoped stylesheet — builder-shell.
- `src/app/assets/js/youtube-channels.js` (new) — account selector, scoped info/upload/creator actions, handle validation and progress states — builder-ui.
- `src/app/assets/js/antigravity.js` — added the Gmail/YouTube account card under Connect Accounts using existing OAuth IPC — builder-accounts.
- `src/app/assets/css/youtube-channels.css` (new) — scoped layout and mobile fixes: one-row tabs, wrapping header title, compact Refresh, no horizontal overflow — builder-ui + lead.
- `scripts/test-youtube-channels.js` (new) — static contract harness: no Playwright/cookie files, allowlist, safeStorage, request bodies, OAuth scopes, IPC/bridge, renderer and CSS scoping; 57 PASS — builder-tests.
- `scripts/qa-youtube-channels.js` (new) — real-Electron harness with stubbed IPC: info, upload, creation form, handle validation, channel creation, Connect Accounts card and mobile overflow; 18 PASS — builder-tests + lead.
- `scripts/qa-youtube-channels.js` — fixed stale `jobs-list` stub shape, explicit `S.info` assignment after `ytcInfo`, and the mobile screenshot tab selection — lead verification.
- `scripts/test-autopilot-flow.js` — updated stale Round 11 tab contract to the Round 13 home-first model (13 tabs, 12 visible legacy tools revealed via `show-legacy`, 12-label mobile fixture); Electron QA now 23 PASS — lead verification.
- `UI_ISSUES.md` — logged UI-067..UI-073, all verified — lead.
- Final gate — 107 JS files syntax clean; plain-Node harnesses: antigravity 4, autopilot 45, autopilot-ui 96, autopilot-variety 90, variety-integration 78, local-only 5, runner 10, stock 16, video-settings 10, voice-batch 7, YouTube publish 22, YouTube channels 57 PASS / 0 FAIL; real Electron offline-network 14 PASS, autopilot flow 22 PASS, home interactions 20/20, home visual 18 populated + 9 minimal screenshots, YouTube Channels 18/18 PASS; no `.exe` build run — lead.

## ROUND 15 — Videosprint templates fully consumed (2026-11-29)
- `src/app/assets/js/ap-home.js` — added `templateDirection()`; all 8 selected categories are carried into the Create Video script, `#shot-direction-input` and `#json-custom-prompt`, while `applyTemplates()` still persists every choice under `template.shotTemplates` — lead.
- `src/engine/localPipelineWorker.js` — added `shotDirection()`; the full direction is injected into the Antigravity scene-planning prompt, cloud planner context, AI image prompts, local image-prompt fallbacks, AI video prompts and `project.json` — lead.
- `scripts/test-shot-templates.js` (new) — static contract harness proving catalogue coverage (8 categories / 2,050 templates) and every handoff/render consumption point; 19 PASS — lead.
- `scripts/qa-autopilot-home-interactions.js` — now picks one template from every category, asserts all 8 choices persist and that both the hidden direction field and the handoff script contain all 8 category labels; 22 PASS — lead.
- `src/app/assets/js/youtube-channels.js` — third mobile tab shortened from "Create channel" to "Create"; the panel heading still reads "Create channel" — lead.
- `scripts/test-youtube-channels.js` — tab-label contract updated; 57 PASS — lead.
- `UI_ISSUES.md` — logged UI-074..UI-075, both verified — lead.
- Final gate — 108 JS files syntax clean; 13 static suites PASS / 0 FAIL (4/45/96/90/78/19/5/10/16/10/7/22/57); real Electron offline 14 PASS, autopilot flow 22 PASS, home interactions 22 PASS, YouTube Channels 18 PASS, home visual 18 populated + 9 minimal screenshots; mobile screenshot shows all three YouTube Channels tab labels on one line with no truncation; no `.exe` build run — lead.

## ROUND 16 — App Settings + Connect Accounts & AI Models (2026-11-29)
- `src/app/index.html` — Settings view rebuilt with scoped `sa-*` classes while preserving every ID, label and `onclick` handler; stylesheet link moved after `theme-v2.css`; `showView()` now sets a phone-only `data-short-title` so the header no longer truncates.
- `src/app/assets/css/settings-accounts.css` (new) — graphite, scoped design system: 14px helper/status text, `minmax(0, 1fr)` 2-column account grid, single column on tablet/phone, ≥44px mobile touch targets, `:focus-visible`, no scoped gradients or glow, no horizontal overflow at 375px.
- `src/app/assets/js/antigravity.js` — Connect Accounts cards rebuilt with one primary per section, unified account taxonomy, labelled selects, `aria-label` on the toggle, and inline `ag-save-status` (Saving… / Saved / failure); all original IPC actions and IDs preserved.
- `scripts/qa-settings-accounts-visual.js` — fixed empty-state seeding and exclusive view switching; adds `WRONG_VIEW` assertion; recaptured 12 before/after screenshots at 375/768/1440 for populated and empty states.
- `scripts/test-settings-accounts-ui.js` (new) — 42 static contract checks covering preserved IDs/handlers, scoped CSS, 14px text, 44px targets, labels, focus, header short-title and stylesheet order.
- Harness repairs found during the full gate: `scripts/test-youtube-channels.js` and `scripts/qa-youtube-channels.js` now accept the redesigned lowercase Gmail/YouTube card label; `scripts/qa-autopilot-visual.js` updated from the removed 14-tab layout to the current Overview-first 13-key contract and ignores intentional horizontal table scrollers; `scripts/test-local-only.js` is run with plain Node.
- `src/app/assets/css/autopilot-v2.css` — real UI fix: `[data-ap2-tab][hidden]` now stays hidden because `.ap2-tab { display:inline-flex }` was overriding the `hidden` attribute.
- `UI_ISSUES.md` — logged UI-076..UI-091; all closed (UI-082/UI-084 documented as accepted, the rest verified).
- Final gate — syntax 116 JS files / 0 failures; 14 static suites PASS / 0 FAIL; Electron offline-network, autopilot flow, home interactions, YouTube Channels, home visual, full Autopilot visual and variety visual all PASS / 0 FAIL; Settings/Connect visual captures reviewed at 375/768/1440; no `.exe` build run.

## ROUND 17 — Anti-detect browser workspace (in progress)
- `UI_PLAN.md` — added ROUND 17 design concept, tokens, layout, component list, task graph and acceptance — lead.
- `UI_ISSUES.md` — logged UI-091..UI-097 covering corrupt Round 16 evidence and the new view's focus/touch/storage/security/honesty constraints — lead.
- `scripts/qa-antidetect-baseline.js` (new) — real-Electron baseline harness; captures the sidebar with the drawer open at tablet/mobile — lead.
- `screenshots/before/antidetect-shell_desktop_before.png`, `antidetect-shell_tablet_before.png`, `antidetect-shell_mobile_before.png` (new) — verified non-empty, distinct hashes; viewed with image tool before redesign — lead.
- Builders are working in disjoint files under the frozen `CONTRACT.md`; their visual changes will be logged here after integration.
- `src/app/index.html` — new final sidebar item with Lucide globe icon, `#view-antidetect` workspace, short mobile header title `Browser`, script/CSS links and lazy-load hook; a11y hook `data-view` added — builder-shell.
- `src/app/assets/css/antidetect.css` (new) — scoped `ad-*` visual system using app tokens: centered 1120px desktop column, two-card profile grid, single-column tablet/phone, 44px actions, neutral cards with 1px borders, semantic status chips, visible control focus, page-wide focus ring removed — builder-css/lead.
- `src/app/assets/js/antidetect.js` (new) — storage strip with real path and Change location/Reveal folder, profile cards with real metadata, Create profile/Cookies/Open browser dialogs, loading skeleton, empty state, inline error banner, toasts and honest Web Worker/TLS/JA3 note — builder-ui.
- `scripts/qa-antidetect-browser-visual.js` (new) — fresh 375/768/1440 empty and populated captures with dialog states and interaction checks — builder-tests.
- `screenshots/after/antidetect_{desktop,tablet,mobile}_after_{empty,populated}.png` and `antidetect_{create-modal,cookies-modal}_after_populated.png` (new) — captured and viewed; dialog screenshots captured separately from clean default states — lead.
- Final visual fixes — empty-state secondary CTA, 14px body floor, quiet destructive Delete, aligned cookie columns, mobile short title `Browser`, no page-wide focus ring, and lime accent on the selected cookie-format radio — fixers/lead.
- Final screenshot review — desktop/tablet/mobile empty and populated states plus create/cookies dialogs verified: one clear primary action per section, consistent spacing, no horizontal overflow, no focus artifacts, no stale Restore control — lead.
- Recovery wording — deletion confirms a move to `_trash` and tells users to use **Reveal folder**; no in-app Restore action is exposed under the frozen contract — lead.

### ROUND 18 — Anti-detect profile manager visual changes
- Profile cards now show a hover-only **Settings** chip and a three-dot overflow menu; on 768/375 the controls are always visible for touch.
- A scoped left profile rail adds a plus button, profile names, notes and status pills without adding a second global taskbar.
- Profile names act as inline rename inputs; first click selects the full name.
- The new Edit dialog groups Identity, Device fingerprint, Noise seeds, Devices and fonts, Country/city/language, IP address and proxy, and Privacy into a scrollable two-column layout that stacks on phones.
- GPU selection offers only matched real ANGLE/D3D11 vendor/renderer pairs.
- Proxy import shows only host, port, type and a masked username; credentials are encrypted in main and never rendered in plain text.
- Fresh screenshots captured at 1440/768/375 for empty/populated states, plus the overflow menu, top and lower Edit dialog, create dialog and cookies dialog.
- Open browser dialog now defaults to `https://ipinfo.io` and offers one-click **Check my IP** and **DNS leak test** presets for verifying a profile/browser session.

## ROUND 18B — Create Video tab panels + Autopilot button contrast (2026-11-29)
- `src/app/index.html` — removed the malformed `<div                            </div>` line that nested the audio/avatar/JSON groups under `#group-script-input` and wizard steps 2-4 under `#wizard-step-1`. No JS, handler, ID or payload changes; `#video-title-input` and `#shot-direction-input` remain intact.
- `src/app/assets/css/autopilot-home.css` — scoped `#ap2-root .ah-btn-primary` normal/hover/focus rules now give Analyze channel, View channel and Add channel lime text on graphite with icons following `currentColor`; 15.85:1 normal and 13.19:1 hover.
- `scripts/test-create-video-tabs-ui.js` (new) — 10 static checks: no malformed div, mode panels and wizard panes share the correct parents, no pane nests another, buttons exist, scoped contrast rules present — 10 PASS / 0 FAIL.
- `scripts/qa-create-video-tabs-visual.js` (new) — real-Electron before/after harness. `VP_BASELINE_*` flags inject the broken DOM/CSS for faithful baseline; default/after captures prove all 8 Create Video panels render and all three Autopilot buttons are readable at 1440/768/375 — 17 PASS / 0 FAIL after, 16 intentional failures before.
- Screenshots: `screenshots/{before,after}/create-video/` (8 tabs each) and `screenshots/{before,after}/autopilot-buttons/` (desktop/tablet/mobile each), with evidence JSON files. Visual reviewer found no P0/P1; one pre-existing light Video title input was logged as UI-133 backlog and later closed by ROUND 23 UI polish.
- Final gate — 119 JS files syntax clean; 15 static suites PASS / 0 FAIL; 8 Electron harnesses PASS / 0 FAIL; no `.exe` build.
### ROUND 19 — Compact profile rows
- Replaced large profile card tiles with a compact table-like row list matching the reference screenshot: one row per profile, separated by hairline borders.
- Desktop columns are Name, State, Proxy / location and Actions; fingerprint, last-used and extension count are shown as a small sub-detail line to preserve information without extra columns.
- Each row keeps one clear primary action (Run), a hover Settings chip and a three-dot menu with Edit, Export cookies, Clone, Extensions, Copy ID and Delete.
- At 768/375 the header collapses and rows stack into two columns with 44px controls; no horizontal overflow.
- Fresh screenshots were captured and reviewed at 1440/768/375 for empty and populated states, plus the menu and Edit dialog.

## ROUND 20 — Shot template library + Create Video motion wiring (2026-11-29)
- `src/app/assets/js/shot-template-ui.js` (new) — shared plain-JS component over the existing `window.SHOT_TEMPLATES` catalogue: `renderPreview()` renders truthful 16:9 previews from `category`/`base`/`variant` (layouts, maps, film looks, motion, titles, captions, transitions, graphics); `renderGallery()`/`bind()` provide category tabs, search, show-more, one-at-a-time Preview/Stop and Use/Selected; `bindPreviews()` is the preview-only mode for Autopilot. No new dependencies or network calls.
- `src/app/assets/css/shot-template-ui.css` (new) — scoped `stg-*` design tokens and styles: 14px body copy, 44px touch controls, 8/12/16px radii, 1px borders, 180ms transitions, one accent, one playing preview at a time, reduced-motion still frame, 2-column tablet / 1-column phone, and the Create Video switch + disclosure panel.
- `src/app/index.html` — loads the shared CSS/JS; Autopilot channel detail now renders the corrected heading “Shot template library” with real preview cards and an explicit Use action instead of one large card button; Create Video step 3 gains a fourth “Shot templates” section with an Apply shot templates switch, live summary, Choose templates disclosure and hidden source cache; “Your choices” gains a Templates row.
- `src/app/assets/js/ap-home.js` — `templateGallery()` uses the shared renderer and keeps every existing `home-template-*` action, ID and class for compatibility; applied choices are reflected in the channel summary through `templateDirection()`; search with no matches now shows the empty state; previews bind once per render; opening Create Video sets the enable switch and source cache from the applied direction.
- `src/app/assets/js/dashboard.js` — `setupShotTemplates()` initializes the switch, parses an existing direction into picker selections, caches the direction when disabled, restores it when re-enabled, and updates the live summary. `generateVideo()` now sends `shot_direction: ''` when the switch is off and adds the additive `shot_templates_enabled` flag; enabled payloads keep the existing behaviour.
- `scripts/qa-shot-template-ui.js` (new) — real-Electron harness for 1440/768/375 gallery and motion screenshots, preview/Stop, search empty state, picker selection, enable→apply, disable→ignore and re-enable→restore.
- `UI_PLAN.md` Round 20 adds the design concept, tokens, layout, component ownership and task graph. `UI_ISSUES.md` Round 20 logs user-reported and auditor findings UI-140..UI-165.
- Fresh-eyes review fixes: scoped `[hidden]` so the empty state cannot sit behind a populated grid; category tabs now wrap 4+4 on desktop and 2-per-row on tablet, with horizontal scroll reserved for 375px; the compact Create Video picker shows only its caption, not a duplicate section heading.
- `scripts/qa-shot-template-ui.js` also captures one screenshot per preview family (maps, film looks, motion, titles, on-screen text, transitions, graphics) at 1440px so every preview type has visual evidence.
- Copy polish: when templates are switched off but a selection is cached, the inline line now reads “Off · N selected(s)” instead of falsely claiming nothing was selected; singular/plural grammar corrected.
- Final gate — syntax clean; 17/17 Node static suites PASS; 11/11 Electron regression harnesses exit 0; dedicated shot-template QA 18/18 with 16 after-captures; no `.exe` build. The then-open UI-148, UI-156, UI-157, UI-161 and UI-133 were later closed by ROUND 23 UI polish and the final A–Z audit.

## ROUND 19B — Autopilot focused workspaces (2026-11-29)
- `src/app/assets/js/ap-home.js` — removed the Visual Sources card from Saved channels -> View channel and the Variety / Channel settings workspace tile. Template Library, Video ideas and Create video remain.
- `src/app/assets/js/autopilot-v2.js` — KEYS is now home + 11 legacy tools; `variety` removed. No `_setTab`, `show-legacy`, `.active`, `.is-active` or `[hidden]` semantics were changed.
- `src/app/index.html` — removed `#ap2-tab-variety`, `#ap2-panel-variety` and the `ap-variety.js` script tag; remaining tabs renumbered 1-11. Module file, CSS and stored channel data deliberately retained.
- `src/app/assets/css/autopilot-home.css` — replaced the blanket legacy `display:block !important` with active-panel-only visibility, so Research / Video Ideas show one panel. Added sticky `.ah-detail-back`, a 'Channel workspace' chip, no duplicate `.ah-tabs` while a detail is mounted, and a scoped active accent stripe without new palette colours.
- `src/app/assets/css/autopilot-v2.css` — scoped Section 18 keeps the active panel within its card, single accent tab state and no horizontal overflow at 1440/768/375.
- Harnesses: new `scripts/test-autopilot-workspaces-ui.js` (28 PASS) and `scripts/qa-autopilot-workspaces-visual.js` with reconstructed-before and fixed-after phases. Variety UI expectations in `test-autopilot-ui.js`, `test-autopilot-variety.js`, `test-variety-integration.js`, `test-autopilot-flow.js`, `qa-autopilot-visual.js`, `qa-autopilot-home-interactions.js`, `qa-autopilot-home-visual.js`, `qa-variety-visual.js` and `debug-home-ui.js` were updated; module/data tests kept intact.
- 15 before + 15 after screenshots at 1440/768/375, evidence JSONs and labeled genuine viewer-cache supplements. Reviewer found no P0/P1; the pre-existing clipped Source URL (UI-166) was later fixed and verified by the final A–Z audit.
- Final gate — syntax 126 JS files clean; 17 static suites PASS; 11 Electron harnesses PASS; no `.exe` build.

## ROUND 21 — Anti-detect proxy quick setup
- Header now has a **Quick setup** action beside New profile.
- Quick setup modal accepts one `host:port:user:pass` proxy per line plus a protocol selector, then creates profiles in pasted order with distinct locale/timezone/country/city and fingerprints.
- Each profile row's overflow menu and the Edit dialog proxy section now include **Test proxy**, opening the profile at the JSON IP check URL.
- Open browser Quick checks were expanded with Browser leaks, WebGL check and Browser info presets alongside IP and DNS checks.
- New scoped modal styling uses existing graphite/lime tokens, 14px text, 8px spacing and 44px mobile targets; explicit status and error lines report ordered progress without echoing credentials.

## ROUND 22 — Tools Hub Image Generator
No files changed yet. Baseline screenshots and contract frozen first; builder changes will be logged here as they land.

## ROUND 23 — Title field, Connected Accounts, Video Quality
- `UI_PLAN.md` / `UI_ISSUES.md` — Round 23 design direction, tokens, ownership graph and UI-187..UI-204 audit findings — lead.
- `screenshots/before/round23-ui-polish/` — true-before captures at 1440/768/375 for Create Video title (normal + focus), Connected Accounts, and Settings Video Quality; evidence JSON refreshed immediately before Round 23 edits to account for concurrent unrelated workstream writes — lead/baseline-qa.
- `src/app/assets/js/antigravity.js` — Connected Accounts now uses `ca-page-head` and `ca-account-grid`; model routing and voice-provider cards are wrapped in a closed `ca-advanced` disclosure with `ca-disclosure-summary`; verbose descriptions shortened; all IDs, buttons, onclick handlers, empty states, login banners and account data preserved — builder-accounts.
- `src/app/assets/css/settings-accounts.css` — appended scoped ROUND 23 section: dark 44px `#video-title-input` with 14px type, muted placeholder and explicit lime focus; higher-contrast `(optional)` label and accent tip icon; compact three-column Connected Accounts grid, quieter status strip, dense rows and a styled disclosure; compact three-field Video Quality grid that becomes two-column at 768 and an accepted 2-up Resolution/FPS layout with 44px controls at 375 — builder-css.
- `index.html` and `theme-v2.css` were intentionally NOT edited by this round because unrelated workstreams were modifying them concurrently; all fixes are CSS/markup-renderer scoped so existing IDs and handlers stay untouched.
- `scripts/qa-round23-ui-polish-visual.js` (new) — real-Electron before/after harness with a hard guard against unflagged before runs; captures the title input, Connected Accounts and Video Quality at 1440/768/375 plus all details-open states — verification-qa.
- `scripts/test-round23-ui-polish-ui.js` (new) — 52 static contract checks for selectors, classes, preserved IDs/handlers, disclosure markup, scoped CSS and forbidden edits — verification-qa.
- `screenshots/before/round23-ui-polish/` — labeled reconstructed baseline because an earlier before-phase run overwrote true PNGs; true original metrics retained and four genuine viewer-cache supplements preserved — verification-qa.
- `screenshots/after/round23-ui-polish/` — 16 final PNGs + 1 evidence JSON; final post-audit evidence `120 PASS / 0 FAIL`, 0 console errors; Connected Accounts 1617/2483/3079 → 484/892/1420 and Video Quality 417/417/494 → 220/220/304 — verification-qa.
- Round 23 UI closure — UI-187..UI-209, UI-221 and the pre-existing UI-133 verified, zero open; no P0/P1 from fresh-eyes review; mobile switch P1 fixed and recaptured; no `.exe` build — lead.

## ROUND 23 (integration wiring) — templates, visual sources, presenter avatar, long-form pacing
- `src/app/assets/js/ap-home.js` — Analyze advanced setup replaced the legacy single visual-mode dropdown with five canonical Create Video sources (`web`, `stock_images`, `videos`, `ai_images`, `ai_videos`) as multi-select checkboxes. View channel now shows a preview-only Shot template library with a real 2,050 count, an enable switch, live previews for every category and no Use/Selected/Apply controls. Added the presenter avatar card with Add/Replace, On/Off and Remove, and made the Create Video handoff restore source selection, template state and saved avatar.
- `src/app/assets/js/shot-template-ui.js` and `src/app/assets/css/shot-template-ui.css` — added a shared preview-only mode and catalogue count; manual pick controls remain available only to explicit legacy callers, never in the two target galleries.
- `src/app/assets/css/autopilot-home.css` — added the checkbox-source grid, switch, count and avatar-card styling with 44px targets and no overflow at 375/768/1440.
- `src/app/assets/js/dashboard.js` and `src/app/index.html` — Create Video step 3 gained a gated long-form pacing card shown only above 25 minutes, an on/off switch, and copy explaining four visuals per minute after the threshold. Shot-template copy now reports the catalogue count and “auto per scene”.
- `src/app/assets/js/avatars.js` — restored the saved choice/layout on later sessions and exposed `applyChannelAvatar()` for channel handoff; windowed channel avatars emit 4s/40s timing while own-avatar-video stays continuous.
- Verification — 12 wiring screenshots and 16 shot-template screenshots at 1440/768/375 reviewed; `qa-round23-wiring.js` 9/9, `qa-shot-template-ui.js` 18/18, `test-round23-wiring.js` 16/16, `test-shot-templates.js` 19/19; nine new bugs found and fixed.

## ROUND 22 final change ledger (Image Generator)
- `src/app/index.html` — added the `#view-image-generator` workspace (one-line-per-prompt textarea, counter, 16:9/9:16/1:1 chips, one Generate action, progress, status list, results, error/retry/folder actions), tool-grid 2×2 desktop rule, CSS/JS loads, title/link/short-title routing, `role="alert"` + `aria-live`, `.ig-label`, 14px subtitle and tool-card focus ring.
- `src/app/assets/js/tools.js` — added the ready Image Generator card, delegated `open('image')`, and Enter/Space activation for tool cards.
- `src/app/assets/js/image-generator.js` (new) — prompt parsing/counter, batch state, progress subscription and unsubscribe, ordered status/results rendering with ratio-aware thumbnails, validation, signed-out/partial-failure handling, retry, Ctrl/Cmd+Enter and live-region updates.
- `src/app/assets/css/image-generator.css` (new) — scoped `ig-*` tokens, 14px body floor, 44px targets, 1px borders, 8/12px radii, 180ms motion, focus rings, reduced-motion, full-width empty state and compact mobile header.
- `main.js` / `preload.js` — additive `ai-image-generate-batch` and `onAiImageBatchProgress` using the real `FlowImageEngine.generate()`, local `Videos\VidPulse\Images` output, unique batch filenames and ratio whitelist. Existing single-prompt path untouched.
- `scripts/qa-image-generator-visual.js` (new) — 45/45 checks, 14 captures; `scripts/test-image-generator-ipc.js` (new) — 22/22 static proof of the real handler; `scripts/qa-flow-real-generate.js` (new) — real connected-account generation check.
- Screenshots — `screenshots/before/image-generator/` (3) and `screenshots/after/image-generator/` (14) plus `real-flow-generation.json`; three real PNGs in `C:\Users\shabb\Videos\VidPulse\Images\real_1795949082312_*.png`.

## ROUND 25 change ledger (Anti-detect Chromium shell)
- `src/engine/antidetectEngine.js` / `main.js` — chrome shell + BrowserView tabs, startup status reconciliation, focus/close actions, local New Tab allowlist, in-browser extension add/remove backend, per-profile AUMID taskbar buttons, non-antidetect `ad-chrome-command` / `ad-extension-command` channels.
- `src/app/assets/js/antidetect.js` / `css/antidetect.css` — Opened/Opening/Closed status pills, Run/Opened/Focus/Close controls, credential-safe proxy chip and compact row details.
- `src/app/assets/antidetect-browser.html` + `css/js/antidetect-browser.*` — Chromium-style toolbar and Extensions button.
- `src/app/assets/antidetect-newtab.html` + `css/js/antidetect-newtab.*` — real New Tab page with http(s)-only address/search.
- `src/app/assets/antidetect-extensions.html` + `css/js/antidetect-extensions.*` and `src/engine/antidetectExtensionPreload.js` — Extensions manager UI and bridge.
- Screenshots: `antidetect-opened-state.png`, `antidetect-chrome-taskbar.png`, `antidetect-new-tab.png`, `antidetect-extension-manager.png` in `screenshots/after/`.

## ROUND 24 — keyless visual sources
- `src/app/index.html` — Visual source cards now state their real keyless providers and use identical wording to Autopilot. A compact, labelled Bing / Google Images switch row with sliders icon and live status sits under Web Images; it collapses when Web Images is off. Settings "Stock media keys" became a quiet "Visual sources" card with a "No API keys needed" chip, a provider summary, a ready status and a "Choose sources in Create Video" button.
- `src/app/assets/css/theme-v2.css` — new scoped `wz-web-providers` control: inset panel with lime left rule (visually distinct from source cards), 14px readable status, 44px touch targets, visible focus ring, 180ms transitions, reduced-motion guard and aligned 50/50 toggles at ≤520px.
- `src/app/assets/js/dashboard.js` — `#stock-key-status` replaced by live provider status and persisted switches; both-on and both-off states are explicit; `StockKeysUI` replaced by `VisualSourcesUI` with separate step-3 and Settings status writers so neither overwrites the other.
- `src/app/assets/js/ap-home.js`, `ap-variety.js`, `autopilotEngine.js` — a single five-source list with the same Title Case names as Create Video; legacy `inherit`/Flow modes are normalized on read, no legacy option is rendered, and the unused detail `home-visual` dispatcher is gone.
- `src/app/assets/css/autopilot-home.css` — the previously unstyled five-source checkbox grid now uses 8px gaps, 8px radii, 44px tiles, explicit checked/focus states and 150px minimum tiles so all five fit one row on desktop.
- Evidence — 9 before + 15 after PNGs in `screenshots/{before,after}/round24-media/` at 1440/768/375, including both-on and both-off provider states; 15/15 Electron checks. Seven reviewer findings were logged as UI-214..220; six were fixed in ROUND 24 and the inherited typography issue UI-219 was later fixed and verified by the final A–Z audit.

## ROUND 26 UI — Extensions manager import/export
- `src/app/assets/antidetect-extensions.html` — added `#ad-ext-import-zip` next to Refresh and Add unpacked extension; kept all prior IDs and the profile-stored note, and added the .zip/export explanation.
- `src/app/assets/js/antidetect-extensions.js` — added per-card `.ad-ext-export`, unified result/state convergence, explicit cancel/error status handling, and a 30s timeout so no failed command can leave buttons disabled.
- `src/app/assets/css/antidetect-extensions.css` — header actions wrap cleanly, 44px controls, 14px text, light neutral theme, no gradient/glow/emoji.
- `src/app/assets/js/antidetect-newtab.js` and `src/app/assets/js/antidetect-browser.js` — both address entry points now reject explicit non-http(s) schemes and validate hostname/credentials with `new URL()`.
- Evidence — `screenshots/after/antidetect-extension-manager-window.png` and `screenshots/after/antidetect-new-tab.png` reviewed; UI-222..UI-226 verified, zero open.

## FINAL A–Z audit change ledger (2026-11-29)
- `src/app/assets/js/shot-template-ui.js`, `ap-home.js`, `ap-content.js`, `src/app/index.html`, `src/engine/shotTemplateEngine.js` — fixed preview aria-label duplication, full-catalogue search, tab roles, live handoff events, explicit template enable, canonical avatar copy, recap wording and idempotent long-form pacing; also fixed the P1 search focus-loss regression introduced during that work.
- `src/app/assets/css/settings-accounts.css`, `autopilot-v2.css` — closed inherited UI-148/156/157/161/166/219 with scoped tokens, five/four/two-column layouts, focus rings, URL wrapping and 14px secondary copy.
- `scripts/qa-round24-media-sources.js`, `qa-settings-accounts-visual.js`, `test-round23-wiring.js`, `qa-autopilot-workspaces-visual.js`, `qa-round23-ui-polish-visual.js`, `qa-create-video-tabs-visual.js`, `qa-autopilot-home-interactions.js`, `qa-autopilot-home-visual.js`, `test-round23-ui-polish-ui.js` — fixed false-pass state clobbering, stale waits, userData pollution, dead restore code, missing reconstruction guards/flags, unawaited fixtures, stale hidden-field assertions, stale preview-only contracts, IPC stubs, scroller false positives, hover pseudo-state residue and mobile CSS block selection.
- `BUGS.md`, `UI_ISSUES.md`, `UI_CHANGES.md`, `CHANGES.md`, `LOOP_LOG.md`, `UI_PLAN.md`, `INTEGRATION_REPORT.md` and memory — reconciled stale ID ranges, source counts, PNG counts, GAP-403/404 wording and harness numbers; all 36 A–Z findings are recorded in `[x] bug found → issue explained → fixed → verified` format in `BUGS.md`.
- Final gate: syntax 150 JS files / 0 failures; static 52/0, 16/0 and 19/0 for the targeted suites; Electron 120/0, 24/0, 17/0, 18/0, 27/0 and 52/0 for the named harnesses, plus PASS for settings, workspaces and home visual; no `.exe` build.

## ROUND 27
- Provider controls moved from one shared strip into each selected source card: Web Images (Bing + Google Images), Stock Images (Google Vids + Commons + NASA), HD Stock Videos (Google Vids + Commons + Archive.org). Chips are 44px, keyboard accessible and visibly on/off.
- Character lock replaces the empty space below the style grid with two switches, a character prompt field, a real portrait import/remove control and a visible placeholder preview; the whole block appears only when AI Images/Videos is selected.
- Eight style cards now show real representative images; the ninth "Adaptive" card intentionally shows a neutral icon because it applies no style.
- Long-form pacing paragraph became a compact default-on "4 visuals per" pill next to Scene pacing, with hover explanation.

## ROUND 28 — Visuals & Motion FX (Create Video step 3)
- `src/app/assets/css/visuals-motion-fx.css` (new) — scoped `#wizard-step-3` design tokens and overrides: 20px card title with a real header; quiet numbered step badges; equal-height 5/3/2-up source tiles with provider controls moved to one full-width row via `display:contents`; lime as outline/tint only (footer CTA stays the one filled primary); 14px body copy and AA-safe tertiary `#8A8F98`; Character lock as a clearly separated sub-card with 44px switch rows, 44×24 tracks, an explicit "Reference portrait preview" label and a 112px thumbnail/placeholder; Auto Mix featured in a 4-column, 44px motion grid (2 columns on phones); complete focus rings; reduced-motion guard; sticky compact recap strip on tablet/phone; wrapped mobile footer with no horizontal overflow. No gradients, glows, emoji or new dependencies.
- `src/app/index.html` — loads the new stylesheet after the wizard style block and the new additive a11y script; copy fixes: "4 visuals/min · long videos", a plain-language motion helper, "Presenter avatar · 4s intro"; added the visible portrait-preview label and `aria-hidden` on the five decorative source check icons. All original IDs, classes used by handlers, IPC calls and data bindings preserved.
- `src/app/assets/js/visuals-motion-fx.js` (new) — mirrors `.active` / `.is-selected` into `aria-pressed` for source tiles, pacing chips and motion chips. Additive delegation only; no data or pipeline changes.
- `scripts/qa-visuals-motion-visual.js` (new) — 15 real-Electron captures at 1440/768/375 across default, character-lock empty/portrait, motion focus and More-options-open states, with measured geometry/overflow evidence and complete offline IPC stubs.
- Reviewer-driven follow-ups in the same two scoped files: Connect Google is now an outlined secondary so the footer Next is the only filled primary in step 3; recap labels use short forms on tablet/phone at 14px; 768px source tiles become a balanced 2×2; the provider panel left rule is neutral; focus adds a white outer halo distinct from selection; the inactive Style callout offers a direct "Use AI Images" action; the recap gains an `aria-live` Character-lock row; and all mobile lock-state overflow is removed.
- `scripts/test-round26-locks.js` — one-line harness repair: an undefined `styleDirection` variable in a source-string assertion was replaced with the literal expected source fragment. No product behaviour changed.
- `UI_PLAN.md` / `UI_ISSUES.md` — ROUND 28 design direction, tokens, task graph and 41 audited findings (UI-231..UI-271), all verified with reviewer verdicts and the final gate recorded.

## ROUND 28B — lock and pacing control
- The compact pacing badge is now a real button: 44px target on mobile, visible hover/focus states, `aria-pressed`, off/on text and persisted preference. Click verification passes at 1440/768/375.
- Every non-Adaptive style card now shows a real Flow-generated preview; Cyberpunk Neon, Digital Art and Minimal Flat were the three missing cards.
- Character lock is visible and genuinely applied in Google Flow: its own toggle is ON and the supplied portrait sits in the Character 01 Reference Portrait slot; Visual Style Reference remains separate.
- Evidence: `screenshots/after/round24-media/` (24 PNGs, 36/0), `screenshots/after/round28-flow-styles/` (22 visuals + contact sheet + lock evidence).

## ROUND 28C — pacing state visibility
- `src/app/assets/css/visuals-motion-fx.css` — added explicit selected-chip styling that outranks the base pill rule; on/off badge styling with a lime ON pill and a red off pill; neutral hover states. No gradients or glows added.
- `src/app/assets/js/dashboard.js` — the long-form badge now renders a persistent `.vm-pace-state` child so the visible On/off label cannot be overridden; chip selection and hidden-input changes immediately refresh the side recap; recap uses the short chip label.
- `src/app/index.html` — pacing chips carry `data-short` labels; the step-3 recap reads those labels instead of the full chip copy. IDs, handlers and persisted values unchanged.
- `scripts/qa-pacing-interaction.js` (new) — real-Electron mouse-click probe with six assertions per viewport (value change, recap sync, distinct selected style, distinct off colour, off text, back-on state); captures before/after screenshots at 1440/768/375.
- `UI_PLAN.md` / `UI_ISSUES.md` — four findings UI-275..UI-278 logged and verified; zero open.

## ROUND 29C — no UI source changes
- No `index.html`, CSS or renderer JS was changed for this backend download proof. The existing nested provider chips, five visual sources, style previews and pacing control were re-verified in Electron: `qa-round24-media-sources.js` 36/0 with 24 PNGs at 1440/768/375, `qa-round23-wiring.js` 12/0 and `qa-visuals-motion-visual.js` 15 states / 0 console errors.
- Test-only repair: `test-offline-network.js` now preserves preset `thumbnail_path` and stubs the Character lock, video-settings and visual-provider-prefs bridges so offline harnesses no longer emit handler errors. No visible UI change.

## ROUND 29/30 — Settings, Connect Accounts and GPU status UI
- Removed the entire Settings → Visual sources card and its load hook; provider switches remain in Create Video step 3.
- Video Quality card: scoped 14px/600 heading, compact description, GPU switch row and shorter GPU hint; 44px visible switch target at phone and tablet widths.
- Connect Accounts: fourth card for the Groq key with Save, Clear and a live Test key button; only masked status is displayed, and the copy states the key is sent only to Groq when captions run.
- Top bar: `#gpu-status-pill` now gets all appearance from `job-gpu-status.css`, so GPU on/off/unavailable states are visually distinct; Active Jobs cards carry the same label.
- Verification: `test-settings-accounts-ui.js` 41/0, `test-round29-ui-contract.js` 28/0, `qa-round23-ui-polish-visual.js` 120/0, `qa-round29-status-ui.js` 18/0, `qa-round29-gpu-toggle.js` 11/0, live Groq key test PASS.

## ROUND 31 — output format UI and ratio handoff
- `src/app/assets/js/ap-home.js` — added the channel-level aspect ratio default, detail inspector row, output-format chip card, persistence through `channels-update`, and ratio restoration in `openCreateVideo()`.
- `src/app/assets/css/autopilot-home.css` — scoped `.ah-format-grid` / `.ah-format-btn` styling with a clear `aria-pressed` selected state; no shared wizard CSS changed.
- `src/app/assets/js/desktop-adapter.js` — ratio fallback now includes the hidden input and Dashboard state, so the queued payload matches the visible choice.
- `scripts/qa-round31-aspect-ratio.js` (new) — real Electron proof with screenshots under `screenshots/after/round31-aspect-ratio/`: Autopilot 9:16 saved, 16:9 chip saved, Create Video handoff, manual 9:16 payload.
ROUND 31 close-out: UI-297..UI-300 verified; zero open UI issues.

## ROUND 33 — Edit profile modal A–Z audit
- `src/app/assets/js/antidetect.js` — GPU options now use plain `NVIDIA`/`AMD`/`Intel` vendors, keep exact ANGLE renderers, and match the engine table order; legacy vendor values are resolved by renderer/company before rendering the dropdown.
- `saveEdit()` now always sends `geolocation` with `null` for empty latitude/longitude, validates finite -90..90 and -180..180 values, and only adds `fonts` to the bridge payload when the user actually entered names.
- Verified screenshots: `screenshots/after/antidetect_edit-modal_after_populated.png` shows `NVIDIA, NVIDIA GeForce RTX 3060`; lower modal shows country/city/timezone/language, proxy and privacy fields intact.
- Gate: static 299/0, profile features 67/0, visual PASS with 20 assertions and zero stderr; UI-301..UI-305 verified with zero open UI issues.

## ROUND 34 — channel state, upload title, AI handoff and pacing probe
- `youtube-channels.js` — added `syncFormDraft()`/`syncUploadDraft()` and selected-job state; edited handle survives Check handle and Create channel, and the selected rendered video supplies the upload title while preserving manual edits.
- `ap-home.js` — dispatches a bubbling `change` on `#image-source-select` after Autopilot handoff so `AiImages.refreshPanel()` opens the AI styles/Flow/Character lock panel.
- `dashboard.js` — removed the dead pacing container click delegate; per-chip handler and duration-select sync remain.
- `qa-pacing-interaction.js` — uses real preload with context isolation and sandbox, and asserts `window.electronAPI.getAppVersion()` reaches the stub before viewport checks.
- Verified Electron: `qa-youtube-channels.js` 25/0, `qa-round31-aspect-ratio.js` 11/0, pacing PRELOAD_IPC PASS at 1440/768/375; UI-306..UI-310 verified with zero open UI issues.

## ROUND 33b — network-only Connect Accounts UX (final close-out)
- `src/app/assets/js/antigravity.js` — Connect Gmail is one click through `ytcNetworkConnect()` with no client-JSON/code modal; progress, success and error feedback use Toast, a single-start guard prevents double sign-in, and the `Connected` badge identifies `authMode:'network'` rows.
- Disconnect routing is account-aware: network rows call `ytcNetworkDisconnect(payload)` and OAuth rows keep the existing path; the network path cannot delete an OAuth destination or the creator session.
- Verified Electron: `qa-youtube-network-connect.js` 16/0, `qa-youtube-oauth-client.js` 18/0 and `qa-youtube-channels.js` 25/0 with 1440/768/375 screenshots and evidence in `screenshots/after/youtube-network-connect-r33/`; no client-JSON copy, save-client or OAuth-start calls remain.

## ROUND 35 — New profile proxy paste and test
- `src/app/assets/js/antidetect.js` — New profile proxy section now has `Paste proxy`, `Test proxy` and a status line. The paste parser accepts `host:port`, `host:port:user:pass`, `user:pass@host:port` and optional `http`/`https`/`socks5` schemes, but sets only proxy type/host/port.
- `pasteCreateProxy()` prefers the Electron clipboard bridge and falls back to the browser clipboard; status/toasts never include credential parts. `testCreateProxy()` sends only `{type,host,port}` and shows connectivity-only `Proxy reachable — HTTP <status>` with no exit-IP lookup.
- Reused the existing scoped `.ad-proxy-import` layout for the two buttons, so no new global styling was added.
- Verified: static 320/0, engine proxy harness 27/0, visual harness PASS / 28 assertions / zero stderr; UI-311..UI-314 closed with zero open UI issues.

- `src/app/assets/js/antidetect.js` — New profile now exposes Proxy user and Proxy password fields beneath port; `Paste proxy` fills type, host, port, user and password from credentialed feeds, while `Test proxy` uses the same five fields.
- Hint text now reads that HTTP/HTTPS/SOCKS5 feeds may include credentials and that testing is connectivity-only with no geo-IP lookup.
- Status/toast text deliberately shows only `Proxy pasted: host:port` and `Proxy reachable — HTTP <status>`; password input uses `type="password"` and `autocomplete="new-password"`.
- Verified final: static 325/0, engine 36/0, visual PASS / 28 assertions / zero stderr; UI-315..UI-317 closed with zero open UI issues.



## ROUND 37 — YouTube Channels network-only UI
- UI-318: tabs and panels lacked explicit network-only labels → fixed with Info/Upload/Create network labels and panel headers.
- UI-319: mobile tab labels truncated → shortened network labels; 375px no-overflow verified.
- UI-320: left taskbar YouTube Channels item gave no saved-Gmail feedback → added live count badge; verified `sidebar-gmail-count`.

### ROUND 37 addendum
- UI-321: no random-name or handle-suggestion controls existed → added per-row Random, Fill all random names, and network-only Check handle; bundled 250-name offline data file; verified by `qa-youtube-network-actions.js` 29/0.

## ROUND 40 UI change ledger
- `src/app/assets/js/antigravity.js` — added a YouTube Data API key card beside Groq: password input, masked saved status, Save/Clear/Test actions and loading/success/error states.
- `src/app/assets/css/settings-accounts.css` — scoped card styling using existing sa-* tokens; 1px border, soft radius, no heavy shadow.
- `src/app/assets/js/ap-home.js` / `src/app/assets/css/autopilot-v2.css` — added secondary Advanced controls for test mode and both web image providers without adding a second primary action.
- `src/app/assets/js/autopilot-v2.js` — fixed delegated checkbox activation so the new toggles respond to real clicks.
- `screenshots/before/round40-autopilot-e2e/` and `screenshots/after/round40-autopilot-e2e/` — 1440/768/375 before and after captures for both changed screens.

### ROUND 40 UI review-fix ledger
- `src/app/assets/js/ap-home.js` — Run defaults moved above Visual sources so the primary test/provider controls are visible without extra scrolling.
- `src/app/assets/css/autopilot-v2.css` — scoped square-checkbox rule inside the ≤560px query prevents 16×44px controls.
- `src/app/assets/js/antigravity.js` — YouTube Data API key action now reads `Test saved key`; hint explains it validates the encrypted key on this PC.
- `scripts/qa-autopilot-channel-e2e.js` — added scrolled captures and on-screen assertions for the key card (768/375) and run defaults (768/375), plus a square-checkbox assertion at 375px.
- Screenshots: `screenshots/after/round40-autopilot-e2e/accounts-{768,375}-key-card.png`, `autopilot-{768,375}-run-defaults.png` and refreshed base captures.

## ROUND 55 pre-build evidence ledger
- `screenshots/before/control-room-reference/` — saved eight user-supplied screenshots from the shared reference app with descriptive filenames; the two channel-creation captures are identical and both retained for traceability.
- `screenshots/before/round55-control-room-baseline/` — fresh real-Electron baseline of current Analyze/Saved/Analytics views at 1440/768/375 (9 PNGs + `round55-baseline-minimal-metrics.json`).
- `screenshots/before/round55-control-room-tabs/` — fresh real-Electron baseline of all 12 currently reachable Autopilot tabs at 1440/768/375 (36 PNGs + metrics).
- No product UI code changed in this evidence pass; design direction and audit findings are recorded in `UI_PLAN.md` and `UI_ISSUES.md`.

## ROUND 55 after-build visual ledger
- Replaced the hidden `More tools` Autopilot area with a visible 13-tab two-pane Control Room; old `home` is hidden but preserved for compatibility.
- Analyze channel now animates eight canonical steps with a progress bar, monotonic check states, a highlighted active step and reduced-motion-aware spin; final screenshots `tracker-running-1440.png` and `tracker-done-1440.png` show 1/8 running and 8/8 complete.
- Final A–Z UI pass: identical success toasts no longer stack; only one tracker row can be active at a time and it animates a ring around a static digit; the 375px GPU pill shows a short `GPU` label; the 13-tab rail shows a thin themed scrollbar on mobile; tracker details use natural pluralization instead of `round(s)`.
- Rebuilt tab visuals from the user-supplied reference screenshots: compact metric rails, short explanations, editable prompt + generated-result panels, validation chips, idea cards, structured channel draft cards, grouped Jobs/Publishing states, first-class History/Daily tabs and per-channel Settings diagnostics.
- Added a scoped `ar-*` primitive layer so buttons, inputs, selects, textareas, cards, steps, chips, notices, tables and diagnostic rows all use the dark Control Room tokens rather than browser defaults.
- Final screenshots: `screenshots/after/round55-control-room/` — 13 tabs at 1440/768/375 plus running, done and saved-state readback; all captured with real Electron, no animation-off injection during tracker proof, no body overflow and no unavailable copy.

### ROUND 56 - Control Room mirrors the Niche Copier screen
- Shell rebuilt to the reference: `#ap2-tabs` holds exactly two pills (Analyze channel / Saved channels with count badge); the 13-link workspace rail, the 13-tab strip and the outer shell card are gone. `#ap2-root.ar-control-room.ap2-shell` is flush; the page head is an icon tile + title + subtitle.
- Analyze channel is one reference-style card: uppercase `YOUTUBE CHANNEL TO ANALYZE` label, URL input, lime `Analyze channel` CTA, helper line, live preview card. The 8-step tracker is hidden while idle and appears with the run: digit -> spinner -> lime check, progress bar, live message per stage.
- Saved channels is a compact row list: logo, name, Ready chip, handle/subscribers/videos/transcripts/ideas, View (eye), AI analysis (sparkles), icon-only Delete with inline confirm.
- View renders every former tab as a per-channel card in order: Research, Transcripts, Niche choice, Script template, Video ideas, Metadata, Thumbnail template, Channel creation, Jobs, Publishing, Run history, Daily history, Settings, Run stages, template gallery, avatar. Long insight chips wrap instead of clipping at 768/375; angle rows stack their meta under the name below 900px.
- Analyze success lands on Saved channels with that channel's View open; no legacy panel can take over the strip. Failure copy surfaces `res.error || res.message`, and the CTA keeps readable contrast while disabled.
- Screenshots: `screenshots/after/round56-e2e/` (live chain, 39/39) and `screenshots/after/round56c-probe/` (step-by-step probe, 0 problems).

## Connect Accounts & AI Models — B1 layout/tokens (lead, after agent quota block)
- Added `src/app/assets/css/connect-accounts.css`: a fully scoped `#view-antigravity` design layer with lifted card surfaces, 1px lines, 12/14/16/20/24 type scale, 4/8/12/16/24/32/48 spacing, 8/12/16px radii, restrained lime primary, consistent secondary/quiet buttons, visible focus rings, structured skeleton, and 900/560px responsive rules.
- Added its stylesheet link in `src/app/index.html` immediately after `settings-accounts.css`; no other HTML changed.
- `settings-accounts.css` and all engine/IPC code remain untouched; the existing `.ca-account-grid` and closed `details.ca-advanced` contracts are preserved.

## Connect Accounts & AI Models — B2 structure/states (lead)
- Rebuilt `AntigravityUI.render()` in `src/app/assets/js/antigravity.js` around three labelled sections: `01 AI engine` (Antigravity accounts + collapsible per-account quota, model routing, voice providers), `02 Creation & publishing` (Google Flow, Gmail/YouTube), `03 API keys` (Groq, YouTube Data).
- Added a top dependency map (`AI planning → Visuals & voices → Publishing`) and one concise, outcome-led primary action per section; secondary actions are outlined/quiet.
- Replaced the old page-level spinner with a structured skeleton (`renderSkeleton`) and made the offline banner a `role="status"` notice with cause and next step.
- Fixed the false "Checking quota…" terminal state: failed/unreadable quota now renders a clear unavailable message instead of a perpetual spinner.
- Corrected the nested-label auto-switch markup, derived the Antigravity row badge from engine state, shortened helper copy, and kept every existing DOM id, handler, IPC call, and the closed `details.ca-advanced` contract.
- Static gates: `test-round23-ui-polish-ui.js` 52/0; `test-settings-accounts-ui.js` 43/0.

## Connect Accounts — final verification and polish (lead)
- Fixed duplicated offline hint, terminal quota copy, 14px helper text, and voice-provider secondary buttons/stacked rows; removed all internal grid overflow (desktop voice grid `horizontalOverflow: 0`).
- Final evidence: `screenshots/before/connect_accounts_*_before.png` and `screenshots/after/connect_accounts_*_after.png` — 15 images each (5 states × 3 viewports). Additional interaction evidence: `screenshots/after/round23-ui-polish/`.
- Gates: syntax `379/0`; static `52/0` + `43/0`; live interaction `111/120`, where the 9 failures are legacy Round-23 page-height/card-count metrics for the old seven-card grid, not functional defects. Functional contract: all IDs/handlers present, details opens/closes, 3 model selects visible, 2 voice cards visible, no console errors, no horizontal overflow.
- Harness: `scripts/qa-connect-accounts-visual.js` captures all five states at 1440/768/375 with Lucide allowed and resize settling; it replaces the earlier ad-hoc before capture only for the after phase.

## A–Z bug pass (all session edits)
- `scripts/qa-connect-accounts-visual.js`: capture cap 4600→7000 (BUG-885) and baseline opt-in guard added (BUG-887).
- `src/app/assets/js/dashboard.js`: clamp browser-fallback history page after Clear completed (BUG-886).
- `scripts/qa-clear-completed-videos.js`: exercise the real isolated `deleteWorkDir()` path instead of stubbing it (BUG-888).
- `src/app/assets/css/connect-accounts.css`: suppress the native disclosure marker on quota summaries (BUG-889).
- All five are logged in `BUGS.md` with `[x] bug found → issue explained → fixed → verified working`; no open bugs remain.

## Second A–Z pass (bug-fix code + harnesses)
- `scripts/qa-connect-accounts-visual.js`: console errors now fail the run (BUG-890); Lucide wait raised to 10s (BUG-892).
- `scripts/qa-clear-completed-videos.js`: console errors now a hard check (BUG-891); cleanup assertion strengthened to the whole work directory (BUG-894).
- `UI_PLAN.md`: gate counts corrected to syntax 381/0 and Clear-completed 21/0 (BUG-893), then to 380/0 after the temporary render snippet was removed (BUG-897).
- Final gates at that stage: syntax 382/0 (the file count drifts while other workspace work lands); static 52/0 + 43/0; Clear-completed 22/0; visual 15/15 with `consoleErrors=0`; interaction 111/120 with only the documented legacy metric exceptions.

## Third A–Z pass
- Removed two temporary QA crop artefacts from `.zwork/` (BUG-895).
- Added a busy/disabled `Clearing…` state to Clear completed in both `desktop-adapter.js` and `dashboard.js`, with a harness assertion for the busy label (BUG-896).
- No open bugs remain; final Clear-completed harness is 22/0.

## Fourth A–Z close-out
- `BUGS.md`: added BUG-898 for the missing ledger number and frozen gate counts; current documents at that point reported `385/0` with an explicit drift note (BUG-898).
- `scripts/qa-round23-ui-polish-visual.js`: added realistic stubs for `character-lock-image-get`, `yt-data-key-status` and `antigravity-quota`, plus a generic handler for every channel declared in `main.js`, so the interaction harness no longer emits main-process “No handler registered” errors (BUG-899).
- Verification at that point: syntax 385/0; static 52/0 + 43/0; Clear-completed 22/0; visual 15/15 with `consoleErrors=0`; interaction 111/120 with only the nine documented legacy metric exceptions and empty stderr. No `.exe` build, install, or publish was run.

## Fifth A–Z pass
- Removed whitespace noise from `src/app/assets/js/dashboard.js` (extra blank line at EOF) and `src/app/index.html` (trailing spaces on `.ar-layout`) — BUG-900.
- Corrected the wrong-dated memory note by appending it to `.workbuddy-ai/memory/2026-12-01.md` and deleting `.workbuddy-ai/memory/2026-12-02.md` — BUG-901.
- Updated the syntax ledger from 385/0 to the latest observed 388/0, with the drift note retained — BUG-902.
- `scripts/qa-round23-ui-polish-visual.js`: resize failures now retry against `win.getContentSize()` and hard-fail instead of logging and continuing; full-page capture cap raised from 4200px to 7000px — BUG-903 / BUG-904.
- Syntax ledger reconciled again to 390/0 as concurrent workspace work landed — BUG-905, then to 396/0 after the transient file cleared — BUG-906, then to the latest observed 402/0 on the next A–Z pass — BUG-907.
- Final verification: syntax 402/0; static 52/0 + 43/0; Clear-completed 22/0; visual 15/15 with `consoleErrors=0`; interaction 111/120 with only the nine documented legacy exceptions and empty stderr; advanced mobile details-open capture now 375×4870; `git diff --check` clean for the edited files.

## ROUND 64 — exact template gallery UI
- Replaced the approximate 2,050-card local gallery on both surfaces with the supplied videosprint React gallery: 1,348 cards, exact category labels/counts and real animated previews.
- `src/app/assets/css/source-template-host.css` keeps the shadow host visually integrated; the compiled source stylesheet is scoped inside the shadow root. Legacy `shot-template-ui.css` and `ShotTemplateUI` stay as fallback only.
- Category clicks now feed the Autopilot template stage via `onCategory`; `Use` / `Auto-choose` feed existing pick handlers; pin/unpin syncs `template_favorites_input` for Create Video.
- No new UI defects were found. The small white native checkbox visible beside "Let AI choose a camera move for each scene" was confirmed present in the pre-change baseline and is intentionally unchanged.
- After screenshots: `screenshots/after/source-templates/` (Autopilot + Create Video at 375/768/1440, preview state, category states); harness 21/0 at first pass, then 32/0 after the second A–Z audit, zero overflow.

### Second A–Z audit closure
- Favorite pin/unpin now syncs `template-favorites-input` (BUG-1204); live Electron assertion reads `full` after clicking a source star.
- Compiled source CSS is preserved verbatim. The earlier `@font-face` strip was reverted; dangling `/fonts` URLs are harmless and the tall-capture failures were caused by stale QA Electron processes.
- Harness now fails on stale frames and console errors, and includes an unclipped capture fallback plus short-capture diagnostics; final evidence has 32 checks / 0 failures.
