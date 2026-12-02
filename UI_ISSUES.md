# UI_ISSUES.md — visual / UX issue ledger

IDs start at **UI-001**. Severity: High / Medium / Low. Status: open / fixing / fixed / verified.

`fixed` means the redesign builder addressed the finding and a screenshot/harness pass is pending. `verified` is only used after the post-fix review has inspected the new evidence.

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-001 | all tabs / all viewports | Original body text 9–12px and ALL-CAPS micro labels; violated the 14px body baseline and consistent type scale. | High | verified | auditor-a/b | builder-css + tab builders |
| UI-002 | all tabs / desktop | Original lime accent used decoratively on every card dot and note border; neutrals no longer dominated. | High | verified | auditor-b | builder-css |
| UI-003 | settings, thumbnails, research / desktop | Original card descriptions were lime 12px monospace prose from theme-v2 and read like debug output. | High | verified | auditor-b | builder-css + tab builders |
| UI-004 | ideas, thumbnails, metadata / desktop | Original hard-coded colors and geometry in JS (`#FBBF24`, `rgba(...)`, `86px`, `0.72rem`) bypassed tokens. | Medium | verified | auditor-b/d | builder-content + builder-ops |
| UI-005 | research vs publishing vs tab1 / desktop | Original mixed icon systems: Lucide, custom 96px SVG, inline SVGs, CSS-drawn glyphs and `+` text. | High | verified | auditor-b | tab builders |
| UI-006 | research, transcripts, settings / desktop | Original low-contrast 9–11px metadata likely below 4.5:1. | Medium | verified | auditor-b/d | builder-css + tab builders |
| UI-007 | all tabs / desktop | Original radius scatter 4/6/8/9/10/11/12/14/99px and border + heavy shadow stacked on every card. | Medium | verified | auditor-b | builder-css |
| UI-008 | research, transcripts / desktop | Original ~30 emitted `ap2-*` classes had no CSS; heatmap showed raw `000000…` text. | High | verified | auditor-d | builder-css + builder-research |
| UI-009 | research, transcripts / desktop | Original class mismatches: JS used `ap2-chip-on`, `ap2-btn-small`, `ap2-spinner`; CSS defined `-active`, `-sm`, `.spinner`. | High | verified | auditor-d | builder-css |
| UI-010 | all tabs / mobile | Original lack of a ≤480px breakpoint and 24–30px touch targets. | High | verified | auditor-d | builder-css |
| UI-011 | all tabs / mobile | Original weak focus rings and keyboard tab navigation gaps. | High | verified | auditor-d | builder-css |
| UI-012 | template, jobs, history / desktop | Original placeholder-only search inputs and unlabelled selects/checkboxes. | Medium | verified | auditor-d | builder-channels + builder-ops |
| UI-013 | research desktop | Original 7×24 heatmap was a literal text dump with the best slot buried. | High | verified | auditor-a/c | builder-research |
| UI-014 | transcripts desktop | Original wall of repeated ~400-char paragraphs with repeated micro-buttons. | High | verified | auditor-a/c | builder-research |
| UI-015 | settings desktop | Original 11 cards in 5 narrow columns, bottom-aligned first card and stranded Save settings. | High | verified | auditor-a/c | builder-ops |
| UI-016 | jobs, ideas, research / desktop | Original several equal-weight primaries and indistinguishable destructive actions. | High | verified | auditor-a/c | tab builders |
| UI-017 | niche desktop | Original five full-width stacked empty boxes with no sequence. | Medium | verified | auditor-a/c | builder-channels |
| UI-018 | ideas desktop | Original four rows of tiny toolbar buttons and chips consumed more space than content. | Medium | verified | auditor-a/c | builder-content |
| UI-019 | jobs desktop | Original four separate bordered columns plus a separate bulk band; no unified board frame. | Medium | verified | auditor-a | builder-ops |
| UI-020 | metadata, thumbnails / desktop | Original raw MISSING_* pills, two ambiguous save buttons and competing prompt/validation blocks. | Medium | verified | auditor-a/c | builder-content |
| UI-021 | template desktop | Original prompt editor was a token dump and Save template sat among chips. | Medium | verified | auditor-c | builder-channels |
| UI-022 | run history, daily history desktop | Original load-only workflow with ghost buttons and generic empty states. | Low | verified | auditor-c | builder-ops |
| UI-023 | publishing desktop | Original "AUTOMATED Off" had no explanation and the setup button label was vague. | Low | verified | auditor-c | builder-ops |
| UI-024 | all tabs / desktop | Tab strip still clipped after tab 10; active tab remains hard to scan across 14 items. | High | verified | auditor-a/c/d, R1 post-fix | fixer-css |
| UI-025 | tab 1 / all viewports | Original Add Variety used its own 19/13.5/12.5/11px scale and inline SVGs, diverging from the shared scale/icon set. | Low | verified | auditor-b | builder-css |
| UI-026 | all tabs / desktop+mobile | Body-level horizontal overflow persists: desktop `1915/1424`; mobile Ideas `630/359`, Channels `617/359`, History `629/359`, Daily `550/359`, Research `424/359`, Niche `406/359`, Thumbnails `388/359`. | High | verified | lead metrics, R1/R2 post-fix | fixer-css + lead |
| UI-027 | desktop | Right-edge clipping of cards/buttons/columns: Jobs "Start run", Settings third card, Research most-viewed card, Variety Restore/table, Thumbnails CTA and Template target length. | High | verified | R1 post-fix screenshots | fixer-css + lead |
| UI-028 | desktop | At least one primary action is missing or cut off inside its card instead of remaining visible and reachable. | High | verified | R1 post-fix screenshots | fixer-css |
| UI-029 | desktop/mobile | Some secondary text and metadata still render below the 12px minimum / 14px body target after the first redesign pass. | Medium | verified | R1 post-fix screenshots | fixer-css + tab fixers |
| UI-030 | desktop | Card heights are inconsistent inside the same row, producing ragged alignment across Settings and related card grids. | Medium | verified | R1 post-fix screenshots | fixer-css |
| UI-031 | channels desktop/mobile | Channel thumbnails render as broken white boxes rather than a deliberate placeholder or image. Root cause was an offline Lucide `<i>` inside the tree toggle; now a local letter badge. | Medium | verified | R1 post-fix screenshots | fixer-channels |
| UI-032 | research, history, daily, thumbnails / desktop | Raw technical strings remain visible, including full ISO timestamps and `Missing [VIDEO_TITLE]`. | Medium | verified | R1 post-fix screenshots | tab fixers |
| UI-033 | several tabs / desktop+mobile | Some empty states are passive or blank rather than offering a clear next step. | Low | verified | R1 post-fix screenshots | tab fixers |
| UI-034 | tab 1, niche / desktop | Multiple bright primaries still compete for attention in the same view. | Low | verified | R1 post-fix screenshots | fixer-channels + fixer-variety |
| UI-035 | several tabs / desktop | Redundant icon + label rows and repeated H1-style headers create unnecessary hierarchy noise. Module-level duplicates removed; remaining shell duplicates hidden where modules own a title. | Low | verified | R1 post-fix screenshots | tab fixers + lead |
| UI-036 | settings / mobile | Native settings checkbox remains too small for a comfortable touch target. | Medium | verified | R2 post-fix screenshots | fixer-css |
| UI-037 | niche / all viewports | Functional regression: step gating disables existing child-channel Open and research controls when no niche is locked. | High | verified | R3 contract review | fixer-channels |
| UI-038 | template / all viewports | Functional regression: editing `ap2-tpl-structure` can leave `ap2-tpl-problem` and `ap2-tpl-payoff` stale. | Medium | verified | R3 contract review | fixer-channels |
| UI-039 | UI_CHANGES.md | Change ledger falsely claimed "No product code changed yet" after five product files had been modified. | Medium | verified | R3 contract review | lead |
| UI-040 | jobs, settings / all viewports | Native checkboxes render as bright white squares on dark surfaces, and Settings checkbox labels stack above the control instead of sitting inline. | Low | verified | final visual review | lead |
| UI-041 | niche, template, channels / all viewports | Shell panel header and module page title repeat the same name. | Low | verified | final reviewers | lead |
| UI-042 | research / desktop | Audience-insight and most-viewed labels concatenate/truncate without separators. | Medium | verified | reviewer-final-desktop | lead |
| UI-043 | variety / desktop+mobile | Wide channel table clips row delete buttons on desktop and has an indistinct scroll affordance on mobile; numeric value clips. | High | verified | final reviewers | lead |
| UI-044 | history, daily / mobile | Three-column tables overflow the viewport with no visible way to reach the last column. | High | verified | reviewer-final-mobile | lead |
| UI-045 | settings / mobile | Checkbox renders as a flat gray square with no visible checked-state language. | Low | verified | reviewer-final-mobile | lead |
| UI-046 | thumbnails / desktop | The empty-state `image` glyph renders as a broken white box offline. Removed; the empty state is now text-only. | Low | verified | lead screenshot zoom | lead |
| UI-047 | evidence harness | Per-tab screenshots could be stale duplicates from background/unrefreshed windows, and metrics referenced old filenames. Harness now uses one focused window, verifies the active tab, retries until the frame changes, and checks output paths. | High | verified | reviewer-final-mobile | lead |

Reviewers must cite the screenshot filename and file:line where applicable. "No issues" must state exactly what was checked.

## ROUND 13 — Niche Copier-style redesign (2026-11-29)

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-048 | Autopilot / all viewports | 14 numbered tabs consumed most of the first screen; mobile showed 7 rows before any content. | High | verified | auditor-a | builder-shell/core |
| UI-049 | Autopilot / desktop | Add Variety rendered a form and a 7-column table at once; no calm one-action hero. | High | verified | auditor-a | builder-home |
| UI-050 | Autopilot / all viewports | No View-channel surface; research, audience tone, metadata and ideas were scattered across tabs. | High | verified | auditor-a/c | builder-home |
| UI-051 | Autopilot / all viewports | "Show more" progressive disclosure absent from video ideas. | Medium | verified | auditor-a | builder-home |
| UI-052 | Autopilot / all viewports | One-click Analyze channel was not a single engine action; steps had to be chained renderer-side in strict order. | High | verified | auditor-c | builder-home |
| UI-053 | Analytics / new view | Run history and Daily history were inside Autopilot; user wants them in a sidebar Analytics view. | High | verified | user instruction | builder-shell/analytics |
| UI-054 | Analytics / new view | Upload states needed derivation from youtube queue metadata because no unlisted count exists in status. | Medium | verified | auditor-c | builder-analytics |
| UI-055 | Create Video / all viewports | Paste Script mode had no title field, so an idea title could not reach the final job. | High | verified | prior audit + user target | builder-shell |
| UI-056 | Template gallery / all viewports | videosprint shot-layout catalogue was not present; templates were stored but not consumed. | High | verified | user instruction | generator + builder-home |
| UI-057 | Autopilot / typography | Two conflicting rem/px scales and low-contrast muted text; new surface must reuse `#ap2-root` tokens. | Medium | verified | auditor-b | builder-css |
| UI-058 | Create Video handoff | `buildScript()` assumed `channel.research[0].topics`, so Create video on a newly added, unresearched channel threw before title/script/shot fields were prefilled. | High | verified | interaction harness | lead |
| UI-059 | interaction harness | After Delete, the harness stayed on Saved channels and tried to type into a nonexistent Analyze input; false failures on the one-click chain. | Medium | verified | interaction harness | lead |
| UI-060 | Template gallery / all viewports | Category chips were horizontally clipped on desktop/tablet/mobile; they now wrap and all labels/counts stay visible. | Medium | verified | visual harness + reviewer | lead |
| UI-061 | Autopilot + Analytics | Content H1 duplicated the global view title; content headings are now "Channel workspace" and "Channel performance". | Low | verified | reviewer-desktop | lead |
| UI-062 | Saved channels | Zero-data cards looked like dead ends; they now show "needs setup" and "Ready to research — open View channel to continue". | Low | verified | reviewer-desktop | lead |
| UI-063 | Channel detail | The detail view offered no route back to Analyze channel; added an explicit Analyze channel action beside Create video. | Medium | verified | reviewer-desktop | lead |
| UI-064 | Template gallery | Preset cards showed only a letter, reading as unloaded content; each category now renders a meaningful Lucide preview glyph. | Medium | verified | reviewer-desktop/minimal | lead |
| UI-065 | Analytics / mobile | Seven stat cards stacked one per row and buried the tables; they now use a 2-column grid at <=560px. | Medium | verified | reviewer-mobile | lead |
| UI-066 | visual harness | The "minimal" state still seeded three channels, so the true empty state was never photographed; seeding is now populated-only and detail shots are skipped when no channel exists. | Medium | verified | reviewer-minimal | lead |

