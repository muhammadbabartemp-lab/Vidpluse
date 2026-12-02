# UI_PLAN.md — Autopilot Control Room visual upgrade (tabs 1–14)

> **2026-11-29 UPDATE — supersedes the tab-by-tab polish below for this request.**
> See section "ROUND 13 — Niche Copier-style Autopilot + Analytics" at the end of this file.
> The earlier token system and frozen contracts still apply unless the new section says otherwise.

## Scope
- Primary: tabs **2–14** (Research → Settings) shown in the 13 attached screenshots.
- Secondary: tab **1 Add Variety** may receive small polish only if the audit finds a real UX/visual defect.
- Frozen: engine, IPC, preload, state schema, data flow, tab labels/order, shell/sidebar, external pages. No `.exe` build; user verifies manually.
- All existing `data-ap2-action`, field IDs, labels, bridge calls and delegated handlers must keep working. This is a visual/UX upgrade, not a rewrite.

## Design concept — what Google would do here
1. Treat every tab as a focused workspace, not a stack of dense cards: one clear heading, one short explanation, one primary action.
2. Use a calm graphite surface with a single lime accent; neutrals carry 90% of the UI, accent only marks the active/primary/valid state.
3. Raise the baseline to a 14px body type scale on an 8px spacing grid; group related controls into labeled sections with generous breathing room.
4. Use the existing Lucide icon language everywhere (no emoji, no mixed glyph styles), consistent 12/14/16px radii and a subtle 1px border instead of heavy shadows.
5. Design every state explicitly: default, hover, focus, disabled, loading, empty, error, long text and no data — especially the history and queue panels.
6. Progressive disclosure: keep expert controls available but visually secondary; never show more than one loud button per section.
7. Make mobile an intentional single-column layout with 44px touch targets and scroll-contained tables, not a squeezed desktop view.

## Design tokens (reuse app brand, no new palette)
| Token | Value | Use |
|---|---|---|
| Accent | `#BEFF00` (`--primary`) | active tab, primary button, valid state |
| Accent soft | `color-mix(in srgb, var(--ap2-accent) 9%, transparent)` | selected row, tonal chip |
| Background | `#07080A` (`--bg-950`) | app canvas |
| Surface | `#0B0C0F` (`--bg-900`) | cards |
| Surface 2 | `#131418` (`--bg-850`) | nested sections / table heads |
| Surface 3 | `#1C1D22` (`--bg-800`) | hover / controls |
| Line | `rgba(255,255,255,0.08)` | 1px card borders |
| Text | `#EDEFF2` | primary |
| Text 2 | `#A3A8B1` | secondary |
| Text 3 | `#9BA1AC` mixed toward primary | metadata, min 4.5:1 |
| Danger | `#EF4444` | destructive/error only |
| Type scale | `12 / 14 / 16 / 20 / 24 / 32` px | body starts at 14px |
| Spacing | `4 / 8 / 12 / 16 / 24 / 32 / 48 / 64` px | 8px grid |
| Radius | `8 / 12 / 16` px | cards, controls, chips |
| Elevation | `0 8px 24px -6px rgba(0,0,0,.6)` at most | optional, never with heavy border |
| Icons | Lucide only | consistent 1.75px stroke |

## Layout plan
- **1440px:** tab bar across top; panel content max 1320px; page head (title + one-line purpose + primary action) then a 12-column grid of cards. Wide tables in their own scroll-contained card.
- **768px:** 2-column card grid collapses to a balanced single or two-column layout where it still reads naturally; controls keep 44px targets.
- **375px:** everything single column; page head wraps; toolbars wrap; tables scroll only inside their card; no body-level horizontal overflow.

## Shared component vocabulary (new `ux-*` classes, scoped under `#ap2-root`)
`ux-page`, `ux-page-head`, `ux-title`, `ux-lede`, `ux-actions`, `ux-grid`, `ux-grid-cards`, `ux-card`, `ux-card-head`, `ux-card-title`, `ux-card-note`, `ux-card-body`, `ux-section`, `ux-section-title`, `ux-field`, `ux-label`, `ux-input`, `ux-input-wide`, `ux-select`, `ux-textarea`, `ux-btn`, `ux-btn-primary`, `ux-btn-secondary`, `ux-btn-ghost`, `ux-btn-danger`, `ux-chip`, `ux-chip-active`, `ux-stat`, `ux-stat-value`, `ux-stat-label`, `ux-toolbar`, `ux-table-wrap`, `ux-table`, `ux-empty`, `ux-empty-title`, `ux-empty-note`, `ux-state`, `ux-code`, `ux-warn`, `ux-radar-grid`, `ux-note`, `ux-timeline`, `ux-progress`, `ux-step`. Legacy `ap2-*` / panel-specific selectors must remain for harness compatibility.

Inline-style replacements (JS builders remove the inline value, CSS builder defines the class): `#FBBF24`/amber warning → `ux-warn`; `rgba(190,255,0,.4)` radar grid → `ux-radar-grid`; `0.86rem`/`0.72rem`/`0.8rem` prose → `ux-lede`/`ux-note`; `width:86px` → `ux-input-wide`; `minmax(220px,1fr)` card grid → `ux-grid-cards`.

## Component list
- Restyle: page heads, card headers, all form fields/selects/textareas, buttons, chips, stat tiles, tables, empty states, code/prompt blocks.
- Create: a consistent `ux-page-head` with one primary action per tab, explicit loading/empty/error states, and a mobile toolbar pattern.
- Keep: all underlying elements and data bindings; add `ux-*` classes as presentation only.

## Task graph and ownership
| ID | Task | Owner | Files owned | Depends | Status |
|---|---|---|---|---|---|
| U0 | Intake, save before screenshots, state files, visual harness | lead | UI_*.md, screenshots/, scripts/qa-autopilot-visual.js | – | completed |
| U1 | Audit visual hierarchy/layout/spacing | auditor-a | read-only | U0 | completed |
| U2 | Audit type/color/contrast/icons | auditor-b | read-only | U0 | completed |
| U3 | Audit UX flow/labels/states | auditor-c | read-only | U0 | completed |
| U4 | Audit responsive/a11y/code reuse | auditor-d | read-only | U0 | completed |
| U5 | Tokens + shared `ux-*` CSS + responsive/a11y polish + tab1 scale alignment | builder-css | src/app/assets/css/autopilot-v2.css | U1-U4 | completed |
| U6 | Research + Transcripts markup | builder-research | src/app/assets/js/ap-research.js | U5 vocabulary | completed |
| U7 | Niche + Template + Channels markup | builder-channels | src/app/assets/js/ap-channels.js | U5 vocabulary | completed |
| U8 | Ideas + Metadata + Thumbnails markup | builder-content | src/app/assets/js/ap-content.js | U5 vocabulary | completed |
| U9 | Jobs + Publishing + History + Daily + Settings markup | builder-ops | src/app/assets/js/ap-ops.js | U5 vocabulary | completed |
| U10 | Screenshot verification + harnesses + reviewers | lead/reviewers | read-only | U5-U9 | completed |
| U11 | Fixes + re-verify loop | fixers | only issue-owned files | U10 | completed |

## Frozen surface (never remove or rename)
- Shell: `#ap2-root`, 14 `data-ap2-tab` values in order, exact first label `1. Add Variety`, `#ap2-panel-<key>`, `#ap2-body-<key>`, script order, `window.AutopilotUI2`, `window.AP2.*`, `helpers.toast` object.
- Module hooks: every `data-ap2-action`, `data-ap2-payload`, `data-ap2-slot`, `data-ap2-id`, `data-ap2-channel-select`, `data-ap2-heat-body`, `data-ap2-tr-list`, `#ap2-refresh`, `#ap2-channel-select`, `#ap2-jobs-selected`, `#ap2-history-limit`, `#ap2-daily-date`, `#ap2-set-*`.
- Engine bridge: all mutation calls through `helpers.action` / existing `autopilotAction` actions; no polling, no inline `onclick`, no direct bridge access in feature modules.
- BUG-212 mobile tab-wrap override must stay last in the CSS file; reduced-motion block untouched.
- Existing `ap2-*` / panel-specific classes stay on elements; add `ux-*` classes as presentation only so harnesses and legacy selectors keep matching.

## Builder rules
- One file owner at a time; log every change in `UI_CHANGES.md` through the lead after reporting.
- Use only `ux-*` / existing `ap2-*` tokens from this plan; no one-off hex, no new dependencies, no new icon set.
- One clear primary action per section; destructive actions get danger styling; hide contextual toolbars when their collection is empty.
- All dynamic text escaped with the module's existing `esc` helper; no XSS, no null crashes.

## Acceptance criteria
- Fresh 375/768/1440 screenshots exist for all changed tabs, with empty/populated states where relevant.
- Zero open issues; no regression in any harness; no console errors from our changes.
- A fresh reviewer confirms the result reads as a professional, Google-quality product.

---

## ROUND 13 — Niche Copier-style Autopilot + Analytics (current request)

### Design concept — what Google would do here
1. The first Autopilot screen has exactly two tabs: **Analyze channel** and **Saved channels**. One URL field and one bright primary button are the only loud elements.
2. A saved channel is a calm card with its real name/letter logo, status and three plain actions: **View**, **Create video**, **Delete**.
3. **View channel** is a focused detail page: identity strip, audience tone/metadata, quick section buttons (Research, Transcripts, Template, Video ideas, Metadata, Thumbnails, Jobs, Publishing), then ideas with **Show more**.
4. The 14 legacy workspaces are not deleted; they move behind a single **More tools** entry and a visible **Back to Autopilot home** control, so no working feature is lost.
5. Run history and Daily history leave the Autopilot tab strip. A new **Analytics** item in the main sidebar shows channel totals, today's videos, render states and YouTube upload states from the same local data.
6. Template presets from the videosprint source tree are imported as a **catalogue only** (2,050 named presets across 8 categories) into a searchable gallery; applying one writes the existing `channel.template` fields and adds shot-direction text to the script prompt used by Create Video.
7. Tokens stay native: `#BEFF00` accent on graphite `#07080A`/`#0B0C0F`, 12/14/16/20/24px type, 8px grid, 8/12/16 radii, Lucide 1.75px icons, 150–250ms transitions.