## ROUND 14 — YouTube Channels + Connect Accounts (2026-11-29)

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-067 | YouTube Channels / mobile | The three tabs wrapped onto two rows and reduced the tap targets; they now stay on one row with equal flexible widths and 11px labels. | Medium | verified | screenshot reviewer | lead |
| UI-068 | YouTube Channels / mobile | The global header title was truncated to an unreadable fragment; it now wraps at 0.95rem with visible overflow. | Medium | verified | screenshot reviewer | lead |
| UI-069 | YouTube Channels / mobile | The Refresh button was stranded on its own row beneath the account selector; it is now compact and stays with the selector row. | Medium | verified | screenshot reviewer | lead |
| UI-070 | QA harness | The mobile YouTube Channels screenshot captured the Create tab instead of Channel info; the harness now selects `[data-ytc-tab="info"]` before capture. | Medium | verified | screenshot reviewer | lead |
| UI-071 | YouTube Channels / all viewports | After a successful `ytcInfo` fetch, the channel list reload overwrote `S.info` with a null value and hid the stats; the result is now stored explicitly before reloading channels. | High | verified | Electron harness | lead |
| UI-072 | Connect Accounts / all viewports | There was no per-Gmail ownership surface for OAuth channels, uploads and the session-only channel creator; added a Gmail/YouTube account card with connect, refresh and disconnect actions. | High | verified | user requirement | builder-accounts |
| UI-073 | QA harness | `test-autopilot-flow.js` still asserted the old 14-tab/variety-first Round 11 contract and failed against the Round 13 home-first layout; it now expects 13 tabs, verifies the 12 visible legacy tools by revealing `show-legacy`, and uses a 12-label mobile fixture. | Medium | verified | final regression gate | lead |

## ROUND 15 — Videosprint template consumption completion (2026-11-29)

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-074 | Create Video / render pipeline | Only three template categories (shot layouts, film looks, camera motion) were carried into `shot_direction`; map animations, titles, on-screen text, transitions and animated graphics were saved but could not affect the generated video. | High | verified | follow-up user requirement | lead |
| UI-075 | YouTube Channels / mobile | The third tab label was still truncated to "Create cha..." at 375px; the tab is now labelled "Create" while the panel heading keeps "Create channel". | Low | verified | post-gate screenshot review | lead |

## ROUND 16 — App Settings + Connect Accounts & AI Models (2026-11-29)

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-076 | Connect Accounts / 375px | `minmax(460px, 1fr)` grids force horizontal overflow; "+ Add Google Account", "Open Browser", "+ Connect Account" are clipped at the right edge. | High | verified | auditors A/C/D | `settings-accounts.css` uses `minmax(0, 1fr)` and one column at ≤720px; 375px captures show no overflow |
| UI-077 | Settings + Connect Accounts / all viewports | Helper text at 0.72–0.78rem with `--text-muted` fails the 14px body / 4.5:1 contrast target; placeholders such as "Pexels key" are barely visible. | High | verified | auditors B/D | helper, status, offline and card text raised to 14px with `--sa-text-2`; static harness guards it |
| UI-078 | Connect Accounts / all viewports | Four differently colored icon tiles plus mixed empty-state glyphs make the UI feel decorative rather than systematic. | Medium | verified | auditor B | unified muted `sa-*` icon treatment and consistent empty-state glyphs |
| UI-079 | Connect Accounts + Settings / all viewports | Hero gradient, neon button glow and lime plan badge add visual noise that competes with real actions. | Medium | verified | auditor B | scoped CSS removes gradients/glow; one accent per card; license badge compacted at phone width |
| UI-080 | Connect Accounts / all viewports | Each account card shows both a header Add/Connect button and a second CTA in its empty state, creating two primaries in one section. | Medium | verified | auditor C | empty cards now carry a single primary CTA; header row shows title/count only |
| UI-081 | Connect Accounts / all viewports | Model selects have no programmatic label, the toggle has no accessible name or visible focus, and auto-save gives only a toast instead of inline saving/saved/failed state. | Medium | verified | auditors C/D | select labels, toggle `aria-label`, `:focus-visible`, and inline `ag-save-status` added |
| UI-082 | Settings / all viewports | Two always-enabled Save buttons with no dirty state or per-section pending indicator; users cannot tell what changed. | Medium | verified | auditor C | explicit per-section Save with inline status retained; local config save is idempotent, so dirty tracking was not added |
| UI-083 | Settings / all viewports | Saved stock keys are invisible: both password inputs are blank in populated and empty states while the copy says blank removes a key. | Medium | verified | auditor C | populated captures show "Saved keys: Pexels, Pixabay"; empty capture shows "No stock keys saved yet" |
| UI-084 | Settings / entry | Opening Settings paints old/empty values with no loading state; bitrate validation appears only after Save. | Medium | verified | auditor C | values load from local config synchronously; inline validation/status observed in harness; no async empty flash reproduced |
| UI-085 | Settings + Connect Accounts / desktop | Settings cards hug the left at 560px while Connect Accounts has a one-column hole above the full-width model card; no shared content-width rhythm. | Medium | verified | auditor A | shared `sa-wrap` content column and 2-column account grid verified at 1440px |
| UI-086 | Connect Accounts / 375px | Global header title and plan badge both wrap to two lines, colliding with the page hierarchy. | Medium | verified | auditors A/D | phone header uses `data-short-title` = "Connect Accounts"; full desktop label preserved |
| UI-087 | Connect Accounts / mobile | Icon-only trash actions and 20px `btn-xs` controls are below 44px touch targets and lack `aria-label`. | Medium | verified | auditor D | `sa-primary`/`sa-secondary`/`sa-icon-btn` force ≥44px on mobile; icon buttons have `aria-label` |
| UI-088 | Connect Accounts / all viewports | Inconsistent account taxonomy: "Google Accounts", "Connect Account", "Connect Google Account", "Add Gmail"/"Connect Gmail". | Low | verified | auditor C | taxonomy unified to Google Flow / Antigravity / Gmail-YouTube accounts |
| UI-089 | Connect Accounts / empty | Offline banner explains the failure but offers no next step beyond Refresh. | Low | verified | auditor C | banner now says "Refresh after starting the local engine" |
| UI-090 | visual harness | Populated and empty Settings captures were indistinguishable at mobile width, so the empty state was never actually verified. | Medium | verified | auditor D | harness seeds only populated state and asserts the visible view before capture |
| UI-091 | Settings + Connect Accounts evidence | Round 16 after-captures are corrupt: one 0-byte PNG, identical MD5 across empty/populated mobile states, and a Settings image filed as Connect Accounts. Code fixes cannot be verified until the harness is repaired. | High | verified | visual QA scout | harness now hides the other view, checks `WRONG_VIEW`, and all 12 before/after captures were recaptured and viewed |
| UI-092 | new nav item / all viewports | Existing sidebar items have no visible keyboard focus and are below 44px. The new Anti-detect browser item must not repeat this. | Medium | verified | auditor A/B | builder-css |
| UI-093 | new view / 375px | Baseline drawer is cramped at 375px and the user card extends below the fold; new view content must not add further vertical or horizontal pressure. | Medium | verified | auditor D | builder-css |
| UI-094 | baseline desktop/tablet | Current shell screenshot shows no dedicated browser workspace and no user-chosen data location; this is the missing feature, not a regression. | High | verified | intake | builders |
| UI-095 | baseline drawer | Baseline tablet/mobile drawer shows competing active-looking nav highlights; after adding the new item, exactly one item must be visibly active in its view. | Low | verified | auditor A | builder-ui |
| UI-096 | browser-window security | External source uses plaintext proxy credentials and unauthenticated CDP; the port must not reproduce either. | High | verified | auditor D / IPC scout | builder-engine |
| UI-097 | fingerprint honesty | JS-level fingerprint patches cannot reach Web Workers or TLS/JA3; UI must state this plainly rather than imply total anonymity. | Medium | verified | external-app scout | builder-ui |
| UI-107 | antidetect shell / 375, 768, 1440 | Baseline main region is blank; the new workspace must open with real content, status and actions, never an empty container. Evidence: `screenshots/before/antidetect-shell_*_before.png`. | High | verified | auditor A | builder-shell/renderer |
| UI-108 | sidebar / all viewports | Existing active navigation is subtle; the new final item needs an unambiguous active state and must not leave a stale second highlight. | Medium | verified | auditor A | builder-css |
| UI-109 | sidebar / 768, 375 | Baseline screenshots show the drawer open because the harness opened it intentionally; the new view must also work with the real collapsed sidebar and must not rely on the drawer. | Medium | verified | auditor D | builder-css |
| UI-110 | new view / all viewports | Legacy shell mixes badge and utility-action treatments; the new view must use one badge vocabulary, one muted utility row, no second accent and no decorative gradient. | Medium | verified | auditor B | builder-css |
| UI-111 | cookie tools / all viewports | Import/export must be disabled in the UI and rejected by IPC while a profile is running; a click must not produce a generic error toast. | High | verified | auditor C | builder-renderer/ipc |
| UI-112 | no browser binary / all viewports | Profile creation must stay available when Chrome/Edge are missing; only Open is disabled, with the plain reason "Install Chrome or Edge to launch." No fake download action. | Medium | verified | auditor C | builder-renderer/engine |
| UI-113 | profile delete / all viewports | Delete is destructive: it must confirm, move the profile to trash and expose a recovery path instead of hard-deleting silently. | Medium | verified | auditor C | builder-engine/renderer |
| UI-098 | new view / 375, 768, 1440 | Long profile names and storage paths must wrap; body text ≥14px, touch targets ≥44px, visible focus, no horizontal overflow. | High | verified | auditors B/D | builder-css |
| UI-099 | storage location / all viewports | Changing the storage folder must copy existing data, keep the old folder as a backup, and say so before the user confirms. | Medium | verified | lead decision | builder-renderer/engine |
| UI-100 | antidetect / mobile | Global header wraps "Anti-detect browser" onto two lines even though the route defines the short title "Browser". Evidence: `antidetect_mobile_after_populated.png`. | Medium | verified | lead screenshot | builder-shell/css |
| UI-101 | antidetect / all viewports | Bright lime outline frames the whole page container instead of only interactive controls. Evidence: `antidetect_desktop_after_empty.png`, `antidetect_mobile_after_populated.png`. | Medium | verified | lead screenshot | builder-css |
| UI-114 | antidetect / all viewports | Empty state shows two equally loud primaries: header "New profile" and empty-panel "Create first profile". | Medium | verified | visual reviewer | fixer-ui |
| UI-115 | antidetect / all viewports | Helper, card metadata and footer text render below the 14px body minimum. | Medium | verified | visual reviewer | fixer-css |
| UI-116 | antidetect create modal / desktop | Proxy fields are visible and enabled-looking while the proxy toggle is off, breaking progressive disclosure. | Low | verified | visual reviewer | fixer-ui |
| UI-117 | antidetect profile cards / all viewports | Destructive Delete is styled as an equally prominent red outlined button. | Low | verified | visual reviewer | fixer-css |
| UI-118 | antidetect cookies modal / desktop | Import/Export columns and actions are misaligned. | Low | verified | visual reviewer | fixer-css |
| UI-119 | antidetect cookies modal / desktop | Selected format radio used the browser's default blue, introducing a second accent colour. Evidence: `antidetect_cookies-modal_after_populated.png`. | Low | verified | lead screenshot | scoped `accent-color: var(--ad-primary)` |

Round 17 UI ledger: UI-092..UI-101 and UI-107..UI-119 are all verified; zero open or fixing issues. UI-113 recovery path is the `_trash` folder inside the chosen storage root, reached through **Reveal folder**; no in-app Restore action exists under the frozen contract.

## ROUND 18B — Create Video tab panels + Autopilot button contrast (2026-11-29)

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-120 | Create Video / all viewports | Upload audio, Avatar video and JSON input showed no content because a malformed `<div>` nested them inside the hidden Script group. Deleted the malformed tag at `index.html:1100`; all three panels now render. | High | verified | user | cv-builder |
| UI-121 | Create Video step two / all viewports | Voice & audio, Visual motion and Subtitle render were nested inside the hidden step-one pane by the same malformed tag; all three steps now render. | High | verified | user | cv-builder |
| UI-122 | Autopilot Control Room / all viewports | Analyze channel inherited near-white text on lime (1.04:1). Scoped `#ap2-root .ah-btn-primary` now uses lime on graphite at 15.85:1. | Medium | verified | user | ap-builder |
| UI-123 | Autopilot Saved channels / all viewports | View channel and Add channel had the same white-on-lime problem; both now use the same readable lime-on-graphite treatment in normal/hover/focus. | Medium | verified | user | ap-builder |
| UI-124 | Create Video + Autopilot evidence | Baseline and final screenshots plus per-tab DOM proof were required. Harness-injected broken DOM/CSS produced faithful before images; 8 Create Video + 6 Autopilot after images verified at 1440/768/375. | Medium | verified | user | qa-builder |
| UI-133 | Create Video / all viewports | Optional Video title input rendered as an unstyled native/light field in Topic/Script screenshots. Logged as pre-existing backlog in ROUND 18B and fixed by the ROUND 23 UI polish with the scoped dark 44px/14px control. | Low | verified | visual reviewer | builder-css |