### Tokens (unchanged, reused from `#ap2-root`)
| Token | Value |
|---|---|
| Accent | `--primary: #BEFF00` |
| Canvas / surface / surface-2 | `#07080A` / `#0B0C0F` / `#131418` |
| Text / secondary / muted | `#EDEFF2` / `#A3A8B1` / `color-mix(--text-muted 70%, #EDEFF2)` |
| Line | `rgba(255,255,255,.08)` |
| Danger / success / warning | `#EF4444` / `#10B981` / `#F59E0B` |
| Type | 12 / 14 / 16 / 20 / 24 px |
| Spacing | 4 / 8 / 12 / 16 / 24 / 32 / 48 |
| Radius | 8 / 12 / 16 px |
| Icons | Lucide, 14/16/20px, stroke 1.75 |
| Motion | 180ms ease |

### Layout
- **Desktop 1440:** home max-width 1120px, centered; hero card on the left, channel list below; detail page uses a 12-column grid with a 4-column identity rail.
- **Tablet 768:** single column, cards keep 16px padding; action rows wrap.
- **Phone 375:** single column, 44px touch targets, template gallery becomes a searchable list with a 6-card preview window.

### Component list
| Component | Action | Owner |
|---|---|---|
| `ap-home.js` | New home/detail/template-gallery module; all mutations via `helpers.action` | builder-home |
| `autopilot-home.css` | Scoped styles for home, detail, gallery and Analytics; hides legacy tabs by default | builder-css |
| `autopilot-v2.js` | Add `home` key, default tab, `openLegacy` / `showHome` helpers, back button | builder-core |
| `index.html` | Home panel, Analytics sidebar item + view, script tags, title field in Create Video | builder-shell |
| `channel-analytics.js` | New renderer-only analytics dashboard from existing IPC | builder-analytics |
| `shot-templates.data.js` | Generated catalogue data (no third-party code) | generator |
| `dashboard.js` | Carry chosen title into `payload.topic` / `payload.title` | builder-shell |
| `scripts/test-autopilot-ui.js` | Update contract for new tab set | builder-tests |

### Task graph
U20 generator → U21 shell markup → U22 core helpers → U23 home module → U24 analytics module → U25 CSS → U26 tests → U27 screenshots/review → U28 fixes → U29 final gate. No two agents own the same file at the same time.

### Acceptance
- One URL + Analyze → channel with research, angles, niche, ideas and a saved template; no fake numbers beyond the existing local research engine.
- Saved channels: View / Create video / Delete all work; 10+ channels render.
- Detail: Research/Transcripts/Template/Video ideas buttons open the real legacy workspaces; ideas show 4 then **Show more**.
- Create video handoff prefills script, title, visual source and shot direction with no manual Render click added.
- Analytics shows channels, today's jobs, completed, published, unlisted, waiting and failed counts plus history tables.
- 375/768/1440 screenshots exist for home, saved, detail and analytics; zero console errors; harnesses pass.

---

## ROUND 16 — App Settings + Connect Accounts & AI Models (2026-11-29)

### Design concept — what Google would do here
1. Settings becomes a calm, centered workspace with a single content column: **Video quality** first, **Stock media keys** second. Each section has one title, one clear primary action and helper text at 14px.
2. Connect Accounts stops looking like a wall of neon tiles. It opens with a plain status strip (engine state + Refresh), then a 2×2 account grid with the same card anatomy everywhere: icon, title, one-line purpose, account rows, one primary CTA.
3. The model assignment area becomes a labelled **AI models** section with three explicit form rows and an inline saved/saving/failed status; the toggle is a real labelled switch with visible focus.
4. On one primary per section: an empty account card shows only **Connect …**; the header keeps a quiet secondary **Add/Connect** only when the card already has accounts, or the empty-state CTA is the only one.
5. Color is restrained: graphite surfaces, 1px borders, no hero gradient, no neon glow. `#BEFF00` is reserved for the single highest-intent action and active state.
6. All account cards share one 8px-grid rhythm, 16px radii, Lucide-only icons at a single weight, and 44px mobile touch targets.
7. Responsive is intentional: 2 columns at 1440, 1 column at 768/375, no 460px minimum tracks, no clipped buttons, no wrapped status pill.

### Tokens (reused from `theme-v2.css`; no new palette)
| Token | Value / use |
|---|---|
| Accent | `--primary: #BEFF00` (one primary per section, active switch, focus ring) |
| Canvas / surface / surface-2 | `#07080A` / `#0B0C0F` / `#131418` |
| Text / secondary / muted | `#EDEFF2` / `#A3A8B1`; helper text promotes muted to `--text-secondary` |
| Line | `rgba(255,255,255,.08)`; 1px borders only, no heavy shadow + border stack |
| Success / danger / warning | `#10B981` / `#EF4444` / `#F59E0B`, semantic only |
| Type | 12 / 14 / 16 / 20 / 24 px; body and helper text minimum 14px |
| Spacing | 4 / 8 / 12 / 16 / 24 / 32 / 48 |
| Radius | 8 / 12 / 16 / 22 px |
| Icons | Lucide only, stroke 1.75, 16/20/24px; neutral surface tiles |
| Motion | 180ms ease on hover/focus/state changes |

### Layout
- **Desktop 1440:** both views max-width 1120px centered. Settings is a single 720px column; Connect Accounts uses a 2-column account grid plus full-width AI models card.
- **Tablet 768:** one account column; settings keeps one column; header actions wrap below the title.
- **Phone 375:** one column everywhere; every action full-width or 44×44; status pill on its own row; no horizontal overflow.

### Component list
| Component | Action | Owner |
|---|---|---|
| `src/app/index.html` | Replace `#view-settings` inline styles with scoped `sa-*` classes; add `settings-accounts.css` tag | builder-shell |
| `src/app/assets/js/antigravity.js` | Replace inline account/model markup with scoped `sa-*` classes; keep every existing action/handler and IPC shape | builder-accounts |
| `src/app/assets/css/settings-accounts.css` (new) | Tokens, layout, states, responsive rules, focus and touch targets for both views | builder-css |
| `scripts/qa-settings-accounts-visual.js` | Fresh before/after screenshots at 3 viewports × 2 states | builder-tests |
| `scripts/test-settings-accounts-ui.js` (new) | Static contract: labels, no clipped grids, no inline neon styles, action parity | builder-tests |

### Task graph
S0 baseline screenshots → S1 4 read-only auditors → S2 plan frozen → S3 builder-shell (index.html) ∥ builder-accounts (antigravity.js) ∥ builder-css (settings-accounts.css) → S4 tests/harness → S5 after screenshots → S6 2 reviewers → S7 fixes → S8 re-verify + final gate. File ownership is disjoint; no two builders edit the same file.

### Acceptance
- All UI-076..UI-090 issues fixed or explicitly accepted; zero open issues.
- Every action and IPC call in Settings/Connect Accounts still works; no backend/API rewrite.
- 375/768/1440 screenshots exist for both views in populated and empty states, and reviewers confirm no clipping, readable text, one primary per section, and consistent cards/icons.
- Syntax, static harnesses and real-Electron harnesses pass; no new console errors.

---

## ROUND 17 — Anti-detect browser workspace (2026-11-29, completed)

### Intake / frozen interpretation
- Add the final item in the existing left sidebar: **Anti-detect browser**, with a real `#view-antidetect` workspace. It is an internet-browser tool, not another video pipeline view.
- Port the *useful model and UX* from `D:/Downloads/Local Antidetect Browser` (profile-per-identity, local storage directory, fingerprint/proxy metadata, cookie portability) into VidPulse's existing Electron/local-only architecture. Do not run the Python app or copy unrelated pipeline code.
- The user chooses the persistent data folder through a native folder picker. That folder holds profiles, their cookies, extension data and settings. A safe default under app userData is offered, and changing it never deletes existing data.
- Cookie import accepts Netscape cookie files and JSON exports; export offers both formats. No passwords, tokens or cookie values are shown in logs or exposed to the renderer except through the explicit IPC contract.
- This is a visual/UX upgrade with no backend rewrite: existing views, IPC contracts, jobs, autopilot, accounts and local-only policy remain intact. If a capability cannot be delivered in Electron without a large dependency, the UI must state the limitation plainly.

### Phase status
| Phase | Status | Evidence |
|---|---|---|
| P0 intake + before screenshots | completed | no user screenshots attached; generic shell/sidebar captures will be taken before edits |
| P1 parallel read-only audit | completed | 4 scouts dispatched (external app, frontend shell, Electron IPC, QA state) |
| P2 design direction | completed | tokens and task graph to be frozen after audits |
| P3 contract first | completed | `CONTRACT.md` gets browser IPC contract before builders start |
| P4 parallel build | completed | disjoint file ownership |
| P5 screenshot verification | completed | 375/768/1440, empty and populated |
| P6 fix + re-verify | completed | diff-scoped reviewers only |

### Audit findings folded into the design (4 read-only auditors)
- Baseline shell shows an empty main region in the harness; the new view must open with real content, status and actions, never a blank panel.
- Existing active-navigation treatment is a lime text/icon plus translucent lime field. The new item must be the only active item when its view is open; baseline screenshots with two highlights were caused by stale harness state, not a product contract.
- Mobile/tablet screenshots intentionally opened the drawer to show the sidebar; the real app collapses it below 1024px. The new view must work both with the drawer open and closed.
- Section labels, badges and utility actions in the old shell are inconsistent; the new view uses one badge vocabulary, one muted utility row, and no second accent color.

### Design concept — what Google would do here
1. The new page opens with a plain headline, one sentence of purpose, and a single primary action: **New profile**. Nothing else competes for attention.
2. A compact storage strip sits directly under the heading: the chosen folder, a plain **Change location** secondary action, and one honest sentence explaining that profiles, cookies and extensions live there.
3. The profile list is a calm card grid. Each card answers three questions at a glance: identity (name/tag), browser state (Closed/Running), and last use. **Open browser** is the only primary action on a card.
4. Advanced identity details (fingerprint template, language, timezone, proxy) live in the create/edit dialog, not on the dashboard. Cookie import/export is a small dedicated dialog with a clear “close the browser first” rule. Cookie actions are disabled in the UI while a profile is running **and** rejected by the IPC handler; no click ever reaches a generic error toast. Profile creation never depends on a browser binary: if Chrome and Edge are missing, only **Open** is disabled with “Install Chrome or Edge to launch.” No kernel download is offered because this round stays local-only.
5. Empty, loading, error, running, no-browser and long-name states are designed explicitly with real copy. Destructive delete moves a profile to trash rather than erasing it silently.
6. Layout is one column on phone, two columns on tablet/desktop, with a max-width 1120px container and 8px-grid spacing. No horizontal overflow, no decorative gradients, no neon glow.
7. The app's graphite surfaces and single lime accent are reused verbatim. Lucide icons at one weight, 16px cards, 14px body text, 180ms transitions.
8. Honest limits are shown where they matter: extensions can change fingerprints; Web Workers/TLS/JA3 are not spoofed; cookie tools require a closed profile.

### Design tokens (scoped to `#view-antidetect`, mapped from existing globals)
| Token | Value / use |
|---|---|
| `--ad-canvas` | `var(--bg-950, #07080A)` page background |
| `--ad-surface` / `--ad-surface-2` | `var(--bg-900, #0B0C0F)` / `var(--bg-850, #131418)` cards and hover |
| `--ad-border` | `var(--border, rgba(255,255,255,.08))`, 1px only |
| `--ad-text` / `--ad-muted` | `var(--text-primary, #EDEFF2)` / `var(--text-secondary, #A3A8B1)`; body ≥14px |
| `--ad-primary` | `var(--primary, #BEFF00)` only for one primary per section and active state |
| `--ad-success` / `--ad-danger` / `--ad-warning` | `#10B981` / `#EF4444` / `#F59E0B`, semantic only |
| Type | 12 / 14 / 16 / 20 / 24px; one app font stack (Plus Jakarta Sans / system fallback) |
| Spacing | 4 / 8 / 12 / 16 / 24 / 32 / 48px |
| Radius | 8 / 12 / 16px cards, 999px status pills |
| Icons | Lucide only, 16/20px, stroke 1.75; no emoji |
| Motion | 180ms ease on hover/focus/open/close; reduced-motion respected |

### Layout plan
- **1440:** `#view-antidetect` centered max-width 1120px; header row with title/subtitle left and **New profile** right; storage strip full width; profile cards in a 2-column grid with `minmax(0,1fr)`.
- **768:** single column; header actions wrap below the title; storage fields stack; cards keep 24px padding.
- **375:** single column; all controls ≥44px tall; dialogs become full-width sheets; long folder paths wrap with `overflow-wrap:anywhere`; no page-level horizontal scroll.

### Component list
| Component | Action | Owner |
|---|---|---|
| `src/app/index.html` | Add final sidebar item, `#view-antidetect`, CSS/script tags, showView maps/hooks/hash whitelist | builder-shell |
| `src/app/assets/css/antidetect.css` (new) | Scoped `ad-*` design system, states, dialogs, responsive and focus rules | builder-css |
| `src/app/assets/js/antidetect.js` (new) | Renderer module: state load, storage strip, profile cards, create/edit and cookie dialogs, toasts, all IPC via `electronAPI` | builder-renderer |
| `src/engine/antiDetectEngine.js` (new) | Storage root, atomic profile JSON, deterministic fingerprint, external browser launch/close, cookie import/export over loopback CDP | builder-engine |
| `main.js` + `preload.js` | Register/expose the ROUND 17 IPC allowlist; no other handlers changed | builder-ipc |
| `scripts/test-antidetect-ui.js` + `scripts/qa-antidetect-browser.js` (new) | Static contract and real-Electron flow/visual harnesses | builder-tests |

### Task graph (no two builders own the same file)
R17-0 baseline screenshots + audits → R17-1 contract frozen (done) → R17-2 builder-engine ∥ builder-ipc ∥ builder-shell ∥ builder-css ∥ builder-renderer → R17-3 integration/syntax/static tests → R17-4 real-Electron screenshots (375/768/1440 × empty/populated) → R17-5 two fresh reviewers (visual + code/security) → R17-6 grouped fixes → R17-7 re-verify + final gate. `builder-tests` writes harnesses against the frozen contract while builders work, but runs them only after integration.

### Acceptance
- Sidebar has the new final item; view opens with title, storage folder and real profile content; existing views and 13-tab Autopilot contract untouched.
- Storage location can be changed with a native picker; existing data is copied, never deleted.
- Profiles can be created/edited/deleted, opened as real Chrome/Edge internet windows with isolated user-data-dir, and closed.
- Cookies can be imported/exported in JSON and Netscape formats when the profile is closed; secrets are not logged or rendered.
- 375/768/1440 before/after screenshots exist for empty and populated states; zero open issues; syntax and all harnesses pass; no `.exe` build.

### Design concept — what Google would do here
1. The workspace opens with one sentence of purpose, one primary action (**New profile**), and a quiet storage strip that answers the first question: *where is my data?*
2. Profiles are a simple list of calm cards, not a dense table: identity name, one-line fingerprint summary, status, and actions. Open is the only loud action on a profile card.
3. Cookie tools live in a dedicated **Cookies** panel on the selected profile; importing and exporting are two clearly labelled secondary actions with format explanation, not hidden icons.
4. Creating a profile is a short form with sensible Windows 11 / en-US / automatic-timezone defaults; proxy and fingerprint seed sit behind **Advanced options**.
5. Empty, loading, error and no-folder states are written in plain human language and always offer one next step.
6. The visual language stays native to the app: graphite surfaces, 1px borders, 8/12/16px radii, Lucide icons, `#BEFF00` reserved for the single primary action and active state.
7. At 375px the storage strip, profile cards and cookie panels become single-column stacks with 44px touch targets; nothing is merely squeezed.

### Tokens (reused from `theme-v2.css`; no new palette)
| Token | Value / use |
|---|---|
| Accent | `--primary: #BEFF00` — primary button, active state, focus ring only |
| Canvas / surface / surface-2 | `--bg-950 #07080A` / `--bg-900 #0B0C0F` / `--bg-850 #131418` |
| Text / secondary / muted | `--text-primary #EDEFF2` / `--text-secondary #A3A8B1` / `--text-muted` for metadata only |
| Line | `--border: rgba(255,255,255,.08)`; one border, no stacked heavy shadow |
| Success / danger / warning | `--success #10B981` / `--danger #EF4444` / `--warning #F59E0B`, semantic only |
| Type | 12 / 14 / 16 / 20 / 24 px; body and helper text 14px minimum |
| Spacing | 4 / 8 / 12 / 16 / 24 / 32 / 48 |
| Radius | 8 / 12 / 16 px |
| Icons | Lucide, stroke ~1.75, 16/20/24px; no emoji |
| Motion | 180ms ease on hover/focus/open/close; reduced-motion respected |

### Layout
- **Desktop 1440:** centered 1120px column. Header row: title + New profile. Storage strip full width. Profile grid 2 columns; selected profile detail below with Cookies and Extensions side by side.
- **Tablet 768:** single column; header actions wrap; profile cards remain 16px padding.
- **Phone 375:** one column, full-width primary buttons, 44px secondary actions, storage path truncates with a Reveal button, no horizontal overflow.

### Component list
| Component | Action | Owner |
|---|---|---|
| `src/app/index.html` | Sidebar item, view container, showView maps/hooks/hash, CSS + script tags | builder-shell |
| `src/app/assets/css/antidetect.css` (new) | Scoped `ad-*` tokens, layout, states, hover/focus, responsive rules | builder-css |
| `src/app/assets/js/antidetect.js` (new) | Renderer module: load/state, profile cards, create/cookies modals, toasts | builder-ui |
| `src/engine/antidetectEngine.js` (new) | Storage, deterministic fingerprint, profiles, cookies, proxy, browser windows | builder-engine |
| `src/engine/antidetectPreload.js` (new) | Document-start fingerprint patches for isolated browser windows | builder-engine |
| `main.js`, `preload.js` | Additive IPC handlers and bridge methods | builder-ipc |
| `scripts/test-antidetect-browser.js` (new) | Static contract: nav/view/CSS/IPC/token checks | builder-tests |
| `scripts/qa-antidetect-browser-visual.js` (new) | Real-Electron screenshots at 3 viewports × empty/populated + interaction checks | builder-tests |

### Task graph
R17-0 baseline screenshots (lead) → R17-1 parallel audits (done) → R17-2 contract frozen (lead, done) → R17-3 builder-shell ∥ builder-css ∥ builder-ui ∥ builder-engine ∥ builder-ipc → R17-4 integration + syntax + existing harnesses → R17-5 visual screenshots → R17-6 two fresh reviewers (visual + logic/security) → R17-7 fixers grouped by file → R17-8 re-verify + final gate. File ownership is disjoint; only `main.js`/`preload.js` are shared, owned together by builder-ipc.

### Acceptance
- Zero open UI issues, all Round 16 evidence repaired, and all Round 17 screenshots present for 375/768/1440 in empty and populated states.
- Browser profile data persists under the chosen folder; cookies import/export both formats work; all existing flows and harnesses stay green.

## ROUND 23 — Title field, Connected Accounts, Video Quality (2026-11-29)