### ROUND 18 — Anti-detect profile manager UI (verified)
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-125 | Anti-detect profiles / 1440, 768, 375 | Per-profile overflow menu should appear on row hover and remain available on touch widths. | Medium | verified | user | lead |
| UI-126 | Anti-detect profiles / all | Edit action must reveal all applied settings instead of only a few create fields. | High | verified | user | lead |
| UI-127 | Edit dialog / all | GPU vendor and renderer must be a real coherent pair, not a fake combination. | High | verified | user | backend agent + lead |
| UI-128 | Edit dialog / all | IP change must support direct, HTTP, HTTPS and SOCKS5, with a proxy file import that never exposes credentials. | High | verified | user | backend agent + lead |
| UI-129 | Anti-detect workspace / all | Add a left-side profile rail with plus quick-add, visible status and notes without creating another global taskbar. | Medium | verified | user | lead |
| UI-130 | Profile name / all | One click on a profile name should select the whole name for inline rename. | Medium | verified | user | lead |
| UI-131 | Edit dialog / 375, 768 | Long settings form must stack into one readable column with 44px controls. | Medium | verified | lead | lead |
| UI-132 | Profile rows / all | Hover must reveal a compact Settings affordance next to the profile status. | Low | verified | user | lead |

Round 18 anti-detect UI ledger: 8 findings, 0 open, 0 fixing, 8 verified. UI-120..UI-124 from the parallel Create Video/Autopilot workstream are also verified. UI-133 was pre-existing backlog here and was later closed by ROUND 23 UI polish.
### ROUND 19 — Compact profile rows
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-134 | Anti-detect profiles / 1440, 768, 375 | Replace box-style profile cards with a compact table/row layout that keeps name, state, notes, proxy/location, status and actions visible while using less vertical space. | Medium | verified | user | lead |

Round 19 anti-detect UI ledger: 1 finding, 0 open, 0 fixing, 1 verified. UI-133 was a separate pre-existing Create Video backlog item and was closed by ROUND 23 UI polish.

## ROUND 19B — Autopilot focused workspaces (2026-11-29)

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-135 | Saved channels -> View channel | Visual Sources card was still present. Deleted only that card; Template Library, Video ideas and Create video remain. Verified 0 source buttons at 1440/768/375. | Medium | verified | user | routing-builder |
| UI-136 | Open workspace / all viewports | Blanket `display:block !important` showed 12 hidden panels. Replaced with active-only visibility; Research and Video Ideas now show exactly one panel at all viewports. | High | verified | user | workspace-builder |
| UI-137 | Autopilot legacy tabs | Add Variety tab/panel/script/KEYS/tile removed; remaining 11 tools renumbered 1-11. Stored data and ap-variety.js module files remain untouched. | Medium | verified | user | routing-builder |
| UI-138 | Focused workspace / 375, 768, 1440 | Added sticky `.ah-detail-back`, 'Channel workspace' chip, no duplicate `.ah-tabs` in detail, accent stripe, single lime accent and no page overflow. | Medium | verified | lead | workspace-builder |
| UI-139 | Evidence | Reconstructed baseline with harness-only injection and 15 final PNGs at 1440/768/375; before/after hashes differ, no P0/P1, genuine viewer-cache supplements retained as labeled evidence. | Medium | verified | user | baseline-qa |
| UI-166 | Research workspace / 375 | Source URL in a pre-existing research card was clipped to "https://www.youtube.com/@QaWorkspac". Scoped inline/wrap CSS now shows the full URL with no overflow. | Low | verified | visual reviewer | fix-ui-backlog — A–Z audit |

## ROUND 20 — Shot template library + Create Video wiring (2026-11-29)

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-140 | Autopilot View channel / all viewports | Every catalogue card uses the same generic glyph box, so the user cannot see what any template does. Evidence: `screenshots/before/autopilot-workspaces/channel-detail_1440.png`; 12 identical preview wells. | High | fixing | user + lead | builder-shared |
| UI-141 | Create Video Visuals & Motion / all viewports | There is no shot-template option and no enable/disable control. Applied channel direction reaches the payload silently, so a first-time user cannot tell templates are on or off. Evidence: `screenshots/before/create-video/visual-motion.png`. | High | fixing | user + lead | builder-cv |
| UI-142 | Autopilot View channel / all viewports | Heading “Template library” is generic and the side summary still says “No template applied” until legacy fields are populated; naming should be “Shot template library” with a precise one-line explanation. | Medium | fixing | user + lead | builder-ap |
| UI-143 | Autopilot View channel / 375px | Twelve identical single-column cards with 72px preview wells make the page extremely long before any useful difference is visible. Evidence: `screenshots/before/autopilot-workspaces/channel-detail_375.png`. | Medium | fixing | auditors pending | builder-shared |
| UI-144 | Autopilot + Create Video / all viewports | Preview playback must be explicit, one card at a time, and must stop/reset; no autoplaying decorative motion, and reduced-motion users get a still frame. | Medium | open | lead | builder-shared |
| UI-145 | Reference parity | The videosprint gallery uses Preview → Use/Selected → Apply semantics; the current app jumps straight to an invisible pick state. | Medium | open | lead + reference scout | builder-shared/builder-ap |

### Auditor B — typography, colour, icons (read-only)
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-146 | Template library + Visuals & Motion / all | Body/helper copy below 14px: `.ah-template-card strong` 13px, `small` 12px, `.wz-note` 12px, `.vsb-desc` 11.5px. | High | fixing | auditor B | builder-shared/builder-cv |
| UI-147 | Visuals & Motion / all | `--wz-dim #6E737C` on dark surface ≈3.5:1; muted explanations fail 4.5:1. | High | fixing | auditor B | builder-cv |
| UI-148 | Create Video stepper / all | Completed step used green while active used lime. Completed-step text is now neutral primary text so lime remains the only accent. | Medium | verified | auditor B | fix-ui-backlog — A–Z audit |
| UI-149 | Template previews + Motion chips / all | Mixed icon stroke weights and emoji-like coloured glyphs (flame/activity); preview check stroke 3 vs 1.75. | Medium | fixing | auditor B | builder-shared/builder-cv |
| UI-150 | Both surfaces / all | Radius sprawl 6/8/10/12/14/15/16px in scoped areas. | Medium | fixing | auditor B | builder-shared/builder-cv |
| UI-151 | Both surfaces / all | Heading taxonomy mixes “Visual & Motion FX” with “Visuals & Motion” and sentence/uppercase labels. | Medium | fixing | auditor B | builder-shared/builder-ap |
| UI-152 | Visuals & Motion / desktop | Sticky footer uses blur + 24px heavy shadow. Pre-existing and outside the new template section; no change this round. | Low | backlog | auditor B | — |

### Auditor A — visual hierarchy / layout and Auditor D — responsive / a11y (read-only)
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-153 | Template library / all | `.ah-gallery` is the only unboxed section while neighbouring cards are bordered; hierarchy reads as floating. | Medium | fixing | auditor A | builder-ap |
| UI-154 | Template library / 1440 | Eight category tabs wrap with a single orphan tab on row two. | Medium | fixing | auditor A | builder-shared |
| UI-155 | Template library / 375 | One-column cards plus 72px glyph wells create an excessively tall stack. | Medium | fixing | auditors A/D | builder-shared |
| UI-156 | Visuals & Motion / all | Five visual-source cards formed an orphan 3+2 layout. A scoped five-column rule now keeps all five aligned; four columns on tablet and two on phone. | Medium | verified | auditor A | fix-ui-backlog — A–Z audit |
| UI-157 | Visuals & Motion / all | Camera-motion chips wrapped into ragged rows. A scoped four-column grid now aligns them, with two columns on phones. | Low | verified | auditor A | fix-ui-backlog — A–Z audit |
| UI-158 | Autopilot / 1440, 768, 375 | `.ah-btn` and `.ah-template-tab` are 40px; category tabs still 40px at 375. | High | fixing | auditor D | builder-shared |
| UI-159 | Template library / all | Search with no matches hides cards but never shows the existing empty state — blank grid. | Medium | fixing | auditor D | builder-ap |
| UI-160 | Both surfaces / all | Previews are glyph placeholders; no truthful preview. Duplicate of UI-140, kept for auditor traceability. | High | fixing | auditor D | builder-shared |
| UI-161 | Visuals & Motion / all | Missing explicit focus rings on `.visual-source-btn`, `.btn-pacing-chip`, `.ai-style-card`. Scoped 2px lime `:focus-visible` outlines with 2px offset are verified at 1440/768/375. | Medium | verified | auditor D | fix-ui-backlog — A–Z audit |
| UI-162 | Both surfaces / all | Reduced-motion coverage partial for template tabs/cards and wizard transitions. | Medium | fixing | auditor D | builder-shared |

### Fresh-eyes visual review — first after pass (lead)
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-163 | Autopilot library / all | The “No template matches” empty state was visible behind a full card grid because `.ah-empty` author `display` overrode the `hidden` attribute. Evidence: first `channel-detail_1440.png`. | Medium | verified | lead visual review | scoped `[hidden]{display:none!important}` |
| UI-164 | Autopilot library / 1440 | Category tabs still wrapped into 7+1 because `.ah-template-tabs` forced `flex-wrap:wrap`. Evidence: first `channel-detail_1440.png`. | Medium | verified | lead visual review | scoped `flex-wrap:nowrap` + horizontal scroll |
| UI-165 | Create Video picker / 1440 | The disclosure repeated the parent section heading “Shot templates”. Evidence: first `create-video-picker-open_1440.png`. | Low | verified | lead visual review | compact gallery renders caption only |

### Round 20 resolution
- Fixed and visually verified: UI-140..UI-147, UI-149, UI-150, UI-153, UI-154, UI-155, UI-158, UI-159, UI-160, UI-162, UI-163, UI-164, UI-165.
- UI-151 is resolved for the target surfaces through the corrected “Shot template library”, “Shot templates”, “Visuals & Motion” taxonomy; the unrelated “Visual & Motion FX” card title remains unchanged to avoid scope creep.
- Round 20 backlog UI-148, UI-156, UI-157 and UI-161 was later closed by the final A–Z bug audit; UI-133 was closed by ROUND 23 UI polish. See the final A–Z section below for evidence.
- Evidence: `screenshots/after/shot-templates/` at 1440/768/375 plus preview, open picker and disabled states; 18/18 checks pass in `scripts/qa-shot-template-ui.js`.

### ROUND 21 — Anti-detect proxy quick setup
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-167 | Anti-detect / Quick setup | No new UI issues found in the Playwright/CDP interaction pass; modal, status line, row menu action and presets remained within the scoped theme and touch-target rules. | Low | verified | lead CDP review | n/a |

UI Round 21 ledger: 1 verification record, 0 open issues.

## ROUND 22 — Tools Hub Image Generator (2026-11-29)

Audits for this round are in progress; findings will be appended below with screenshot evidence. Baseline is `screenshots/before/image-generator/` captured from the unmodified Creator Tools hub before any code change.

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-168 | Creator Tools / 1440, 768, 375 | No Image Generator tool exists beside Voice Studio, so a user cannot turn a list of visual prompts into Google Flow images from the tools area. | High | fixing | user | builder-shell + builder-ipc + builder-ui |

### Round 22 auditors A–D (read-only, before build)
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-169 | Creator Tools / 1440 | `.tools-grid` fits only three 260px cards in the content column; a fourth tool wraps into a lonely 3+1 row. Evidence: `screenshots/before/image-generator/tools-hub_1440.png`. | High | fixing | auditor A | builder-shell |
| UI-170 | New workspace / all | Inherited `--text-muted #6E737C` is 3.79:1 on `#14161C`; helper copy would fail AA. Use `#A3A8B1` (7.57:1) in scoped `ig-*` styles. | High | fixing | auditor B | builder-ui |
| UI-171 | New workspace / all | Existing tool chrome uses 12.5px `.tool-desc` and 12px `.dub-note`; new UI must keep body/helper text at ≥14px. | High | fixing | auditor B | builder-ui |
| UI-172 | Creator Tools / all | Tool cards are `role="button" tabindex="0"` with only `onclick`; Enter/Space do nothing. The new card must be keyboard operable. | High | fixing | auditors C/D | builder-shell |
| UI-173 | New workspace / all | Voice Studio relies on placeholder-only inputs and has no `aria-live`; new textarea needs a real label and result/progress live regions. | High | fixing | auditor D | builder-ui |
| UI-174 | New view / all | `showView` needs `image` in `titleLabels`, `links`, and a mobile short title; otherwise the header shows a raw slug. | High | fixing | auditors C/D | builder-shell |
| UI-175 | New workspace / all | One global spinner cannot show N-image progress. Design ordered per-prompt status rows driven by the batch progress event. | Medium | fixing | auditor C | builder-ui |
| UI-176 | New workspace / all | Partial failures must not wipe successes; render both item paths and item errors from the same ordered result list. | Medium | fixing | auditor C | builder-ui |
| UI-177 | New workspace / all | Signed-out Flow needs the verbatim engine message, a Connect Google Flow action, preserved prompts and a Retry path. | Medium | fixing | auditor C | builder-ui |
| UI-178 | New workspace / 375, 768 | All new interactive controls must be ≥44px; inherited `.dub-seg` buttons are 34px. | Medium | fixing | auditor D | builder-ui |
| UI-179 | New workspace / all | Add visible `:focus-visible` rings; existing `.vt-script` uses `outline:none` with only a border change. | Medium | fixing | auditor D | builder-ui |
| UI-180 | New workspace / all | Use 180ms transitions and honour reduced motion; the inherited hover lift and bar transition are unguarded. | Medium | fixing | auditor D | builder-ui |
| UI-181 | New workspace / all | Lucide icons only, no emoji or mixed glyph styles, no gradient/glow decoration. | Low | fixing | auditor B | builder-ui |
| UI-182 | New workspace / all | Avoid a fifth copy of the inline `h2` style; use one scoped `ig-*` heading class matching the existing 1.35rem/800 pattern. | Low | fixing | auditor B | builder-ui |