### Design direction
1. Treat this as a three-surface refinement, not a rewrite: keep every ID, handler, data binding and IPC contract exactly as it is.
2. The Create Video title field becomes a first-class dark form control using the same surface, border, radius, padding and focus language as the neighbouring script and format controls; no native white browser styling anywhere.
3. Connected Accounts becomes a calm account directory: one concise header, a compact three-panel account row on desktop, and advanced model/voice configuration collapsed behind a clear secondary disclosure. The primary action is always “Connect/Add account”.
4. Video Quality becomes a short horizontal settings strip: title and description at the left, three labelled controls side by side, and status plus Save Settings on one final row.
5. The visual language stays native to VidPulse: graphite surfaces, one lime accent, 1px borders, 8–16px radii, Lucide icons, 14px body text, and 8px-grid spacing.
6. Mobile is designed as a deliberate one-column reading order, not a squeezed desktop: 44px targets, no horizontal overflow, generous vertical rhythm, and advanced sections still reachable.
7. Every state remains usable: empty accounts, populated accounts, reconnect badges, login banners, status messages, focus rings, and long email addresses.
8. The result should read like a mature settings console — quiet, dense enough to scan, and unmistakably professional.

### Design tokens (existing app tokens only)
| Token | Value / role |
|---|---|
| Accent | `--primary / #BEFF00` — one primary action, active tab/state, focus ring |
| Canvas / surfaces | `#07080A` / `#0B0C0F` / `#131418` / `#17181C` |
| Text | `#EDEFF2` primary, `#A3A8B1` secondary; never below 14px for body/helper copy |
| Line | `rgba(255,255,255,.08)` resting, `rgba(255,255,255,.14)` hover |
| Semantic | success `#10B981`, warning `#F59E0B`, danger `#EF4444`; status only |
| Spacing | 4 / 8 / 12 / 16 / 24 / 32 / 48 |
| Radius | 8px controls, 12px rows, 16px cards |
| Icons | Lucide only, stroke 1.75; no emoji |
| Motion | 150–200ms ease; reduced-motion respected |

### Layout plan
- **Create Video / all viewports:** title label, full-width dark input, one-line hint. Input min-height 44px, radius 8px, 12px padding, secondary border, 2px lime focus ring.
- **Connected Accounts / 1440:** header on one row with status pill + Refresh at right; three account cards in one row; advanced model and voice-provider configuration inside one collapsed “AI engine & voice settings” disclosure.
- **Connected Accounts / 768:** two-column account cards; advanced disclosure remains collapsed.
- **Connected Accounts / 375:** one-column account cards; header and status stack; touch targets 44px; long emails wrap safely.
- **Video Quality / 1440 and 768:** compact card with three controls in one row; card head shares the row when space allows; hint under bitrate; status + Save Settings on a final line.
- **Video Quality / 375:** three controls stack with 12px gaps; subhead and hint remain readable; Save Settings is full width.

### Component list and ownership
| Component | Action | Owner |
|---|---|---|
| `src/app/assets/js/antigravity.js` | Compact Connected Accounts markup; wrap advanced sections in a native disclosure; preserve all IDs/handlers | builder-accounts |
| `src/app/assets/css/settings-accounts.css` | One authored file for three scoped sections: `#video-title-input`, `#view-antigravity`, and `#view-settings .sa-settings-grid`; appended after existing rules; no new CSS file or HTML edit | builder-css |
| `src/app/index.html`, `theme-v2.css` | NOT owned this round — unrelated workstreams are editing them concurrently; all changes must work without touching either file | team-lead |
| `scripts/qa-round23-ui-polish-visual.js` | Extend baseline harness with final-state checks and after screenshots | verification-qa |
| `UI_*.md`, `CHANGES.md`, `LOOP_LOG.md`, project memory | Evidence and final report | team-lead |

### Task graph
R23-0 baseline frozen → R23-1 auditors A–D ∥ → R23-2 lead freezes file ownership (no index.html/theme-v2.css edits) → R23-3 builder-accounts ∥ builder-css → R23-4 verification harness + after screenshots → R23-5 fresh-eyes review → R23-6 fix loop (Settings compaction + focus probe + mobile 2-up contract + before-evidence reconstruction) → R23-7 final gate and ledgers. No two builders edit the same file. Mobile 2-up is the accepted 375px layout.

### Acceptance
- UI-187, UI-188 and UI-189 reach `verified`; zero open issues in this round.
- Every original ID, onclick handler, IPC call, stored account and settings value remains intact.
- Before/after screenshots exist for all three surfaces at 1440/768/375; no overflow, clipped labels, console errors, or unreadable text.
- All existing static and Electron harnesses remain green; no `.exe` build.

### ROUND 23 closure (2026-11-29 18:19)
- R23-0 through R23-7 are complete. UI-187..UI-209, UI-221 and pre-existing UI-133 are verified; zero open or fixing issues. The mobile switch finding was renumbered from UI-210 to UI-221 because ROUND 25 owns UI-210.
- Accepted layout exception: final Video Quality at 375 keeps Resolution and FPS side-by-side; the earlier one-column plan was superseded by measured height and touch-target results.
- Final evidence: reconstructed before folder with honest metrics/supplements and 16 after PNGs plus 1 evidence JSON in `screenshots/after/round23-ui-polish/`; final post-audit after evidence 120 PASS / 0 FAIL and 0 console errors.
- Final gate: syntax 147 files / 0 failures at original closure; 20 static suites PASS; Electron Round 23 visual 117/0, wiring 9/0, shot-template UI 18/0, Settings/Connect visual PASS. The inherited `qa-autopilot-home-interactions.js` shot-direction failures and `qa-autopilot-home-visual.js` missing Round 24 IPC stub were later fixed by the final A–Z audit (24/0 and PASS). No `.exe` build.

## ROUND 18B — Create Video tab panels + Autopilot button contrast (2026-11-29)

### Problem
- Create Video Topic/Script renders, but Upload audio, Avatar video, JSON input and the step-two Voice & audio, Visual motion, Subtitle render tabs render empty.
- Autopilot Analyze channel, View channel and Add channel buttons mix green/white text so the labels are unreadable.

### Design direction
- Repair the shared tab-switch contract rather than duplicating panels: every tab control must map to a real panel that becomes visible with non-empty content.
- Use one readable lime-on-graphite treatment for Autopilot action labels, with explicit hover/focus colours and no mixed white/green text.
- Preserve all existing IDs, IPC handlers, form payload keys and navigation behaviour.

### Task graph
R18-0 baseline screenshots (qa-builder) ∥ R18-1 Create Video scout (cv-scout) ∥ R18-2 Autopilot contrast scout (ap-scout) → R18-3 cv-builder ∥ ap-builder → R18-4 verification harnesses (qa-builder) → R18-5 visual reviewer → R18-6 fixes → R18-7 final screenshots + full gate + ledgers (team-lead). File ownership is disjoint; nobody touches `main.js`, `preload.js` or antidetect files for this round.

### Acceptance
- Every reported Create Video tab has a distinct, non-empty, visible panel in a real-Electron interaction check.
- Analyze channel, View channel and Add channel labels are clearly readable at 1440/768/375 in normal, hover and focus states.
- Baseline and final screenshots exist; no stale/wrong-view captures; all static and Electron harnesses remain green.

### ROUND 18 — anti-detect profile manager (completed)
- Design direction: keep the graphite/lime web-app theme; add a calm, scoped profile rail and a single-page settings editor. One primary action per section, 14px body copy, 8px spacing grid, 44px touch controls and Lucide icons only.
- Desktop: 240px profile rail plus card grid. Tablet/phone: horizontal profile rail plus stacked cards. Edit dialog: two-column sections, one column on phones, scrollable with sticky action area.
- Final state: overflow menu on hover/touch, inline rename, full Edit settings, real GPU pairs, secure proxy import, clone and existing storage controls preserved.

## ROUND 19B — Autopilot focused workspaces (2026-11-29)

### Problem
- Saved channels -> View channel still exposes Visual Sources / Template Library.
- Open workspace -> Research or Video Ideas renders all legacy tabs/panels at once.
- Add Variety is still present although that workflow became Analyze channel.

### Design direction
- One focused workspace at a time: the chosen workspace panel only, with a clear active label and a back-to-channel path.
- Remove obsolete controls from the UI without destructive data deletion.
- Keep the graphite/lime language: one primary accent, 14px body text, 44px mobile targets, no duplicate tab strips or overflow.

### Task graph
R19B-0 baseline screenshots ∥ R19B-1 detail scout ∥ R19B-2 routing scout → R19B-3 workspace-builder CSS ∥ R19B-4 routing-builder JS/HTML → R19B-5 verification harnesses + after screenshots → R19B-6 visual reviewer → R19B-7 final gate and ledgers.

### Acceptance
- Visual Sources and Add Variety are absent from the UI; stored channel data remains intact.
- Research, Video Ideas and every other Open workspace target show only their own panel.
- Explicit legacy tab navigation still works when the user intentionally opens the tool strip.
- No P0/P1 visual defects; all static and Electron harnesses remain green.

## ROUND 20 — Shot template library: real previews, correct name, Create Video wiring (2026-11-29)

### Problem / target
- Autopilot Saved channels → View channel renders a “Template library” whose cards all show the same generic glyph. There is no preview and no visible proof of what a template does.
- The library heading and card labels do not name the content precisely. The user wants the template name/heading to read correctly.
- Applied templates already reach the render pipeline through `#shot-direction-input` → `payload.shot_direction` → `LocalPipelineWorker.shotDirection()`, but there is no user control in Create Video → Visuals & Motion to enable or disable that application.
- The `videosprint-final-stage-v1-main` reference establishes the intended interaction: categories, explicit per-card **Preview** before playback, **Use/Selected** choice, and an Auto option. We adapt that behavior to the app's existing graphite/lime design and plain JS stack; we do not import React or backend code.