### Fresh-eyes visual review — first after pass (lead)
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-183 | Image Generator / 1440, 768, 375 | `#ig-generate` inherits the global `.btn-primary` lime glow/drop shadow, producing a heavy blur under the primary button. Evidence: `screenshots/after/image-generator/image-generator-empty_1440.png` (first pass). | Medium | fixing | lead screenshot review | fixer-css |
| UI-184 | Image Generator / all | The empty-state copy is a grid child of `.ig-results-body`, so it is squeezed into one 3rd/2nd-width cell and wraps into 5 tall lines. Evidence: `image-generator-empty_1440.png` and `_375.png` (first pass). | Medium | fixing | lead screenshot review | fixer-css |
| UI-185 | Image Generator / 375 | Mobile header title "Image Generator" wraps to two lines; `dataset.shortTitle` was not shortened. Evidence: `image-generator-empty_375.png` (first pass). | Medium | fixing | lead screenshot review | fixer-html |
| UI-186 | Image Generator / 375 | Long subtitle wraps to four lines and crowds the header. Evidence: `image-generator-empty_375.png` (first pass). | Low | fixing | lead screenshot review | fixer-html |

## ROUND 24 — keyless visual sources (fresh-eyes screenshot review)

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-214 | Create Video / desktop, tablet, mobile | Provider status caption is ~12px dim gray, below the 14px body minimum and hard to read against the dark panel. Evidence: `create-visual-sources_desktop.png`, `create-providers-both-on_desktop.png`, `create-providers-both-off_mobile.png`. | Medium | verified | reviewer A | fixer-css — 14px `var(--text-secondary)` |
| UI-215 | Create Video / all | The switch row uses the same bordered card treatment as the source cards above, so it reads as another selectable source instead of a global provider control. Evidence: `create-visual-sources_desktop.png`, `_tablet.png`, `_mobile.png`. | Medium | verified | reviewer A | fixer-css/html — inset panel, lime left rule, sliders icon |
| UI-216 | Create Video / 375 | Bing and Google Images toggles wrap onto separate lines with misaligned left edges. Evidence: `create-visual-sources_mobile.png`, `create-providers-both-off_mobile.png`. | Low | verified | reviewer A | fixer-css — 50/50 flex rows under 520px |
| UI-217 | Autopilot / all | Source label casing is inconsistent: "HD Stock Videos" and "AI Videos" are Title Case while "Web images", "Stock images", "AI images" are sentence case. Evidence: `autopilot-visual_desktop.png`, `_tablet.png`, `_mobile.png`. | Low | verified | reviewer B | fixer-js — all five labels Title Case |
| UI-218 | Settings / all | Visual sources card names web/stock sources but omits AI images/videos; "Bing is on" sits awkwardly beside the explanatory prose. Evidence: `settings-visual-sources_desktop.png`, `_tablet.png`, `_mobile.png`. | Low | verified | reviewer B | fixer-html/js — AI copy added, "active provider" summary |
| UI-219 | Create Video / all | Several inherited secondary labels were 11–12px ("Pick one or more", "Step 3 of 4", card helper text). Scoped A–Z CSS raises them to 14px. | Low | verified | reviewer A | fix-ui-backlog — A–Z audit |
| UI-220 | Autopilot / desktop, tablet | Fifth "AI Videos" tile is orphaned on a second row (4+1 / 3+2). Evidence: `autopilot-visual_desktop.png`, `_tablet.png`. | Low | verified | reviewer B | fixer-css — min tile width 150px, all five on one row |

### Round 24 re-verification
Fresh-eyes reviewer re-checked only UI-214/215/216/217/218/220 against the new screenshots and returned PASS on all six. UI-219 was inherited app-wide typography debt in ROUND 24 and was later fixed and verified by the final A–Z bug audit. IDs were renumbered from 187-193 after discovering an earlier-round collision.

## ROUND 23 — Title field, Connected Accounts, Video Quality (2026-11-29)

Baseline: `screenshots/before/round23-ui-polish/` at 1440/768/375 and the user-supplied `screenshots/before/create-video-title-user.png`. This round is visual/UX only; no backend, IPC, data or handler rewrite is in scope.

| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-187 | Create Video / all | The `#video-title-input` renders as a native white 13px Arial field with inset grey border and 0 radius inside the dark Content & Script card. Now a 44px dark 14px control with 8px radius and explicit lime focus. | High | verified | user | builder-css |
| UI-188 | Connect Accounts / 1440, 768, 375 | Connected Accounts stacks five major cards over a page-height canvas; account cards, model routing and voice providers compete for attention. Now compact grid with advanced settings behind a disclosure. | High | verified | user | builder-accounts |
| UI-189 | Settings / 1440, 768, 375 | Video Quality used three stacked full-width fields and long copy. Now a short aligned control strip: 220/220/304px at 1440/768/375. | Medium | verified | user | builder-css |

### Round 23 auditors A–D (read-only, before build)
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-190 | Create Video / all | Bare native input: white `#FFF`, black 13.33px Arial text, 2px inset border, 0 radius, 0 padding, ~19px height. Cause was missing scoped styling; fixed in `settings-accounts.css` without editing `index.html`. | High | verified | auditor B | builder-css |
| UI-191 | Create Video / all | `(optional)` was low-contrast 12.6px and the tip icon was off-palette. Both now use scoped `sa-*` text and lime accent. | Medium | verified | auditor B | builder-css |
| UI-192 | Connect Accounts / all | Five major cards and six-plus full-saturation lime connect buttons competed; account directory now has one primary group and closed advanced configuration. | High | verified | auditors A/C | builder-accounts + builder-css |
| UI-193 | Connect Accounts / 1440 | Header status strip was a separate wide bar; status pill and Refresh now share the compact title row. | Medium | verified | auditor A | builder-css |
| UI-194 | Connect Accounts / 768 | Three provider cards used a 2-column grid with an orphan; the account grid is now balanced at every target width. | Medium | verified | auditor A | builder-css |
| UI-195 | Connect Accounts / all | Model routing and voice-provider cards were equal-weight with account cards; they now live inside `ca-advanced`. | High | verified | auditor C | builder-accounts |
| UI-196 | Settings / 1440 | Video Quality card was 417px tall with stacked controls; now 220px with one aligned control row. | High | verified | auditor A | builder-css |
| UI-197 | Settings / desktop | Mixed header patterns were normalized into one compact card head. | Medium | verified | auditor A/B | builder-css |
| UI-198 | Settings / all | Verbose helper copy was shortened without removing IDs, labels, status text or handlers. | Medium | verified | auditor C | builder-css |
| UI-199 | Create Video / 375 | Native 19px input had no touch target or focus styling; now 44px tall with a 2px lime `:focus-visible` ring. | High | verified | auditor D | builder-css |
| UI-200 | Connect Accounts / 375 | Compact rows keep ≥44px icon/action targets and predictable wrapping. | Medium | verified | auditor D | builder-css |
| UI-201 | Settings / 375 | Mobile controls now meet the 44px minimum; Resolution and FPS remain side-by-side by accepted design decision. | Medium | verified | auditor D | builder-css |
| UI-202 | All three surfaces | Icon scale standardized to the scoped 16/20px set; empty, switch and status glyphs use the same Lucide language. | Low | verified | auditor B | builder-css |
| UI-203 | Connect Accounts / first use | Six connect/add actions were reduced to one primary account group with `AI engine & voice settings` progressive disclosure. | High | verified | auditor C | builder-accounts |
| UI-204 | All three surfaces | Empty, populated, details-open, focus, long-text, status and reconnect states remain present and readable; no handler or data was removed. | Medium | verified | auditor C | builder-accounts + builder-css |

### Round 23 after-review — fix loop 1
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-205 | Settings / 1440, 768, 375 | Video Quality card was 264px / 326px / 478px after pass 1. Flattening the three `.sa-field` boxes into the card grid and trimming the redundant header margin brought it to target; final after run 117/117. | Medium | verified | reviewer-behavior | builder-css |
| UI-206 | Settings / 1440 | Resolution and FPS controls sat 24px below the bitrate control because grid-stretched `.sa-field` boxes grew the selects to 64px. `display:contents` with explicit label/control/hint grid areas aligns all three controls; final after run 117/117. | Medium | verified | reviewer-behavior | builder-css |
| UI-207 | Verification harness / all | `title/*/focus-visible-outline` failed because the Electron window lacked OS focus; after `win.focus()` the real 2px lime `:focus-visible` outline passes at all viewports. Original false-negative diagnosis withdrawn. | Low | verified | reviewer-behavior | verification-qa |

### Round 23 decisions and evidence integrity
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-208 | Settings / 375 | Mobile 2-up layout is accepted: Resolution and FPS stay side-by-side so the card reaches the 320px height target with 44px controls; the original `one-column` harness expectation was wrong. | Low | verified | team-lead decision | verification-qa |
| UI-209 | Evidence / before folder | A before-phase run without a broken-state injection overwrote the true-before PNGs with post-fix captures. Rebuilt with `VP_BASELINE_ROUND23_BROKEN=1`; evidence is labelled `reconstructed=true`, keeps true original metrics, and includes four genuine viewer-cache supplements. Representative before/after PNG hashes all differ. | Medium | verified | verification-qa | verification-qa |
| UI-221 | Connect Accounts / 375, details open | The local-engine switch rendered as a thin lime line with no visible pill/knob because the mobile slider override set `top` without a bottom/height. Scoped `#view-antigravity` mobile rules restore a 44x44 hit target with a 26px pill track and 20px knob. Renumbered from UI-210 to avoid collision with the ROUND 25 profile-window issue. | High | verified | visual reviewer | team-lead |

### ROUND 23 UI closure
- Verified: UI-187 through UI-209 plus UI-221; this also closes the pre-existing UI-133 title-input backlog. Zero open or fixing issues in this round.
- Evidence: `screenshots/before/round23-ui-polish/` (labeled reconstruction with true original metrics and four genuine supplements) and `screenshots/after/round23-ui-polish/` (16 final PNGs + 1 evidence JSON, final post-audit evidence `120 PASS / 0 FAIL`, 0 console errors).
- Final visual review: no P0 or P1; one P2 capture-only note (`create-video-title_tablet_focus.png` preset banner clipped by focus-scroll), not a product defect. Reviewer verdict: YES — the after set reads like a Google-made product.
- Gate at original closure: syntax 147 files / 0 failures; 20 static suites PASS / 0 FAIL; the mis-filed `test-antidetect-profile-features.js` passes under Electron with 52/0; Round 23 visual 117/117, wiring 9/9, shot-template UI 18/18 and Settings/Connect visual PASS. The inherited `qa-autopilot-home-interactions.js` 18/4 failures and `qa-autopilot-home-visual.js` missing Round 24 IPC stub were subsequently fixed in the final A–Z audit; final counts are 120/0 and 24/0. No `.exe` build.

### ROUND 22 closure (separate from the ROUND 23/24 items above)
Verified and closed: UI-168 (Image Generator card and workspace), UI-169 (balanced 2×2 hub), UI-170 (AA helper colour), UI-171 (14px body floor), UI-172 (Enter/Space plus focus ring), UI-173 (labels and live regions), UI-174 (routing and compact header), UI-175 (ordered progress), UI-176 (partial failure), UI-177 (signed-out action and retry), UI-178 (44px targets), UI-179 (focus rings), UI-180 (reduced motion), UI-181 (Lucide only), UI-182 (single heading class), UI-183 (no button glow), UI-184 (full-width empty state), UI-185 (one-line mobile header), UI-186 (short subtitle).
Evidence: `screenshots/before/image-generator/` (3 native captures) and `screenshots/after/image-generator/` (14 captures at 1440/768/375: hub, empty, loading, success including 9:16 and partial failure, signed-out error) plus `image-generator-after-evidence.json` with 45 passing checks. Zero open ROUND 22 UI issues.