### Design concept — what Google would do here
1. Treat the catalogue as a focused picker, not a wall of decorative tiles: a precise heading, one short explanation, one primary action (Apply templates), then categories → search → preview → choose.
2. Replace identical glyphs with truthful 16:9 previews generated from each template's `category`, `base` and `variant`, using a neutral sample frame so composition, colour, motion and overlay differences are actually visible.
3. Make preview user-initiated and calm: one card animates only after its Preview action; playback is 2–3 seconds, loops quietly, and stops on second click or when another card starts. Reduced motion shows a still frame.
4. Keep one accent. The lime colour is reserved for selection, primary action and focus; template variant colours are **content** inside the preview, not UI chrome.
5. In Create Video → Visuals & Motion add a fourth, compact section: “Shot templates” with an explicit enable/disable switch, a one-line current selection, and a secondary “Choose templates” disclosure. The side summary gains a Templates row so the state is always legible.
6. Enabled means the stored direction is copied into `shot_direction`; disabled means `shot_direction` is empty. No existing field, IPC handler or pipeline helper is removed.
7. Mobile is a single column with 44px controls; tablet uses a two-column card grid; desktop uses an auto-fill grid with generous gutters.

### Design tokens (reuse app brand; no new UI palette)
| Token | Value | Use |
|---|---|---|
| Accent | `--primary: #BEFF00` | primary action, selected card, focus ring, active switch |
| Canvas / surface / surface-2 / surface-3 | `#07080A / #0B0C0F / #131418 / #1C1D22` | page, card, nested control, preview well |
| Line | `rgba(255,255,255,.08)` | one 1px border; no heavy shadow |
| Text / secondary / muted | `#EDEFF2 / #A3A8B1 / #9BA1AC` mixed | body / helper / metadata |
| Preview content swatches | teal `#2DD4BF`, gold `#F5C451`, white `#F4F6F8`, navy `#183153`, red `#E45959` | template variant sample only, never UI chrome |
| Type scale | 12 / 14 / 16 / 20 / 24 px | body and helper text ≥14px in UI chrome; card metadata 12px only inside previews/counts |
| Spacing | 4 / 8 / 12 / 16 / 24 / 32 px | 8px grid |
| Radius | 8 / 12 / 16 px | controls / cards / preview frame |
| Motion | 180ms ease hover/focus/disclosure; 2–3s preview loop | no decorative animation; reduced-motion respected |
| Icons | Lucide only (`play`, `pause`, `check`, `search`, `layout-template`, `sliders-horizontal`) | one consistent set |

### Layout plan
- **1440:** Autopilot gallery below channel detail; category tabs and search in one toolbar; cards `repeat(auto-fill, minmax(180px, 1fr))` with 16px gutters. Create Video step 3 gets a full-width fourth section above More options; side panel keeps the live Templates row.
- **768:** gallery cards two columns; Create Video main column and side panel stack; switch row and Choose button remain on one line.
- **375:** gallery cards one column, search full width, all interactive controls ≥44px; Create Video switch row wraps cleanly and the gallery disclosure opens inline without horizontal overflow.

### Component list and ownership
| Component | Action | Owner |
|---|---|---|
| `src/app/assets/js/shot-template-ui.js` (new) | Shared catalog renderer: category tabs, search, show-more, truthful CSS preview, Preview/Stop, Use/Selected, state per scope | builder-shared |
| `src/app/assets/css/shot-template-ui.css` (new) | Scoped `stg-*` tokens, preview mock frames, states, responsive rules, reduced motion | builder-shared |
| `src/app/index.html` | Load shared script/CSS (lead, before builders); step-3 markup + Templates summary row + scoped Create Video styles | builder-cv |
| `src/app/assets/js/ap-home.js`, `src/app/assets/css/autopilot-home.css` | Use shared renderer in `templateGallery()`; keep `home-*` action IDs/classes and Apply behavior | builder-ap |
| `src/app/assets/js/dashboard.js` | Enable/disable switch, direction source cache, selected summary, payload guard | builder-cv |
| `scripts/qa-shot-template-ui.js` (new) | Real-Electron screenshots at 375/768/1440 + interaction/payload assertions | builder-qa |
| `UI_*.md`, `screenshots/` | Before/after evidence, issues, change log, final gate | lead |

### Task graph
R20-0 baseline captures + four parallel read-only auditors (lead/auditors) → R20-1 shared module + CSS (builder-shared, finishes first) → R20-2 Autopilot integration ∥ R20-3 Create Video integration (builders ap/cv, disjoint files) → R20-4 verification harness (builder-qa) → R20-5 fresh visual reviewers → R20-6 fixers grouped by file → R20-7 re-verify, full gate, ledgers. No two builders edit the same file at the same time.

### Acceptance
- Every card has a distinct, truthful preview; Preview/Stop and Use/Selected work; search/category/show-more work; no console errors.
- Heading reads “Shot template library”; Create Video step 3 has a working Shot templates enable/disable control and a live summary.
- Enabling applies the saved direction to `payload.shot_direction`; disabling sends an empty direction and the worker ignores templates.
- Before/after screenshots exist at 375/768/1440 for both surfaces plus selected/preview/disabled states; all existing harnesses stay green.

### Round 20 status (end of build)
| Task | Owner | Status |
|---|---|---|
| R20-0 baseline captures + audits | lead + auditors A/B/D + reference scout | done (UX auditor C hit a provider rate limit; wiring audit completed by lead against the same files) |
| R20-1 shared preview module + CSS | lead (builder-shared agent hit a provider rate limit before writing files) | done |
| R20-2 Autopilot integration | lead | done |
| R20-3 Create Video integration | lead | done |
| R20-4 visual/interaction harness | lead | done — 18/18 checks pass |
| R20-5 fresh visual review | lead | done — three defects found, UI-163..UI-165 |
| R20-6 fixes | lead | done |
| R20-7 final gate + ledgers | lead | done — 17/17 Node static suites, 11/11 Electron harnesses exit 0, dedicated QA 18/18, 16 after-captures viewed |

### Round 21 status
| Task | Owner | Status |
|---|---|---|
| R21-1 Quick setup modal with ordered proxy lines | lead | done |
| R21-2 Test proxy row/menu action and extra check presets | lead | done |
| R21-3 Scoped CSS for modal, textarea, status and 44px mobile controls | lead | done |
| R21-4 Playwright/CDP visual and interaction verification | lead | done — 29/0 quick-setup, 27/0 real profiles |

## ROUND 22 — Tools Hub Image Generator (2026-11-29)

### Design concept — what Google would do here
1. Put the new tool exactly where the user asked: beside Voice Studio in the Creator Tools hub, with the same card shape, one Lucide icon set, and plain human copy.
2. The workspace has one job: type prompts, press Generate, see the pictures. The textarea is the hero; everything else is secondary and quiet.
3. One line = one prompt. The counter says so in plain words ("3 prompts · one line each"), so the rule is understood without help text.
4. One clear primary action per section — **Generate images** — with a single progress line and a small ordered status list instead of a wall of spinners.
5. Calm graphite surfaces, one lime accent for primary action/focus/success, 1px borders, 12px radii, no gradients, no glow, no decorative motion.
6. Design all states: empty results, validating, generating, partial failure, signed-out Flow, success, and long prompt text. Every error gives the next action.
7. Desktop is a focused two-column workspace; tablet and phone stack to one column with 44px controls and no horizontal overflow.

### Design tokens (app brand; no new palette)
| Token | Value | Use |
|---|---|---|
| Primary | `#BEFF00` (`var(--primary)`) | Generate button, focus ring, success check, active ratio chip |
| Canvas / surface / surface-2 | `#07080A / #0B0C0F / #14161C` | page, card, textarea well |
| Border | `rgba(255,255,255,.08)` | single 1px card/input border; no heavy shadow |
| Text / secondary / muted | `#EDEFF2 / #A3A8B1 / #9BA1AC` | body / helper / metadata, ≥14px in UI chrome |
| Error / warning | `#F87171` / `#F5C451` | semantic status only |
| Type scale | 12 / 14 / 16 / 20 / 24 px | 14px body floor; 12px only for counters/captions |
| Spacing | 4 / 8 / 12 / 16 / 24 / 32 px | 8px grid |
| Radius | 8 / 12 px | controls / cards; no 16px sprawl in this section |
| Motion | 180ms ease | hover, focus, open/close; reduced-motion respected |
| Icons | Lucide only (`image`, `arrow-left`, `sparkles`, `folder-open`, `check-circle-2`, `alert-circle`) | one consistent set |

### Layout plan
- **1440:** two-column grid, prompts card `minmax(0,1.1fr)` and results card `minmax(0,1fr)`, 16px gutter, max width 1280px. Results show a 3-col thumbnail grid plus ordered status list.
- **768:** one column; prompts above results; ratio chips stay on one row.
- **375:** one column, 44px minimum controls, textarea min-height 200px, thumbnails 1–2 columns, no page overflow.

### Component list and ownership
| Component | Action | Owner |
|---|---|---|
| `main.js` / `preload.js` | Additive batch IPC + progress event (contract above) | builder-ipc |
| `src/app/assets/js/image-generator.js` (new) | `window.ImageGeneratorTool`: prompt parsing, validation, batch state, results rendering, error/empty states | builder-ui |
| `src/app/assets/css/image-generator.css` (new) | Scoped `ig-*` tokens, layout, states, responsive and a11y | builder-ui |
| `src/app/index.html` + `tools.js` | Tool card, new view markup, title labels/links, CSS/JS loads | builder-shell |
| `scripts/qa-image-generator-visual.js` (new) | Real-Electron before/after captures at 1440/768/375 with stubbed Flow IPC; interaction and payload assertions | lead |
| `UI_*.md`, `screenshots/`, other ledgers | Evidence, issues, change log, final gate | lead |

### Task graph
R22-0 scouts + baseline → R22-1 contract → R22-2 IPC ∥ R22-3 UI module/CSS ∥ R22-4 shell wiring → R22-5 harness → R22-6 integration → R22-7 diff review → R22-8 fix loop → R22-9 final gate. No two builders edit the same file; `main.js`/`preload.js`, new UI files, and `index.html`/`tools.js` are disjoint sets.

### Acceptance
- First-time user sees the tool in Creator Tools, opens it, understands "one line = one prompt" immediately, and can generate N images in one batch.
- Flow signed-out, empty input, partial failure, and success states are all visible and actionable; no console errors.
- Before/after screenshots at 1440/768/375; zero open UI issues; all existing harnesses green.

## ROUND 24 — keyless visual sources (design direction)

### Concept
A first-time user should see five truthful source cards and one small provider control under Web Images. No card mentions a key, a login, or a browser session. Settings replaces the obsolete key card with one quiet "Visual sources" card explaining that media comes from public web sources and where to choose them. Autopilot stops offering a second vocabulary: it shows the same five sources with the same names and descriptions. Everything uses the existing graphite/lime tokens, 4/8/12/16/24px spacing, 12px radius, and Lucide icons only.

### Tokens (reused, no new palette)
- Surface `#111311` / `#171a17`, border `rgba(255,255,255,0.08)`, text `#f2f5ef` / `#a6ada3`, primary lime `#beff00`, focus ring `2px #beff00` at 2px offset.
- Type scale 12/14/16/20/24px; body ≥14px; weight 500/600/700; system font stack already in `fonts.css`.
- Radius 8px for cards, 6px for switches; 150–200ms ease transitions; no gradients or glows on new controls.
- 44px minimum touch target for both toggles and mobile labels.

### Layout
- Desktop: source grid unchanged (3 columns at 1440, 2 at 768, 1 at 375); provider switch row directly beneath the Web Images card, inside the section, full width.
- Mobile: provider switches stack with 44px rows; hint text wraps once; no horizontal overflow.
- Settings: one card with two static provider rows and a link-style "Choose sources in Create Video" action.

### Components
- Restyle: `.visual-source-btn`, `.wz-note`, `.sa-card` (Settings), `.ah-visual-option`, `.av-switch` (Autopilot).
- New: `#web-image-providers` segmented on/off control with `role="group"`, labelled checkboxes, live status text; scoped CSS in `theme-v2.css`/`autopilot-home.css`, no new dependency.

### Round 22 final status
| Task | Owner | Status |
|---|---|---|
| Baseline captures + four auditors | lead + auditors A-D | done — UI-168..UI-182 logged |
| Additive batch IPC + progress bridge | builder-ipc / fixer-ipc | done |
| Scoped `ig-*` module + CSS | builder-ui / fixer-ui | done |
| Tool card, view markup, routing, keyboard | builder-shell / fixer-shell | done |
| Visual/interaction harness | lead | done — 45/45 checks, 14 captures |
| Fresh-eyes screenshot review + fixes | lead + fixers | done — UI-183..UI-186 found and verified |
| Real generation through connected Google Flow | lead | done — 3 PNGs viewed |

Design outcome: Creator Tools now has a fourth balanced 2×2 card; the workspace uses one lime primary action, a plain one-prompt-per-line textarea, ordered per-prompt status, ratio-aware thumbnails, designed empty/loading/success/partial-failure/signed-out states, 44px touch targets, 14px body copy, visible focus and a compact mobile header.

## ROUND 28 — Visuals & Motion FX (design direction)

### Concept
What Google would do here is turn a dense control dump into a quiet setup sheet. The card gets a real title, clear sections and one rhythm; numbered steps become calm labels, not lime badges. Source tiles are equal cards with provider settings moved into one full-width row beneath them, so the grid never goes ragged. Character lock becomes one self-contained sub-card with a plain-language description, a proper portrait preview label and two clear switches. Camera motion stops being an 18-row wall: Auto Mix is featured, the rest are 44px pills in a 4-column grid (2 on phones), and the helper sentence sits under the heading where it can be read. The lime accent is reserved for selection outlines and the one footer CTA; neutrals carry 90% of the surface. A single scoped stylesheet loaded after the wizard styles owns every override, so no other page or data path changes.

### Tokens (reuse first, then scoped aliases)
- Surfaces: `#0F1013` card, `#121418` control resting, `#15171B` control hover/inset, `rgba(12,13,16,.96)` mobile sticky recap.
- Borders: `rgba(255,255,255,.09)` resting, `.16` hover, `rgba(190,255,0,.55)` selected outline.
- Text: `#EDEFF2` primary, `#A3A8B1` secondary, `#8A8F98` tertiary (AA ≥4.5:1 on graphite).
- Accent: `#BEFF00` primary, `rgba(190,255,0,.10)` selected tint; no orange/blue icon colours, no gradients, no glows.
- Type: 12/14/16/20px; body and helper copy ≥14px; numbers/eyebrows may stay 12px.
- Spacing: 4/8/12/16/24px only. Radius: 16px cards, 12px controls, 999px pills. Elevation: 1px border + 1px inset highlight; no heavy shadow.
- Motion: 180ms ease; `prefers-reduced-motion` disables all step-3 transitions.
- Icons: Lucide only, 16px default, inheriting text colour.

### Layout
- Desktop ≥1260: main form left, sticky recap right; recap fills its column with the motion preview plus a 2-column summary. Source tiles 5-up; provider row full-width; motion chips 4-up with Auto Mix spanning two cells.
- Tablet 768: source tiles 3-up; recap becomes a compact sticky strip above the form (preview + 3-column summary) so choices have live feedback; motion chips 4-up.
- Phone 375: source tiles 2-up with AI Videos spanning the final row; recap strip stays sticky with preview + 2-column summary; motion chips 2-up at 44px; footer Back/Next share one row with the step counter below.

### Components
| Component | Action | Owner |
|---|---|---|
| `src/app/assets/css/visuals-motion-fx.css` (new) | Scoped tokens, card/header, source grid, provider row, style/lock sub-card, motion grid, recap strip, states, responsive, a11y | builder-visual |
| `src/app/index.html` | Load the new stylesheet after the wizard style; four copy/label fixes and a portrait-preview label; `aria-hidden` on decorative check badges | builder-shell |
| `src/app/assets/js/visuals-motion-fx.js` (new) | Additive `aria-pressed` sync for source tiles, pacing chips and motion chips; no data or pipeline changes | builder-a11y |
| `scripts/qa-visuals-motion-visual.js` (new) | 15 real-Electron before/after captures + measurements at 1440/768/375 | lead |
| `UI_*.md`, `screenshots/` | Issue ledger, change log, evidence, reviewer loop | lead |

### Task graph
R28-0 baseline + four auditors (done) → R28-1 design tokens/concept (this section) → R28-2 scoped CSS build → R28-3 shell copy/A11Y markup → R28-4 after captures + two to four reviewers → R28-5 fix loop by file → R28-6 final gate (syntax, static suites, Electron harnesses, no `.exe`). Builders own disjoint files; the CSS file is written before the shell markup so no two agents edit the same file concurrently.

### Acceptance
- Every UI-231..UI-271 issue is fixed, deferred with reason, or verified as a harness artefact; zero open issues.
- Before/after images exist for all 15 states; no overflow at 375px; 44px touch targets; 14px body copy; visible focus rings.
- All existing IDs, handlers, IPC and data flow unchanged; regression suites stay green; no console errors.

### ROUND 28 final status
All tasks R28-0..R28-6 are done. Four audit reports, two review passes and two focused re-checks were completed against real screenshots; 41 logged issues are verified and zero remain open. Final evidence: `screenshots/before/visuals-motion-fx/` and `screenshots/after/visuals-motion-fx/` (15 PNGs each plus `evidence.json`). Syntax 160/0; static 52/0, 16/0, 19/0, 41/0, 42/0, 10/0, 10/0; Electron 120/0, 17/0, 24/0, 18/0 plus PASS for round23 wiring, round24 media, shot templates, autopilot visual and settings/accounts visual. No `.exe` build.

### ROUND 28C — pacing state visibility (done)
Design direction: selected controls must look selected, and toggles must state their state. One lime selection treatment for pacing chips; one lime ON / red off treatment for the long-form control; short recap labels so 375px never truncates. Scope stays inside `#wizard-step-3`; no data, IPC or pipeline changes. Owners: CSS in `visuals-motion-fx.css`, recap/toggle DOM in `dashboard.js`, short labels in `index.html`, evidence in `qa-pacing-interaction.js`. Verification: six real-click assertions per viewport pass at 1440/768/375; syntax 173/0; static 16/0, 52/0, 41/0, 19/0, 41/0, 10/0; Electron after-phase 12/0, 36/0, 17/0, 18/0 plus step-3 visual 15 states / 0 console errors / 0 overflow. UI-275..UI-278 verified; zero open.

### ROUND 31 — output format UI (done)
Design direction: the output frame is a channel-level production setting, visible in Autopilot and mirrored in Create Video. Desktop/tablet/mobile use the same scoped chips with an explicit `aria-pressed` selected state; 16:9 copy explains strict landscape matching, while 9:16/1:1 copy states scaling. Owners: `ap-home.js` + `autopilot-home.css` for UI, engine/store for persistence, `desktop-adapter.js` for payload handoff, new Electron harness for evidence. Acceptance: ratio survives save/load, visibly restores in Create Video, reaches the queued job payload, and strict 16:9 search skips non-matching media. Verification: `qa-round31-aspect-ratio.js` 10/0 with three screenshots; UI-297..UI-300 verified; zero open.

### ROUND 34 — channel form state and Create Video handoff (done)
Design direction: state edited by the user must survive asynchronous checks and re-renders, and the selected upload job must own its title. The AI styles/Flow/Character lock panel must open whenever Autopilot hands off `ai_images`. Owners: `youtube-channels.js` for draft/upload state, `ap-home.js` for source handoff, `dashboard.js` + `qa-pacing-interaction.js` for click wiring and probe reachability. Acceptance: edited handle is submitted, selected job title is submitted, AI panel is visible after handoff, and pacing IPC stubs are reachable. Verification: Electron `qa-youtube-channels.js` 25/0, `qa-round31-aspect-ratio.js` 11/0, pacing PRELOAD_IPC PASS at 1440/768/375; UI-306..UI-310 verified; zero open.