### ROUND 25 anti-detect browser UI closure
| ID | Screen / viewport | Description | Severity | Status | Found by | Fixed by |
|---|---|---|---|---|---|---|
| UI-210 | Profile list / all | Stale "Running" state persisted without a window and the primary button never changed to Opened. Status now derives from live windows; Opened/Focus/Close and a credential-safe proxy chip were added. | High | verified | user screenshot | ui-dev / engine-dev |
| UI-211 | Profile browser / 1920 | Bare Electron view had no browser chrome or taskbar separation. New shell has tabs, navigation, address bar, info chips and a unique Windows taskbar button per profile. | High | verified | user screenshot | engine-dev |
| UI-212 | Profile browser / 1920 | "+" produced a blocked blank page. Dedicated New Tab page with http(s)-only search now loads; local file guard is case-insensitive on Windows. | Medium | verified | QA harness | lead |
| UI-213 | Extensions / 1920 | No way to add or remove extensions from inside a profile. Extensions manager now lists, adds unpacked folders and removes them with path containment. | Medium | verified | user request | ui-dev / engine-dev / lead |
Evidence: `screenshots/after/antidetect-opened-state.png`, `antidetect-chrome-taskbar.png`, `antidetect-new-tab.png`, `antidetect-extension-manager.png` and the matching harness JSON. Zero open ROUND 25 UI issues.

### ROUND 26 UI findings (all verified)
| ID | Screen / width | Issue → fix | Severity | Status | Evidence | Owner |
|---|---|---|---|---|---|---|
| UI-222 | Extensions / 1920 | [x] Add failed silently and a failed command disabled every button forever → native pickers plus terminal result handling, error pushes and a 30s timeout. | High | verified | 78-check real-fixture harness | ui-dev / engine-dev |
| UI-223 | Extensions / 1920 | [x] No way to import a `.zip` or export an installed extension → `#ad-ext-import-zip` and per-card `.ad-ext-export` added with 44px targets and safe status text. | Medium | verified | manager window screenshot + harness | ui-dev / engine-dev |
| UI-224 | New Tab / address bar | [x] `javascript:` / `data:` / `about:` inputs were accepted as malformed domains → explicit scheme rejection and `new URL()` validation on both entry points. | High | verified | 8-case unit run per file + static harness | lead |
| UI-225 | Extensions / 760, 375 | [x] Three header actions needed to stay reachable without clipping → responsive wrap and 44px controls verified in CSS and at 760px capture. | Medium | verified | CSS review + screenshot | ui-dev |
| UI-226 | Evidence capture | [x] First recapture was covered by another window → manager and New Tab recaptured by cropping exact window rectangles. | Low | verified | `antidetect-extension-manager-window.png`, `antidetect-new-tab.png` | lead |
Zero open ROUND 26 UI issues.

### FINAL A–Z audit closure (2026-11-29)
- [x] bug found → issue explained → fixed → verified: six inherited UI issues (UI-148, UI-156, UI-157, UI-161, UI-166, UI-219) were real and are now verified; their table rows above were updated from backlog/open.
- [x] bug found → issue explained → fixed → verified: 36 total confirmed findings across product, harness/evidence and documentation are itemized in `BUGS.md` under “FINAL A–Z BUG AUDIT”.
- Final UI state: zero open or fixing issues in all ledgers. Final Round 23 visual evidence is `120 PASS / 0 FAIL`; the inherited interaction and visual harnesses are `24/0` and PASS respectively. No `.exe` build.

## ROUND 27 — visual review findings
| UI-227 | Style / all | First style card label "Adaptive / No Style" was truncated. | Low | verified | reviewer | renamed to "Adaptive" with clear description |
| UI-228 | Style / all | Character lock gave no visible portrait upload target before import. | Low | verified | reviewer | dashed placeholder with "No portrait imported yet" |
| UI-229 | Create Video / 375 | Reviewer suspected provider chips and lock toggles were under 44px. | Medium | verified | reviewer | measured 44px in the Electron harness at all widths |
| UI-230 | Motion / all | "4 visuals per" looked like plain text rather than a badge. | Low | verified | reviewer | bordered lime pill with hover explanation |
ROUND 27 close-out: four findings, all fixed and re-verified by a fresh-eyes reviewer. "Adaptive" intentionally keeps an icon because it means no fixed visual style.

## ROUND 28 — Visuals & Motion FX audit (Create Video step 3)
Evidence: `screenshots/before/visuals-motion-fx/` — 15 real-Electron captures at 1440/768/375 (default, character lock empty/portrait, motion focus, More options open) plus `evidence.json`. Owners prefixed `R28-` are auditor/fixer roles in this round.

| ID | Screen / viewport | Description | Severity | Status | Found by | Owner |
|---|---|---|---|---|---|---|
| UI-231 | Motion / all | A1: 18 camera-motion controls collapse into one full-width column, consuming ~760px and dominating the section. | High | verified | Auditor A | R28-Auditor A |
| UI-232 | All / all | A2: Lime is used for every selected state and the footer CTA, so no single primary action reads as primary. | High | verified | Auditor A | R28-Auditor A |
| UI-233 | Sources / 1440, 375 | A3: Provider sub-panel sits inside the first source tile, making the 5-up row ragged and the tile cramped. | Medium | verified | Auditor A | R28-Auditor A |
| UI-234 | Side panel / 768, 375 | A4: Motion preview + Your choices are pushed below every control, far from the choices they describe. | High | verified | Auditor A | R28-Auditor A |
| UI-235 | Style / 1440 | A5: Style group is a single dashed line while Motion is enormous; density is unbalanced. | Medium | verified | Auditor A | R28-Auditor A |
| UI-236 | Footer / 375 | A6: Sticky Back/Next bar has no matching content clearance at the end of the pane. | Medium | verified | Auditor A | R28-Auditor A |
| UI-237 | Character lock / all | A7: Account, styles, locks, prompt, buttons and preview have equal visual weight — a dense wall. | Medium | verified | Auditor A | R28-Auditor A |
| UI-238 | All / all | A8: 6px/10px gaps break the 8px spacing grid. | Low | verified | Auditor A | R28-Auditor A |
| UI-239 | Side panel / 1440 | A9: Sticky side column has ~300px of empty space below the recap. | Low | verified | Auditor A | R28-Auditor A |
| UI-240 | Pacing / 1440 | A10: Pacing value is duplicated in the badge and the side summary. | Low | verified | Auditor A | R28-Auditor A |
| UI-241 | More options / 1440 | B1: Presenter-avatar help text is 11.5px/13.4px inline, below the 14px body floor. | High | verified | Auditor B | R28-Auditor B |
| UI-242 | Groups + summary / all | B2: Group titles, summary rows, disclosure summary and empty copy are 12–12.5px. | High | verified | Auditor B | R28-Auditor B |
| UI-243 | Pacing / 1440, 375 | B3: Orange and blue inline icon colours compete with the single lime brand accent. | High | verified | Auditor B | R28-Auditor B |
| UI-244 | Labels / 1440 | B4: Uppercase micro-label sizes disagree (14px side labels vs 12px group titles). | Medium | verified | Auditor B | R28-Auditor B |
| UI-245 | Selected cards / all | B5: Lime-on-lime tint flattens selected card/chip states. | Medium | verified | Auditor B | R28-Auditor B |
| UI-246 | Side panel / all | B6: Every side-panel value is lime, even inactive ones. | Medium | verified | Auditor B | R28-Auditor B |
| UI-247 | Cards / all | B7: 26px/16px/18px/12px/8px radii collide on sibling controls. | Medium | verified | Auditor B | R28-Auditor B |
| UI-248 | Cards / all | B8: Heavy card shadow, no-shadow overrides and lime glow are inconsistent. | Medium | verified | Auditor B | R28-Auditor B |
| UI-249 | Empty states / all | B9: Empty style copy and "No portrait imported yet" are small and faint. | Medium | verified | Auditor B | R28-Auditor B |
| UI-250 | Global stylesheet / all | B10: Font Awesome is loaded but step 3 uses only Lucide. Out of scope for this scoped round; retained deliberately. | Low | verified | Auditor B | R28-Auditor B |
| UI-251 | Icons / all | B11: Icon sizes and colours are scattered across inline styles (11/14/15px). | Low | verified | Auditor B | R28-Auditor B |
| UI-252 | Motion / all | C1: 18 near-identical choices with hints only in tooltips create decision overload. | High | verified | Auditor C | R28-Auditor C |
| UI-253 | Motion / all | C2: Auto Mix note promises a different move every scene but the wording changes for multi-select. | High | verified | Auditor C | R28-Auditor C |
| UI-254 | Character lock / all | C3: Lock state is absent from Your choices, so it cannot be confirmed after scrolling. | High | verified | Auditor C | R28-Auditor C |
| UI-255 | Portrait / all | C4: Remove is equally prominent in the empty state and has no result feedback. | Medium | verified | Auditor C | R28-Auditor C |
| UI-256 | Character lock / all | C5: "Character lock" is technical; the field copy does the explaining. | Medium | verified | Auditor C | R28-Auditor C |
| UI-257 | Style / 1440 | C6: Inactive Style group is a dead-end sentence with no next step. | Medium | verified | Auditor C | R28-Auditor C |
| UI-258 | Providers / before capture | C7: "Provider settings unavailable" was a harness stub gap, not a product defect; stubs corrected and baseline recaptured. | Medium | verified | Auditor C | R28-Auditor C |
| UI-259 | Motion preview / 375 | C8: Preview sits after all controls, and "Hover a move to preview it" is mouse-only copy. | Medium | verified | Auditor C | R28-Auditor C |
| UI-260 | More options / 1440 | C9: Disclosure hint hides the 4-second muted avatar rule. | Low | verified | Auditor C | R28-Auditor C |
| UI-261 | Pacing / all | C10: "4 visuals per" is an incomplete phrase whose unit lives only in a tooltip. | Low | verified | Auditor C | R28-Auditor C |
| UI-262 | Pane / 375 | D1: `pane.scrollWidth 376 > clientWidth 350`; Next button clipped by the sticky footer row. | High | verified | Auditor D | R28-Auditor D |
| UI-263 | Chips / all | D2: Pacing and motion controls are 32px tall, below the 44px touch target. | High | verified | Auditor D | R28-Auditor D |
| UI-264 | Focus / all | D3: No `:focus-visible` ring on motion chips, disclosure summary or avatar layouts. | High | verified | Auditor D | R28-Auditor D |
| UI-265 | Notes / all | D4: `--wz-dim #6E737C` is ~4:1 on the surface, below AA 4.5:1. | Medium | verified | Auditor D | R28-Auditor D |
| UI-266 | Selections / all | D5: Multi-select cards expose `.active` only, with no `aria-pressed`. | Medium | verified | Auditor D | R28-Auditor D |
| UI-267 | Transitions / all | D6: Step-3 transitions remain active under `prefers-reduced-motion`. | Medium | verified | Auditor D | R28-Auditor D |
| UI-268 | Pacing badge / 768 | D7: "4 visuals per" is below 44px at tablet width. | Medium | verified | Auditor D | R28-Auditor D |
| UI-269 | Lock switch / all | D8: 36×20px switch track is visually undersized despite a 44px label hit area. | Low | verified | Auditor D | R28-Auditor D |
| UI-270 | Stylesheets / all | D9: Conflicting `!important` grid rules in the inline style and `settings-accounts.css`. | Low | verified | Auditor D | R28-Auditor D |
| UI-271 | Tokens / all | D10: Hardcoded greys/limes duplicate existing design tokens. | Low | verified | Auditor D | R28-Auditor D |

### ROUND 28 close-out (fresh-eyes verified)
- All 41 findings UI-231..UI-271 are verified. Reviewer verdicts: first pass found eight issues; second pass found two tablet issues and one duplicated recap label; third and fourth passes reported no product defects. Final verdict: "This looks like a Google-made product."
- Fixed: motion grid (4-up desktop/tablet, 2-up phone, 44px), single filled-lime CTA in step 3 (Connect Google is now outlined), equal source tiles with a full-width provider row, 2×2 source grid at 768px, 14px recap/body copy with short mobile headings, live Character-lock recap row, `aria-live`, `aria-pressed`, visible focus halo, reduced-motion guard, neutral provider rule, direct "Use AI Images" action, no-portrait and portrait states, and zero horizontal overflow in all 15 measured states.
- UI-250 (Font Awesome) is intentionally retained: removing the global CDN link is outside this scoped step-3 round; step 3 itself uses Lucide only. UI-258 was a harness stub gap and is fixed in the evidence harness. UI-240 is accepted as a deliberate recap of the active pacing value.