### ROUND 33b — network-only Connect Accounts UX (done)
Design direction: the only Gmail action in Connect Accounts is one-click “Connect Gmail”; no OAuth client JSON, authorization-code modal or user YouTube Data API key. Network rows use a `Connected` badge and a network-aware disconnect that cannot touch OAuth destinations or creator sessions. Owner: `antigravity.js` for UI, `youtubeChannelManager.js` for session/registry isolation, QA harnesses for evidence. Acceptance: one bridge call, Toast progress/error, Gmail row appears immediately, single-start guard, disconnect removes only that network row, and 1440/768/375 layouts have no overflow. Verification: Electron `qa-youtube-network-connect.js` 16/0, `qa-youtube-oauth-client.js` 18/0, `qa-youtube-channels.js` 25/0; static 17/0, 13/0 and 57/0; zero open. Live Google sign-in remains user-gated.

### ROUND 40 — design direction (pending audit)
Target: Connect Accounts key field and the Autopilot control room channel run. Direction: reuse existing scoped tokens, one clear primary action per screen, masked secret input with explicit Save key / Saved / Invalid states, and a single primary "Analyze channel" / "Start run" with test mode and provider choices as secondary controls inside Advanced.

Design direction: the new key card is a peer of the Groq card, not a new visual language. It uses the same dark neutral surface, 1px border, 12px radius, zap/key line icon, 14px body text and lime primary button. The raw key is never displayed; confirmation is a masked `****####` status line. Autopilot run defaults are compact checkboxes in a collapsed Advanced group so first-time users see only the channel URL and one primary action.

Tokens reused from the app: surface `#1d1f24`-family neutrals, primary lime `#c8ff00`-family accent, text `#f5f6f7` / muted `#a8acb3`, 4/8/12/16/24 spacing, 12px card radius, 1px borders, 150–200ms transitions, Lucide icons only.

Components changed: key card (new), run-defaults checkbox group (new), delegated checkbox activation (fix), responsive styles for both. Verification: 1440/768/375 before/after captures, zero overflow, visible focus, no console errors.

## ROUND 55 — reference-parity Control Room design direction (in progress)
### Design concept
1. Keep the app's dark, calm visual language; "professional" here means dense but legible, not a new light theme.
2. Restore the reference's two-pane workspace: a narrow persistent channel rail on the left and a focused detail workspace on the right.
3. Make all 13 tabs visible and numbered; no hidden legacy mode, no dead tab, no action that only says it is unavailable.
4. Every tab gets one primary action, a short plain-language explanation, then progressive disclosure: prompt/editor, generated result, validation, secondary tools.
5. Analyze channel becomes a visible sequence, not a static "Analyzing…" label: a progress bar plus numbered steps move `waiting → running → done` with one status line.
6. Reuse the app's lime accent only for primary actions, active tabs and completed steps; neutrals carry the rest of the surface.
7. Use real channel data, real artifact text and honest empty/error states so the first-time user can tell what happened.
8. Mobile keeps the same information architecture but becomes a single column with horizontally scrollable tabs and 44px touch targets.

### Reference evidence
- User screenshots: `screenshots/before/control-room-reference/video-ideas-reference.png`, `niche-choice-reference.png`, `script-template-reference.png`, `metadata-reference.png`, `thumbnail-template-reference.png`, `channel-creation-reference.png`, `settings-reference.png`.
- Current baseline: `screenshots/before/round55-control-room-baseline/` (analyze/saved/analytics at 375/768/1440) and `screenshots/before/round55-control-room-tabs/` (12 tabs at 375/768/1440).
- Reference logic: `E:/.../a-b-v4/templates/index.html:10736-10828,10968,11990-12097,15812-15867,16472-16800`; `E:/.../a-b-v4/static/app.css:1540-1555,1795-1817,2081-2130`; `E:/.../a-b-v4/docs/control_room_preview.html:457-472`.

### Design tokens (reuse existing app tokens; no new palette)
| Token | Value | Use |
|---|---|---|
| `--ar-bg` | `#0b0d12` | page background |
| `--ar-surface` | `#161920` | main workspace surface |
| `--ar-surface-2` | `#1d2027` | cards, raised panels |
| `--ar-surface-3` | `#242831` | inputs, hover surfaces |
| `--ar-border` | `#2b3038` | 1px card/input borders |
| `--ar-text` | `#f5f6f7` | primary text |
| `--ar-muted` | `#a8acb3` | secondary text |
| `--ar-primary` | `#c8ff00` | primary action, active tab, completed step |
| `--ar-primary-ink` | `#0b0d12` | text on lime |
| `--ar-success` | `#64d98a` | validated state |
| `--ar-warning` | `#f5c451` | review/conflict state |
| `--ar-error` | `#ff6b6b` | error state |
| Type scale | 12 / 14 / 16 / 20 / 24 / 32 px | labels / body / emphasis / section / page / hero metric |
| Spacing | 4 / 8 / 12 / 16 / 24 / 32 / 48 px | 8px grid |
| Radius | 8 / 12 / 16 px | chips / cards / panels |
| Elevation | `0 1px 2px rgba(0,0,0,.28)` + 1px border | cards; never heavy shadow plus heavy border |
| Motion | 180–240ms `ease` | hover, focus, tab, tracker width; reduced-motion still shows state |
| Icons | Lucide only | no emoji as UI icons |

### Layout plan
- Desktop ≥1180px: sidebar ~200px app rail, Control Room rail 280–320px, detail workspace `minmax(0,1fr)`; tab strip wraps to two rows only if needed; prompt and generated result stack vertically inside the active tab.
- Tablet 768–1179px: Control Room rail collapses above the detail workspace; tabs horizontally scrollable with visible active pill; cards stack to one or two columns.
- Phone ≤559px: single column, sticky tab bar, 44px controls, tables scroll inside their own container, no horizontal body overflow, long channel names ellipsize with full text in title/aria.

### Component list
| Component | Action | Owner |
|---|---|---|
| `src/app/assets/css/control-room.css` (new) | Scoped `ar-*` tokens, shell, rail, tabs, cards, prompt/result pairs, chips, tracker, states, responsive | builder-shell |
| `src/app/assets/js/control-room.js` (new) | Tab helper, tracker DOM updates, generic card/state helpers, no duplicate action dispatch | builder-shell |
| `src/app/index.html`, `autopilot-v2.js`, `autopilot-v2.css` | Load scoped layer, mount 13 tabs, remove duplicate `[data-ap2-action]` routing, preserve existing IDs | builder-shell |
| `ap-research.js` | Research + transcripts: evidence table, transcript rows, real actions, empty/error states | builder-research |
| `ap-channels.js`, `ap-settings.js` (new if needed) | Niche choice, script template, channel creation, settings, test-all-13-steps | builder-niche |
| `ap-content.js` | Video ideas, metadata, thumbnail template: metrics, prompt editors, generated results, validation | builder-content |
| `ap-ops.js`, `ap-history.js` (new if needed) | Jobs, publishing, run history, daily history with filters and states | builder-ops |
| `autopilotEngine.js`, `autopilotStore.js`, `autopilotAiWorkspace.js` | Stage events, retries, validation, persisted fields | builder-engine |
| `main.js`, `preload.js` | Forward stage events; no new key/cookie surface | builder-bridge |
| `scripts/test-round55-control-room.js`, `scripts/qa-round55-control-room.js` | Static + real-Electron evidence at 375/768/1440 | builder-qa |

### Task graph
R55-0 scouts done → R55-1 baseline + contracts (this section) → R55-2 shell/tokens → R55-3–R55-6 parallel tab builders → R55-7/8 engine+bridge → R55-9 harnesses → R55-10 diff review/fix loop → R55-11 screenshots + final review. Shared ledgers stay with the lead; builders use disjoint private ledgers.

### Acceptance
- All 13 tabs render with reference order and labels; no hidden legacy toggle required.
- Analyze tracker visibly advances once per stage with real event data; no static "Analyzing…" only state.
- No visible control says "not available in this build"; any handoff says exactly where it goes.
- Before/after screenshots exist for every tab and Analyze state at 375/768/1440; zero overflow; 44px mobile targets; zero open UI issues.

---

## ROUND 56 — Niche-Copier-style Control Room: Analyze channel / Saved channels (2026-12-01)

### Intake (user request, restated)
- Make the Autopilot Control Room open like the Niche Copier tool: first tab **Analyze channel**, second tab **Saved channels** (the 13 workspace tabs stay after them).
- One click on **Analyze channel** runs every Autopilot phase (research → transcripts → script template → video ideas → metadata → thumbnail template → channel creation → saved) one by one with the Niche-style animated tracker, using the saved YouTube Data API key, real captions and the connected Antigravity account.
- Saved channel cards carry **View** and **AI analysis** buttons; **View** shows every detail of the channel inline (no tab jumps).
- Must be tested end to end on `https://www.youtube.com/@alex_lastclimb/videos`.

### Audit summary (what was wrong before this round)
- Landing was the legacy Research tab; the Analyze/Saved home existed only behind a rail button with the 13-tab strip visible and no active tab (`scout-ui-compare.md` C1).
- No live channel preview; saved cards had no thumbnail and no AI button; the detail showed 16 summary rows and 11 buttons that opened legacy tabs (C2-C4).
- Tracker was animated but visually unlike Niche (vertical digit list, flat bar, no pulse).
- Engine: `transcripts` stage completed after the four AI stages and caption failures were reported as "research" failures (`scout-engine-e2e.md` 1.7, 8).

### Design concept — what Google would do here
1. Two calm entry tabs; the workspace tabs are the deep-dive, not the front door.
2. Analyze = one input, one primary button, one honest progress tracker that names every phase in order.
3. Saved channels = scannable cards with a thumbnail, a status chip and two clear actions (View, AI analysis); View opens a single scrollable page with one collapsible section per phase.
4. Reuse the Niche Copier visual vocabulary (lime accent, soft cards, digit → spinner → check) so the two tools feel like one product.

### Tokens
Reuse the Control Room tokens (`--ar-*`) and the Niche values from `index.html:82-180`: accent `#BEFF00`, bar gradient `linear-gradient(90deg, rgba(190,255,0,.55), var(--primary))` with `0 0 10px rgba(190,255,0,.45)` glow, 600 ms bar transition, 300 ms row/dot transitions, `arStepSpin` 1 s + `arStepPulse` 1.4 s, 12/16 px radii, type 12/14/16/20, Lucide 0.460 icons (`scan-search`, `bookmark`, `sparkles`, `eye`, `check`, `circle-alert`).

### Layout
- Tab strip: `[Analyze channel] [Saved channels] | Research … Settings` (unchanged keys).
- Analyze panel: hero + URL input + primary button + live preview card + tracker + Advanced `<details>`.
- Saved panel: head (count + Add channel) + card grid; View → detail page (Back, head with avatar/actions, phase sections, format/workspaces/gallery/avatar).
- ≥1024 px: horizontal 8-step tracker; <1024 px: vertical rows; <600 px: stacked tables; 375/768/1440 verified.

### Task graph (parallel, disjoint files)
| Builder | Files | Depends on |
|---|---|---|
| shell | `autopilot-v2.js`, `index.html` (Control Room block) | contract |
| home | `ap-home.js`, `control-room.js` | contract |
| styles | `control-room.css`, `autopilot-home.css` | contract (class names) |
| engine | `main.js`, `autopilotEngine.js`, `youtubeDataApi.js`, `videoDubber.js`, `autopilot.js` | contract |
| qa | `scripts/e2e/control-room-analyze.e2e.js`, `scripts/test-round56-control-room.js`, legacy harness updates | all (runs after integration) |
| lead | integration, live E2E on @alex_lastclimb, review, ledgers | all |

## ROUND 56c outcome - what actually shipped

Reference: the Niche Copier screen the user supplied (two pills, one labelled
card, lime CTA, soft cards on near-black).

- Intake: the user rejected the round-56 first attempt because (a) the WORKSPACE
  rail was still there, (b) the 13 legacy tabs were still the navigation, and
  (c) Analyze jumped to "Video ideas" instead of the analyzed channel.
- Concept: treat the whole Control Room as a tool page, not a workspace. Two
  tabs, one primary action, and a channel View that owns every phase.
- Tokens: existing `--ar-*` / `--ah-*` dark palette kept; lime `#beff00` accent;
  no new palette.
- Layout: flush shell, hero head, pill tabs, `.ah-nc-card`, compact saved rows,
  stacked phase cards at 1 column, wrapping chips below 900 px.
- Task graph executed: shell -> home views -> 13 phase cards -> screenshot loop
  -> live E2E -> ledgers. Parallel builders were attempted first but the
  account's managed-model quota was exhausted; the lead finished the build.
- Result: static R56 26/26, static R55 113/0, live E2E 39/39 on @alex_lastclimb,
  probe 0 problems, screenshots in `screenshots/after/round56-e2e/` and
  `screenshots/after/round56c-probe/`.

## Connect Accounts & AI Models — redesign plan (CALE)

### Design concept (what Google would do here)
1. Treat the screen as a short setup journey, not a warehouse of seven disconnected cards.
2. Put the dependency map at the top: AI planning (Antigravity) → visuals (Google Flow) → publishing (Gmail/YouTube). Voice providers and API keys are clearly labelled supporting setup.
3. Keep Antigravity accounts, quota, model routing and voice providers inside one continuous "AI Engine" section so the relationship is visible without scrolling between unrelated panels.
4. Exactly one filled primary action per section; everything else is outlined or text. Lime means "do this next", never decoration.
5. Use the app's existing dark theme deliberately: one calm page surface, lifted cards, 1px borders, 12/16px radii, no glow or gradient.
6. Design real terminal states: structured skeleton while loading, a cause-and-next-step error banner, a terminal quota-unavailable line instead of a perpetual spinner, and one clear CTA per empty state.
7. Keep every existing ID, handler, IPC call and dataset binding unchanged; the work is markup order, scoped CSS and honest state copy.

### Design tokens (reuse existing `--sa-*` variables; no new dependency)
- Surfaces: page `#07080A` (`--sa-bg`); card `#111318` (lifted from `--sa-surface`); card hover `#171A20`; inset field `#0C0E12`.
- Lines: default `rgba(255,255,255,.10)`, strong `rgba(255,255,255,.18)`; 1px border **or** subtle shadow, never both heavy.
- Text: primary `#EDEFF2` (24px title / 16px section / 14px body); secondary `#A3A8B1` (14px helper); muted `#8A9099` (12px metadata only). Minimum body 14px, helper 12px.
- Accent: primary lime `#BEFF00` only on the single primary action per section and focus rings. Success `#10B981`, warning `#F59E0B`, error `#EF4444` only for actual state.
- Spacing: 4/8/12/16/24/32/48 on an 8px grid. Radius: 8px controls, 12px inner panels, 16px cards.
- Type: one UI family already set by the app; scale 12/14/16/20/24. Icons: Lucide only, 20px in cards, 24px in section headers.
- Motion: 150–200ms ease on hover/focus; visible 2px focus-visible ring on every control.

### Layout plan
- **1440px:** max-width 1200px hero; compact 3-step flow map; AI Engine section uses 2 columns — accounts/quota left, model routing + voice providers right. Creation & Publishing uses 2 cards; API Keys uses 2 cards. No orphan card.
- **768px:** hero actions wrap below copy; AI Engine columns collapse to one; account/API cards become 2-up where they fit; flow map wraps cleanly.
- **375px:** single column, 16px page padding, 44px touch targets, stacked hero actions, flow map becomes 3 short rows, model selects 16px to avoid iOS zoom, API key buttons wrap full-width, no horizontal overflow.

### Components / ownership
- Reuse: `.sa-wrap`, `.sa-card`, `.sa-row`, `.sa-avatar`, `.sa-badge`, `.sa-control`, `.sa-primary/.sa-secondary`, `.sa-empty`, `.ca-account-grid`, `details.ca-advanced` (must stay closed by default for the existing contract tests).
- New scoped classes in `connect-accounts.css`: `.ca-v2`, `.ca-hero*`, `.ca-flow*`, `.ca-notice`, `.ca-section*`, `.ca-engine*`, `.ca-card-grid`, `.ca-skeleton*`.
- No changes to `src/engine/*`, `main.js`, `preload.js`, APIs or data flow. No external packages.

### Task graph (no two builders on the same file at once)
1. **B1 — Layout/styling (owner: ui-builder-layout):** create `src/app/assets/css/connect-accounts.css` with all tokens and responsive rules; add its `<link>` after `settings-accounts.css` in `index.html`. Done before B2 markup so the class contract is fixed.
2. **B2 — Structure/states (owner: ui-builder-structure):** restructure only `AntigravityUI.render()` and `renderSkeleton()` in `src/app/assets/js/antigravity.js` to emit the new section classes, one CTA per card, non-duplicated labels, flow map, honest quota error copy, skeleton placeholders, focus-safe switch markup, `role="status"` on offline copy. Preserve all existing IDs/handlers and the closed `<details class="ca-advanced">`.
3. **B3 — Verification harness (owner: ui-builder-qa):** keep `scripts/qa-connect-accounts-visual.js` able to capture all five states at three viewports; add a small static wiring check only if needed. Runs after B1/B2.
4. **R1–R3 — Reviewers:** look at fresh screenshots, not code summaries; judge hierarchy, spacing, contrast, mobile, states and functionality; log findings in `UI_ISSUES.md`.
5. **F1 — Fixer:** resolves all open issues grouped by file, then triggers a fresh screenshot pass.

Status: Phase 0 screenshots captured and inspected; Phase 1 audit logged (UI-400..UI-439); Phase 2 plan written; Phase 3 team sized (4 auditors + 2 builder roles + 1 QA + 3 reviewer roles + 1 fixer). Parallel sub-agent execution was blocked by an account usage-limit error after the four audits, so the lead executed B1/B2 and all screenshot reviews directly rather than stalling. Phases 4–7 complete: final after screenshots exist for every changed screen/viewport/state; all redesign issues are closed. A–Z passes found and fixed BUG-885..BUG-907 (capture truncation, stale page after clear, unprotected baseline overwrite, stubbed cleanup test, native disclosure marker, false-green console checks, short Lucide wait, stale ledgers, weak cleanup assertion, QA artefacts, missing busy state, unstubbed IPC channels, whitespace noise, wrong-dated memory log, repeated count drift, tolerated resize failure, and the interaction harness 4200px capture cap). Final gates: syntax 402/0 at the last canonical re-run (the count can drift while unrelated workspace files land); static 52/0 and 43/0; Clear-completed 22/0; visual 15/15 with `consoleErrors=0`; live interaction 111/120 with the 9 failures being legacy Round-23 height/card-count metrics superseded by the new three-section layout (all functional checks, IDs, handlers, disclosure open/close, zero renderer console errors, zero main-process stderr errors, and zero overflow passed); `git diff --check` clean for the edited files. No `.exe` build or install was run.

### ROUND 64 UI closure — exact videosprint template gallery
- Scope: the two visible template surfaces only — Autopilot Saved channel → template stage, and Create Video step 4 → Visuals & Motion picker.
- The exact source `TemplateGallery` is mounted in a shadow host from the compiled classic-script bundle, with source CSS injected inside the shadow root so host app styles cannot leak into it.
- Verified at 375 / 768 / 1440: 1,348 total, eight category tabs with exact counts (370 / 95 / 145 / 118 / 60 / 120 / 285 / 155), real per-card previews, one active preview at a time, zero horizontal overflow, and unique non-stale screenshots.
- Real-Electron harness `scripts/qa-source-template-ui.js`: 21 checks / 0 failures, evidence `screenshots/after/source-templates/source-templates-after-evidence.json`.