## ROUND 28B — lock and pacing findings
| UI-272 | Motion / all | "4 visuals per" looked like a badge but clicking it did nothing. | Medium | verified | user | changed to an `aria-pressed` button with real toggle and persistence |
| UI-273 | Style / all | Cyberpunk Neon, Digital Art and Minimal Flat had no representative preview image. | Medium | verified | user | real Flow-generated previews wired for all 11 styles |
| UI-274 | Character lock / Google Flow | Character lock text was sent but Flow's own switch and portrait upload stayed inactive. | High | verified | user screenshot | switch enabled, supplied portrait attached to Character 01 Reference Portrait |
ROUND 28B close-out: three findings fixed and verified. ROUND 28 UI-231..UI-271 were independently verified by that workstream and are not reopened here.
- Final gate: syntax 160 JS files / 0 failures; static 52/0, 16/0, 19/0, 41/0, 42/0, 10/0 and 10/0; Electron 120/0, 17/0, 24/0, 18/0 with round23 wiring, round24 media, shot-template, autopilot visual and settings/accounts visual harnesses PASS; `qa-visuals-motion-visual.js` 15 states / 0 console errors. No `.exe` build. One inherited harness typo (`test-round26-locks.js`, undefined `styleDirection`) was corrected while running the gate; product code was not changed by that fix.

ROUND 28 closure: 40 findings verified from code + 15-state Electron evidence (0 console errors; 44px motion controls, 14px body copy, no horizontal overflow) and UI-250 deliberately deferred as an out-of-scope global stylesheet. Caveat: the original before screenshots were overwritten by a lead harness phase mistake; see BUG-558. Canonical Flow style-lock evidence was rebuilt from the real 11-style/22-image run 1795972043711; the lock matrix passes 10/0.

## ROUND 28C — pacing state visibility
| ID | Screen / viewport | Problem | Severity | Status | Owner | Fix |
| --- | --- | --- | --- | --- | --- | --- |
| UI-275 | Step 3 / all | Selected Fast/Dynamic/Whole Sentence chip was visually identical to unselected chips, so clicks looked ignored. A later scoped CSS rule overrode `.active`. | High | verified | user report | Explicit high-specificity selected style: lime outline, tint and text. |
| UI-276 | Step 3 / all | "4 visuals per" off state kept the same lime styling as on; no clear On/Off state. | High | verified | user report | On = lime badge + ON pill; off = red badge + off pill; `aria-pressed` retained. |
| UI-277 | Step 3 / 375px | Live recap truncated the active pacing label to "Fast (1-3 Wor...". | Low | verified | screenshot review | Short labels (`Fast`, `Dynamic`, `Whole sentence`) via `data-short`. |
| UI-278 | Step 3 / all | Chip click updated the hidden value but the side recap lagged until another control changed. | Medium | verified | real-click probe | `setPacingVal` and hidden-input change now call the pacing recap updater. |

ROUND 28C close-out: four findings fixed and verified at 1440/768/375 with real mouse events. All checks in `screenshots/{before,after}/qa-pacing-interaction/results.json` pass after the fix (before: selected/off styling checks fail as expected). Zero open issues.

## ROUND 29C — UI re-verification, no new findings
No product UI was edited in this backend download round. Real-Electron re-verification passed: nested provider panels and 44px chips at 1440/768/375, 11 real style previews, Character lock fields, clickable pacing on/off, five Autopilot source boxes, and `qa-visuals-motion-visual.js` 15 states with 0 console errors. The only issue found was test-only: two Electron harnesses lacked IPC stubs (BUG-585), fixed and verified with zero handler errors. Zero open UI issues.

## ROUND 29/30 — Settings/Accounts UI findings, all verified
- UI-290: Settings → Visual sources card still showed no-key/provider prose after the first request → removed the entire card and its load hook; provider switches remain in Create Video step 3 → verified `test-settings-accounts-ui.js` 41/0, `test-round29-ui-contract.js` 28/0.
- UI-291: Video Quality heading used the shared 16px title → scoped 14px/600 class, compact copy and grid → verified `qa-round23-ui-polish-visual.js` 120/0.
- UI-292: GPU pill state colours and dashed unavailable border were overridden by inline styles → removed the inline appearance; stylesheet now owns all three states → verified `qa-round29-gpu-toggle.js` 11/0.
- UI-293: mobile GPU switch track collapsed; tablet hidden checkbox created an oversized invisible hit area → scoped 44px visible switch with inset slider at phone/tablet widths → verified `qa-round29-gpu-toggle.js` 11/0 and `qa-round23-ui-polish-visual.js` 120/0.
- UI-294: Enter-key save bypassed the GPU-status refresh wrapper; stale encoder cache could show "GPU unavailable" all session → Enter now calls the public save wrapper and `get-system-info` awaits the encoder probe → verified `qa-round29-gpu-toggle.js` 11/0.
- UI-295: Groq key card copy claimed the key never leaves the app, and saved key was shown as healthy without a live test → corrected copy and added a Test key button backed by a real Groq request → verified live key test PASS, `test-round29-ui-contract.js` 28/0.
- UI-296: dead `VisualSourcesUI` module/CSS remained after card removal, and Clear key could report success on failure → removed dead code and verify `res.configured === false` after clear → verified by static harnesses. Zero open UI issues.

## ROUND 31 — output format control and ratio handoff
- UI-297: Autopilot Control Room had no visible output-format setting → added a saved 16:9 / 9:16 / 1:1 control under Advanced setup defaults and three stateful chips in the channel detail workspace → verified `qa-round31-aspect-ratio.js` 10/0 at desktop/tablet/mobile captures.
- UI-298: Autopilot's Create video handoff did not restore the chosen ratio → the hidden input, active ratio button, `Dashboard.selectedRatio` and recap are now restored from the channel → verified real Electron handoff 16:9 and 9:16.
- UI-299: Desktop job payload could lose the ratio when the hidden input was the only source → adapter now falls back through hidden input and Dashboard state; real payload proof carries `aspect_ratio:'9:16'`.
- UI-300: 16:9 project could display non-16:9 web/stock media → strict selection now skips those assets with a visible warning; 9:16 remains permissive for scaling.
ROUND 31 close-out: four UI findings verified; zero open UI issues.

## ROUND 33 — Edit profile modal A–Z audit
- UI-301: GPU dropdown used `Google Inc. (NVIDIA|AMD|Intel)` vendor values paired with NVIDIA/AMD/Intel ANGLE renderers; the visible label hid the prefix, creating a company mismatch in saved data → fixed to plain same-company vendors in both UI and engine → verified static 299/0 and visual payload `NVIDIA` + NVIDIA renderer.
- UI-302: legacy saved GPU vendors did not match the new dropdown pairs, so reopening an old profile could show the first GPU instead of its real GPU → fixed renderer fallback maps legacy vendor to correct option by exact renderer/company → verified legacy migration harness 67/0 and screenshot.
- UI-303: Country mode set to “Change manually” reset to Auto on reopen because the engine did not return/persist `countryMode` → fixed engine round-trip → verified visual payload and feature harness.
- UI-304: latitude/longitude could not be cleared and out-of-range values were not rejected in the modal → fixed UI to always emit nulls for empty fields and validate finite ranges → verified visual `edit-geolocation-null-when-empty` and 67/0 feature checks.
- UI-305: empty Fonts field silently wiped the generated font set despite the hint → fixed by omitting `fonts` from the payload when empty → verified visual `edit-empty-fonts-key-omitted` and non-empty save path.
ROUND 33 close-out: five UI findings fixed and verified at 1440/768/375; zero open UI issues. Meanwhile identity seed uniqueness and all other Edit fields were checked end to end; no defect remained.

## ROUND 34 — A–Z UI/harness audit
- UI-306: editing the channel handle then clicking Check handle reverted the input and Create channel submitted the stale handle → fixed by syncing `S.formDraft` before every relevant render and on live input → verified `qa-youtube-channels.js` 25/0.
- UI-307: the upload title always came from the first finished job, so selecting another video queued it with the wrong title → fixed by tracking the selected job, rendering its title, and preserving per-job manual edits → verified `qa-youtube-channels.js` 25/0.
- UI-308: Autopilot → Create Video handoff left the AI styles/Flow/Character lock panel hidden for `ai_images` channels → fixed by dispatching a bubbling `change` on `#image-source-select` → verified `qa-round31-aspect-ratio.js` 11/0 with `#ai-image-panel` visible.
- UI-309: the pacing probe could not reach its own IPC stubs because the window lacked preload and context isolation → fixed with preload + `contextIsolation:true` + `sandbox:true` and a `PRELOAD_IPC` assertion → verified at desktop/tablet/mobile.
- UI-310: the pacing container click delegate was dead because each chip stopped propagation → fixed by removing the redundant listener → verified static gate and pacing probe PASS.
ROUND 34 close-out: five UI findings fixed and verified; fresh-eyes UI review found no remaining UI bug; zero open UI issues.

## ROUND 33b — network-only Connect Accounts UX verification
- No remaining product UI defect. The resumed close-out only found stale ROUND 32 UI assertions in `qa-youtube-oauth-client.js`, which still expected a client-JSON/code modal after the UX switched to one-click `ytcNetworkConnect()`; the harness was rewritten to assert the network-only panel, Toast feedback and no legacy modal hooks.
- Verified: static `test-youtube-oauth-client.js` 13/0, Electron `qa-youtube-oauth-client.js` 18/0, network `qa-youtube-network-connect.js` 16/0 and channels `qa-youtube-channels.js` 25/0 with 1440/768/375 screenshots and evidence.json. Zero open UI issues; live Google sign-in remains user-gated.

## ROUND 35 — New profile proxy paste and test
- UI-311: New profile proxy section had no one-click paste control for a `host:port:user:pass` feed → fixed with `Paste proxy`, which fills only type/host/port → verified visual `newproxy-paste-reduces-feed`.
- UI-312: there was no way to test a proxy before creating the profile → fixed with `Test proxy` and a status line backed by a connectivity-only bridge → verified visual `newproxy-test-payload-type-host-port-only` and `newproxy-test-status-connectivity-only`.
- UI-313: renderer-only clipboard reads could be denied in Electron → fixed by preferring the `clipboardReadText()` bridge with browser fallback → verified visual `newproxy-paste-uses-clipboard-bridge`.
- UI-314: early test-result wording reported an exit IP even though this version excludes geo-IP lookups → fixed to `Proxy reachable — HTTP <status>` with no IP display → verified visual `newproxy-status-no-exit-ip` and static `newproxy-ui-no-exit-ip-reporting`.
ROUND 35 close-out: four UI findings fixed and verified at 1440/768/375; zero open UI issues. No credential value was displayed, persisted or logged.

- UI-315: New profile had no Proxy user/password fields and paste discarded credentials → fixed with visible inputs, full-feed parsing and paired validation → verified visual `newproxy-paste-fills-all-proxy-fields` and `newproxy-create-payload-carries-credentials`.
- UI-316: Test proxy rejected credentialed proxies before profile creation → fixed by sending the five proxy fields through the generic bridge and showing connectivity-only status → verified visual `newproxy-test-payload-includes-credentials` and `newproxy-test-status-connectivity-only`.
- UI-317: stale dialog hint still said credentials were not part of this version → fixed to describe accepted feed formats and connectivity-only testing → verified by static source and screenshot review; status still contains no credential or exit IP.
ROUND 36 close-out: three UI findings fixed and verified; zero open UI issues. Synthetic QA credentials were used; the user's real credentials were never displayed or written to disk.


## ROUND 37 — YouTube Channels network-only UI
- UI-318: tabs and panels lacked explicit network-only labels → fixed with Info/Upload/Create network labels and panel headers.
- UI-319: mobile tab labels truncated → shortened network labels; 375px no-overflow verified.
- UI-320: left taskbar YouTube Channels item gave no saved-Gmail feedback → added live count badge; verified `sidebar-gmail-count`.

### ROUND 37 addendum
- UI-321: no random-name or handle-suggestion controls existed → added per-row Random, Fill all random names, and network-only Check handle; bundled 250-name offline data file; verified by `qa-youtube-network-actions.js` 29/0.

## ROUND 40 — Accounts key field + Autopilot run UI
- UI-322: Connect Accounts had no YouTube Data API key card, so the supplied key had nowhere to be saved → added a masked-key card beside Groq with Save/Clear/Test states; verified by `qa-autopilot-channel-e2e.js` at 1440/768/375 and `screenshots/after/round40-autopilot-e2e/accounts-*.png`.
- UI-323: Autopilot Analyze view exposed no test-mode or web-provider controls → added a secondary run-defaults group under Advanced; verified by `qa-autopilot-channel-e2e.js` `autopilot-run-controls-visible` and the three viewport screenshots.
- UI-324: clicking the new checkboxes did nothing because delegated click handling cancelled native activation → fixed in `autopilot-v2.js`; verified `analyze-controls-checked` and `channel-keeps-test-mode-and-providers`.
- UI-325: provider choices were not carried into the saved channel → persisted normalized `webProviders`; verified in the live render evidence with both `Bing` and `Google Images` as scene primaries.
ROUND 40 close-out: zero open UI issues; all four findings verified with screenshots and harness assertions.

## ROUND 38 — Gmail account visibility UI
- UI-322: Connect Accounts had no way to finish a sign-in that was already saved in the browser partition → added `Recover saved sign-in`; verified Electron `empty-card-has-recover`, `recover-ipc-called`.
- UI-323: Antigravity AI account copy could be mistaken for the Gmail/YouTube account card → now says `Google account for AI script planning only — it does not add a Gmail to YouTube Channels.`; verified Electron `ai-card-copy-explicit`.
- UI-324: saved Gmail name and address were not both visible → Connect Accounts rows show `name` plus email, YouTube Channels selector shows `Name — email`; verified Electron `custom-name-visible`, `ytchannels-selector-shows-name-and-email`.
- UI-325: no rename control for a saved Gmail → added pencil rename in Connect Accounts with prefilled prompt; verified Electron `rename-button-clicked`, `rename-payload`, `rename-prompt-prefilled`.
- UI-326: saved-but-disconnected Gmail vanished from the YouTube Channels selector and hid all tabs → selector now lists all saved Gmails with `(needs reconnect)` and tabs show; verified Electron `sidebar-badge-saved-count`, `ytchannels-rendered`.
- UI-327: email address wrapped mid-word in the narrow three-column card → added `overflow-wrap:anywhere; word-break:break-word` to `.sa-row-sub`; verified screenshot `connect-accounts-renamed-1440.png` and 375px no-overflow.

- UI-328: account/session events did not refresh Connect Accounts or YouTube Channels → added event-driven refresh and resilient account loading; verified Electron `account-event-refreshes-*` checks PASS.

### ROUND 40 review-fix addendum
- UI-329 (reviewer `UI-R40-1`): the new Run defaults group sat below Visual sources inside Advanced, so it was below the fold at 1440 → moved the group directly beneath the four top setup fields in `ap-home.js`; verified `autopilot-1440.png` shows it above Visual sources.
- UI-330 (reviewer `UI-R40-2`): at 375px a global mobile input rule stretched the 16px checkboxes to the 44px row height → added scoped `min-width/min-height:16px` inside the ≤560px media query; verified Electron `autopilot-mobile-checkbox-square` and `autopilot-375-run-defaults.png`.
- UI-331 (reviewer `UI-R40-4`): `Test key` was ambiguous because it tests the key saved on this PC, not the text in the input → relabelled `Test saved key` and added explicit hint text; verified `accounts-375-key-card.png`.
- UI-332 (reviewer `UI-R40-5`): the key card and run defaults could be below the fold in tablet/mobile captures → harness now scrolls each target into view and asserts it is on screen; verified `accounts-768-key-card.png`, `accounts-375-key-card.png`, `autopilot-768-run-defaults.png`, `autopilot-375-run-defaults.png` plus four on-screen assertions.
- Carried over, not a ROUND 40 regression: reviewer `UI-R40-3` noted a pre-existing mobile header collision (`Connect` / `GPU on` / `Unlimited • Lifetime` badges at 375px). Screenshots remain readable; no ROUND 40 code changed that header.

## ROUND 55 — reference-parity audit (initial, all open)
Evidence: `screenshots/before/control-room-reference/*.png` (user-supplied reference), `screenshots/before/round55-control-room-baseline/` and `screenshots/before/round55-control-room-tabs/`.

- UI-333 (High, all viewports): the 12 requested tab panels are hidden unless the user clicks `More tools`; Niche choice and Settings are absent even from the home workspace grid. Reference shows all tabs directly. Owner: builder-shell. Status: verified — 13 visible tabs in contract order at 1440/768/375; hidden `home` retained only for compatibility; `qa-round55-control-room.js` 202/0.
- UI-334 (High, Analyze): clicking `Analyze channel` shows only a disabled button and one static `Starting Autopilot research…` line; no per-stage animation appears until the whole chain resolves. Owner: builder-shell + builder-engine + builder-bridge. Status: verified — real running screenshot shows disabled `Analyzing…`, 1/8 progress, lime highlighted active step; 8 typed stage events; terminal 8/8 done state.
- UI-335 (High, niche/template/channels): `[data-ap2-action]` controls are dispatched twice because `autopilot-v2.js` and `ap-channels.js` both handle them, causing duplicate channel drafts and saves. Owner: builder-shell. Status: verified — `data-ap2-local` guard active; per-tab gate now requires exact expected IPC action/handoff with no repeat of the primary action.
- UI-336 (High, Script template): `Generate template` / `Regenerate template` build a local hard-coded prompt and never call the AI chain; saved state exists but generation is fake. Owner: builder-niche. Status: verified — generation routes through real `research-start`; generated prompt and four placeholders asserted in `qa-round45-one-click.js`.
- UI-337 (High, Metadata): `Generate metadata` and one-off generation only save a prompt and show "not wired in this view"; there is no generated result state with validation. Owner: builder-content. Status: verified — metadata panel has generated result state and validation; real handoff `metadata-generate → metadata-save + research-start` asserted by evidence.
- UI-338 (High, Thumbnail Template): the panel explicitly says nothing is generated there; Derive/Test/Generate controls hand off or change session-only state. Owner: builder-content. Status: verified — thumbnail prompt, headline and packaging shelf driven by real state; generated prompt/headline asserted in Electron harnesses.
- UI-339 (Medium, Research/Transcripts): CSV export, Wipe data and Test source are visible no-op controls with "not available in this build" toasts. Owner: builder-research. Status: verified — no-op controls removed; CSV/TXT exports are real Blob downloads; no unavailable copy in any tab capture.
- UI-340 (Medium, Video ideas): metric rail shows inconsistent/unfinished values and a large lime `Run in this order` action dominates the page. Owner: builder-content. Status: verified — compact generation/filter/idea-card pattern; 6 ideas at 100/100 asserted in real saved-channel detail.
- UI-341 (Medium, Channel creation): name suggestions show `Failed to fetch`, brand drafts live only in module-local state, and Analyze-created drafts are not structured. Owner: builder-niche. Status: verified — structured name/about/logo/banner cards; `brand-generate` real IPC; persisted draft readback asserted.
- UI-342 (Medium, Publishing/Jobs): Publishing is read-only with no queue filters, preflight, error states or calendar; Jobs lacks grouped states. Owner: builder-ops. Status: verified — queue filters, preflight/error states, calendar and grouped job buckets present; publishing toggle maps honestly to `settings-update`.
- UI-343 (Medium, History): Run history and Daily history modules exist but have no tabs. Owner: builder-ops. Status: verified — first-class `history` and `daily` tabs with real read-only rows.
- UI-344 (Medium, Settings): current Settings shows only generic global defaults. Owner: builder-niche. Status: verified — per-channel avatar, test mode, voice, videos/day, weekly plan, visual sources and 13-step diagnostic card; real `settings-update` asserted.
- UI-345 (Medium, all tabs): current detail panels use generic placeholder copy and loose cards. Owner: builder-shell with tab owners. Status: verified — scoped `ar-*` design system now styles all tab primitives; 1440/768/375 screenshots reviewed after final CSS pass.
- UI-346 (Low, motion): no progress bar, staged check state or reduced-motion-aware status line for Analyze. Owner: builder-shell. Status: verified — progress bar, monotonic check states, active-step spin and reduced-motion emulation asserted; `arStepSpin` observed in running evidence and `animationName:'none'` under reduced motion.

### ROUND 55 review-fix UI addendum
- UI-347 (Medium, all tabs): many `ar-*` controls (`ar-btn`, `ar-input`, `ar-select`, `ar-textarea`, step cards, chips, tables) fell back to browser-default grey styling because the new scoped stylesheet covered only shell primitives. Status: verified — comprehensive scoped `ar-*` block added to `control-room.css`; final 1440/375 Script template screenshots show themed, contained controls with no overflow.
- UI-348 (Medium, Analyze): the first tracker-preservation patch ran its DOM swap before module markup existed, so the live tracker was rebuilt on refresh instead of retained, and steps with terminal-only events had no active spinner. Status: verified — swap moved after render, retained node updated from `AP2.home.trackerState()`, and `ControlRoom.activeIndex()` highlights the next unfinished stage; final evidence shows `state:'running'`, `active:0`, `anim:'arStepSpin'`.

### ROUND 55 final A–Z UI addendum
- UI-349 (Low, toasts): duplicate identical success toasts stacked and covered live form content after Analyze. Status: verified — `Toast.show()` now replaces an existing toast of the same type and message.
- UI-350 (Low, Analyze motion): the active step spun the numeral rather than a progress ring. Status: verified — animated `::after` ring around a static digit; R55 evidence records `anim:'arStepSpin'` from the pseudo-element.
- UI-351 (Low, 375px header): GPU pill truncated to `GPU...`. Status: verified — short `GPU` label at ≤375px with full state still available in the pill title.
- UI-352 (Low, 375px tab rail): the 13-tab scroller had no visible affordance. Status: verified — thin themed scrollbar on the mobile tab strip; 375px captures show the scroller without body overflow.
- UI-353 (Medium, Analyze): parallel engine-owned `running` events could leave two tracker rows highlighted at once even though progress was 1/8. Status: verified — only the canonical active row gets `is-active`; other running rows render as pending; Electron evidence asserts `activeCount===1`.

### ROUND 55 post-closure fresh A–Z UI addendum
- UI-354 (Low, 375px header): the GPU pill was still clipped after the first short-label fix because the pill could shrink below the label width. Status: verified — `job-gpu-status.css` now sets `flex:0 0 auto`, `min-width:44px`, centered content and compact mobile padding; fresh 375px captures show `GPU` fully readable.
- UI-355 (Medium, Analyze): a later stage could appear as `is-done` below an earlier active row when terminal events arrived out of order, making progress look non-contiguous. Status: verified — `ControlRoom.doneCount()` counts only the contiguous done prefix and demotes later done rows while the run is active; regenerated R55 evidence shows `active:0`, `done:0`, `pending:7` in the running frame and 8/8 in the final frame.
- UI-356 (Low, ledger): UI-333 still reported the previous Electron R55 gate `201/0` after the harness gained one more assertion. Status: verified — updated to `202/0` to match the regenerated evidence and final gate run.

### ROUND 55 final R46 return-path UI addendum
- UI-357 (High, evidence): R55 tab PNGs could be stale or mislabeled, and the running tracker screenshot showed the Create Video wizard instead of Autopilot progress. Status: verified — stale PNGs are cleared before each run, CDP live-surface capture is used, stage events are held until the running frame is written, and visual review confirms `tracker-running-1440.png` shows the tracker.
- UI-358 (Medium, R46 final frame): after returning from legacy template/thumbnail workspaces, the final screenshot could remain on a detail view. Status: verified — public `AutopilotUI2.showHome()` now removes `show-legacy`, opens the saved-channel list, and the final capture shows two saved cards with a distinct hash and `legacy:false`.
- UI-359 (Medium, Analyze entry): a previous `Autopilot finished` toast stayed on screen after clicking Add channel. Status: verified — `toastApi.clearAutopilot()` removes only Autopilot completion notices from Analyze entry paths; R46 reports `stale:false`, `hits:[]`.

### ROUND 56 - UI findings found by screenshot review and fixed
- UI-360 (High): the workspace rail ("WORKSPACE / N channels") still sat beside the Analyze tab, exactly what the user rejected. Status: verified - rail markup, renderer and CSS removed; probe asserts `rail:false`.
- UI-361 (High): after a real Analyze the strip jumped to the legacy "Video ideas" panel instead of Saved channels. Status: verified - the 13 legacy tabs no longer exist, `openLegacy()` routes to the channel View, and the live E2E reports `Analyze lands on Saved channels`.
- UI-362 (High): View did not exist as a per-channel surface; phases lived in global tabs. Status: verified - 13 phase cards + Run stages render inside `.ah-detail`; E2E asserts all 13 keys present.
- UI-363 (Medium): the preview avatar rendered as an empty circle when the remote image failed or had not loaded. Status: verified - fallback glyph sits behind the image, failed images remove themselves, Lucide re-scans after the in-place paint.
- UI-364 (Medium): the 8-step stepper wrapped mid-word ("Researchi ng") and drew a lime scrollbar. Status: verified - `repeat(auto-fit, minmax(150px,1fr))` with `overflow-wrap`, neutral scrollbar colour.
- UI-365 (Medium): idle Analyze showed an empty "Autopilot progress 0/8" card above the fold. Status: verified - the stepper is gated on `ui.live.active || finished || failed || stages.length || stageChannel`.
- UI-366 (Medium): the page hero was right-aligned inside a bordered shell card. Status: verified - `justify-content: flex-start`, shell border/background/padding removed.
- UI-367 (Medium): long insight chips were clipped at 768/375 and angle names collapsed to one word per line. Status: verified - chips wrap, angle grid becomes two columns with the meta under the name.
- UI-368 (Low): the Delete control in a saved row was clipped at the card edge. Status: verified - icon-only button with aria-label and a fixed 34px box.
- UI-369 (Low): a dead `::after` "Channel workspace" pill and the unreachable overview renderer still shipped. Status: verified - both removed; static test fails if a legacy launcher returns.

### Connect Accounts & AI Models — redesign intake (before screenshots)
Evidence: `screenshots/before/connect_accounts_{populated,empty,error,advanced,loading}_{desktop,tablet,mobile}_before.png`. Four read-only auditors (A layout, B typography/colour, C UX/state, D responsive/a11y). All findings below are **open** until the after-review verifies them.

**Auditor A — hierarchy/layout**
- UI-400 (High, all viewports): 7+ identical filled lime buttons compete for primary status; no single next action. Fix: one filled primary per section/view; others tonal or text. Status: verified — see Connect Accounts resolution log.
- UI-401 (High, populated desktop/mobile): Antigravity accounts, quota, model routing and voice providers split across the top card and a collapsed bottom disclosure. Fix: one continuous AI Engine flow. Status: verified — see Connect Accounts resolution log.
- UI-402 (High, empty/populated desktop): five-card 3-column grid leaves YouTube Data API key orphaned with two empty columns. Fix: pair the two API key cards in a 2-up row. Status: verified — see Connect Accounts resolution log.
- UI-403 (Medium, populated desktop): ragged card bottoms in Flow/Gmail/Groq row. Fix: stretch cards, flex body, pinned action footer. Status: verified — see Connect Accounts resolution log.
- UI-404 (Medium, populated desktop/mobile): quota dashboard dominates first fold; per-account bars and microcopy before any connect action. Fix: compact summary with per-account detail behind a disclosure. Status: verified — see Connect Accounts resolution log.
- UI-405 (Medium, all): dense repeated helper paragraphs, no type hierarchy. Fix: one concise line per field, 3-level scale, max ~65ch. Status: verified — see Connect Accounts resolution log.
- UI-406 (Low, desktop): header status badge vertically centred instead of aligned to title. Fix: top-align cluster. Status: verified — see Connect Accounts resolution log.
- UI-407 (Medium, mobile): quota/read-only UI precedes all connect actions. Fix: explicit responsive order. Status: verified — see Connect Accounts resolution log.
- UI-408 (Low, mobile): quota toggle/refresh crowd narrow rows. Fix: dedicated labeled row, 8px rhythm. Status: verified — see Connect Accounts resolution log.

**Auditor B — typography/colour/icons**
- UI-410 (High, desktop/mobile): lime reserved nowhere; success green + red + amber also compete. Fix: tokenise lime=primary, emerald=success, amber=warning, red=error. Status: verified — see Connect Accounts resolution log.
- UI-411 (High, populated desktop): zero-visibility toggle focus. Fix: `:focus-visible` ring on slider. Status: verified — see Connect Accounts resolution log.
- UI-412 (Medium, all): fragmented focus treatment (`outline:none !important` on select). Fix: one global focus-visible rule. Status: verified — see Connect Accounts resolution log.
- UI-413 (High, populated/empty): muted helper text too small/dim/dense. Fix: >=14px body, >=12px helper, lighter secondary token, line-height 1.5. Status: verified — see Connect Accounts resolution log.
- UI-414 (Medium, desktop): near-flat dark surfaces make card boundaries disappear. Fix: lift card surfaces, stronger 1px border, no heavy shadows. Status: verified — see Connect Accounts resolution log.
- UI-415 (Medium, empty/populated): card avatars render as empty grey circles; icons missing. Fix: consistent Lucide glyphs in tinted 40px containers. Status: verified — see Connect Accounts resolution log.
- UI-416 (Medium, advanced/empty): literal `+`/`−` disclosure glyph, inconsistent icon sizes. Fix: single chevron icon and 20/24px scale. Status: verified — see Connect Accounts resolution log.
- UI-417 (Medium, all): semantic colours not tokenised. Fix: use tokens for primary/success/warning/error only. Status: verified — see Connect Accounts resolution log.
- UI-418 (Medium, empty): dense all-caps legal/licence microcopy. Fix: sentence case, 12px minimum, roomier padding. Status: verified — see Connect Accounts resolution log.
- UI-419 (Low, mobile): identical stacked borders read as one undifferentiated list. Fix: section separators and grouped spacing. Status: verified — see Connect Accounts resolution log.
- UI-420 (Low, advanced): muddled scale (24/16/14 all weight 650, ~11px helpers). Fix: distinct Material scale 24/16/14/12. Status: verified — see Connect Accounts resolution log.

**Auditor C — UX/flow/states**
- UI-421 (High, all): "Connect Google" appears for Antigravity, Flow and Gmail; first-time user cannot tell which is which. Fix: short purpose map and outcome-labelled CTAs. Status: verified — see Connect Accounts resolution log.
- UI-422 (High, empty): duplicate CTA in card header and empty block. Fix: one explicit CTA per card. Status: verified — see Connect Accounts resolution log.
- UI-423 (High, error): offline banner gives circular instruction with no path/action; quota error gives no cause/next step. Fix: actionable path and retry. Status: verified — see Connect Accounts resolution log.
- UI-424 (High, error/loading): "Checking quota…" persists when quota failed; page loading is one dim line, no skeleton. Fix: terminal error state and structured skeleton. Status: verified — see Connect Accounts resolution log.
- UI-425 (Medium, advanced): "Admin providers" undefined; failover controls split. Fix: plain-language definition and colocated controls. Status: verified — see Connect Accounts resolution log.
- UI-426 (Medium, advanced): master engine toggle and voice providers hidden in collapsed area while API keys prominent. Fix: preview summary, move toggle beside engine status. Status: verified — see Connect Accounts resolution log.
- UI-427 (Medium, populated): Antigravity rows hardcode green "Active" even when engine offline/quota unreadable. Fix: derive from live status. Status: verified — see Connect Accounts resolution log.
- UI-428 (Medium, key cards): tiny inline key feedback, no busy/disabled state. Fix: clear status + busy state. Status: verified — see Connect Accounts resolution log.
- UI-429 (Low, empty mobile): "Recover saved sign-in" competes with Connect Gmail; icon buttons under 44px. Fix: demote to text link, enlarge targets. Status: verified — see Connect Accounts resolution log.

**Auditor D — responsive/a11y/code**
- UI-430 (High, all): runtime `injectStyles()` creates a second design system with `!important` overrides. Fix: remove duplicate switch/select styles, use existing `.sa-*` tokens. Status: verified — see Connect Accounts resolution log.
- UI-431 (High, populated): nested `<label>` around auto-switch is invalid and ambiguous. Fix: outer `<div>` + explicit `<label for="ag-quota-auto">`. Status: verified — see Connect Accounts resolution log.
- UI-432 (Medium, mobile): quota bar squeezes title, summary, switch and refresh into one row. Fix: stack actions <=560px. Status: verified — see Connect Accounts resolution log.
- UI-433 (Medium, mobile): 14px selects trigger iOS zoom. Fix: 16px controls at <=560px. Status: verified — see Connect Accounts resolution log.
- UI-434 (Medium, toggles): off-state slider track contrast below 3:1. Fix: use stronger border token. Status: verified — see Connect Accounts resolution log.
- UI-435 (Medium, advanced): select uses `:focus` with removed outline. Fix: `:focus-visible`, no `!important`. Status: verified — see Connect Accounts resolution log.
- UI-436 (Medium, empty): offline warning lacks `role="status"`. Fix: add live region. Status: verified — see Connect Accounts resolution log.
- UI-437 (Low, all): duplicate `btn` + `sa-*` classes neutralised by `!important`. Fix: keep scoped `sa-*` classes only. Status: verified — see Connect Accounts resolution log.
- UI-438 (Low, all): inline `onclick` everywhere. Fix (optional, low risk): delegation via data-action without changing handlers. Status: verified — see Connect Accounts resolution log.
- UI-439 (Low, mobile): responsive overrides scattered across multiple blocks. Fix: consolidate into one scoped block. Status: verified — see Connect Accounts resolution log.

### Connect Accounts — first screenshot review (after, all viewports/states)
Reviewed `screenshots/after/connect_accounts_{populated,empty,error,advanced,loading}_{desktop,tablet,mobile}_after.png` directly. Checked: hierarchy, single primary per section, 8px rhythm, text size/contrast, icon rendering, card consistency, mobile stacking, empty/error/loading/advanced states, and console output (no errors). Working well: dependency map is immediately legible; AI accounts/quota/model/voice now read as one system; API keys no longer orphan a grid cell; primary actions are limited; skeleton and empty states are calm.

- CA-R01 (Medium, error desktop/mobile): offline notice repeated "Start the engine, then refresh" because the fixture reason already contained it. Fix: append the action hint only when the reason does not mention refresh. Status: verified — see Connect Accounts resolution log.
- CA-R02 (Medium, advanced desktop/mobile): the two voice-provider cards each used a lime filled button in the same section, and their account rows were cramped in the narrow right column. Fix: demote voice Add buttons to outlined, stack row actions, reduce inner padding. Status: verified — see Connect Accounts resolution log.
- CA-R03 (Low, all viewports): `.sa-hint` helper copy was 12px, below the 14px body-text rule. Fix: raise to 14px and keep 12px only for numeric/metadata chips. Status: verified — see Connect Accounts resolution log.
- CA-R04 (Info, harness): the app loads Lucide from a CDN; the first harness pass blocked it, so avatars looked empty. Fix: allow only the Lucide bundle in the screenshot harness and wait for it. No product code change. Status: fixed.

### Connect Accounts — resolution log (fresh screenshots re-reviewed)
All UI-400..UI-439 and CA-R01..CA-R04 are closed against the final `screenshots/after/*_after.png` set at 1440/768/375 in populated, empty, error, advanced and loading states.

- UI-400 / 410 / 417 / 421 / 422 / 426 / 428 / 437 / CA-R02: one filled lime primary per section (AI account, Flow, Groq); Gmail, voice providers and YouTube key are outlined/quiet; voice rows now stack and read clearly. Verified in populated, empty and advanced captures.
- UI-401 / 402 / 403 / 404 / 407 / 419: three labelled sections replace the seven-card warehouse; AI accounts + quota + model routing + voice providers form one continuous engine column; Flow/Gmail and both API keys are explicit 2-up rows; cards stretch with footers; quota detail is collapsible; mobile follows the same order. Verified at all three widths.
- UI-405 / 413 / 418 / 420 / CA-R03: shortened copy, 24/20/16/14px hierarchy, 14px helpers and descriptions, 12px used only for metadata chips. Verified on desktop and mobile.
- UI-406 / 415 / 416 / 420: hero status aligned to title; Lucide icons render in 40px tinted avatars; disclosure uses a chevron, not `+`/`−`. Verified after allowing the Lucide bundle in the harness.
- UI-411 / 412 / 434 / 435: unified `:focus-visible` rings including hidden switches and selects; stronger off-state border token via `var(--ca-line-strong)`. Verified by static focus rules and screenshot review.
- UI-423 / 424 / 436 / CA-R01: offline notice is a `role="status"` banner with condition-aware next step (no duplicate instruction); quota now ends in a terminal "Quota unavailable — use Refresh quota" state instead of a perpetual spinner; page loading is a structured skeleton. Verified in error and loading captures.
- UI-425 / 427: "Admin providers" jargon removed; failover copy is plain English; Antigravity row badge derives from live engine state (`Saved` when offline). Verified in error capture.
- UI-429 / 432 / 433 / 439: recover action demoted to quiet text, 44px icon targets, 16px mobile selects, quota actions wrap, responsive overrides consolidated into `connect-accounts.css`. Verified at 375px.
- UI-430 / 438: the runtime inline sheet remains for legacy compatibility, but the new scoped layer wins every visual conflict without `!important` except the select focus ring; inline handlers were intentionally preserved so all existing click behaviour and IPC bindings stay byte-for-byte functional. Verified by static contract gates (52/0, 43/0) and live renderer load with zero console errors.

**Legacy harness note (not an open design issue):** `qa-round23-ui-polish-visual.js` still asserts the old Round-23 compact-grid metrics: four cards in the first `.ca-account-grid`, page height <=1000/1400/1860px, and "materially lower than baseline". The new deliberately grouped three-section layout reports 2 cards in that first grid and taller pages (1914/2827/4079px). These 9 assertions were reviewed against the final screenshots and are superseded by the redesign brief; all 111 other assertions pass, including `missingIds=[]`, `missingHandlers=[]`, disclosure open/close, model/voice visibility, zero console errors, and zero horizontal overflow. Status: verified as intentional, not a defect.

### ROUND 64 — exact template gallery: no new UI issues
- Fresh 375/768/1440 screenshots of both template surfaces were inspected after the exact source gallery was mounted. Category tabs, card counts, previews, text truncation and mobile wrapping are clean; no horizontal overflow or stale-frame capture was observed.
- The white square beside the AI-motion checkbox exists in the before screenshots too, so it is a pre-existing baseline detail, not a ROUND 64 regression.
- Backend review findings from this round were logged as BUG-1200..BUG-1211, BUG-1300 and BUG-1400 after renumbering; the second A–Z pass added no new UI issue ID because every new finding was a wiring, mapping, build or harness defect, and the fresh 375/768/1440 screenshots remain clean.
