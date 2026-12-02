# Template system map — Phase 1 final

Status: Phase 1 verification complete (2026-12-02). All facts below were re-verified directly in code during this pass, not taken from an earlier summary. This is the intake map for the ROUND 65 retention / sound-design expansion.

## 1. Catalogue source of truth and schema

- Exact catalogue: **1,348 entries across 8 families**, generated from the supplied videosprint source tree into `src/engine/vendor/source-templates.cjs` (logic + data) and mirrored to `src/app/assets/js/shot-templates.data.js` / `source-templates.data.js`.
- Source of truth for the build: `scripts/build-source-template-bundle.js` (reads `VIDPULSE_SOURCE_TREE` or the default `D:/Downloads/videosprint-final-stage-v1-main (1)/videosprint-final-stage-v1-main`; destination derived from `__dirname`). Regeneration is deterministic and asserts `1348`.
- Template object schema (source `src/lib/templates.ts:11`, compiled `source-templates.cjs:437`): `{ id: string; name: string; base: string; variant: number }`. Nothing else. There is **no audio field, no retention field, no preview field, no license field** on a template today.
- IDs:
  - layout/map: `ly-<base>-<i>` (both families share the `ly-` prefix; map is stored on a shot's layout).
  - look: `lk-<base>-<i>`; motion: `m-<base>-<i>` plus `m-<base>-2` for 78 source motion bases; title: `t-<base>-<entrance>`; text: `x-<base>-<anim>`; transition: `tr-<base>-<i>`; graphic: `g-<base>-<i>`.
- Verified counts / uniqueness: layout 370, map 95, look 145, motion 118, title 60, text 120, transition 285, graphic 155. All IDs unique in every family. Display names: 1,343 unique; **transitions have 5 duplicate names** (`Zoom Through · Snap/Quick/Classic/Smooth/Dreamy` each x2) across 285 IDs — fix additively, never change IDs.
- Verified at intake: `backups/template-catalogue-2026-12-02-pre-hookpacks.json` (1,348 entries + source SHA-256s).

## 2. Scorer (compiled `source-templates.cjs`, source `src/lib/templates.ts`)

- `scorer(cat, hay, ctx)` → `jitter = hash(id) % 10`, then: keyword tag match `+10` (once), scene-kind family match `+14`, mood look `+6` / mood motion `+5`, style-preset match `+8` or hard veto `-1e9`, favorites `+25`, strength subtle/strong `±10` by variant, short-scene flashy `-30`, wordy-graphic `-12`.
- Style presets (`STYLE_PRESETS`): `documentary` (empty = flashy veto only, no lock), `clean`, `vintage`, `cinematic`, `data`, `paper` (each hard-locks every automatic pick to the listed bases per category).
- `pickForScene(cat, seed, scene)` **discards `seed`** (`void seed;`) and caches by `${cat}|style|strength|secondsBucket|favorites|hints`. Consequence: identical scene hints resolve to the identical template across every project and channel — no per-project/per-channel variation. Logged as BUG-1500; fix in Phase 6 by adding a seed-derived rotation on top of the source pick in VidPulse's wrapper, without editing the vendored source tree.
- **No template cooldown / recent-history mechanism exists.** The `cooldown` code in `antigravityQuota.js` is provider quota, unrelated. Cooldown for repeated template use is a new capability and is marked for the extension layer.
- Engine wrapper `src/engine/shotTemplateEngine.js`: builds `seed = project_id#scene_number`, `sceneCtx = { hints, style, strength, favorites, seconds }`, calls `pickForScene` per category, writes `template_ids[cat.id]` and `shot_direction` (label + name joined by ` · `). With AI motion, camera templates are filtered to the target motion mode; `random` is treated as no suggestion (Auto Mix).

## 3. Renderer application and audio (verified `src/engine/ffmpegRenderer.js`)

- Motion contract: `src/app/assets/js/motion-profiles.js` exposes 18 ffmpeg-supported modes; all 78 source motion bases map into them; switch in `ffmpegRenderer.js` (~line 510) handles 16 concrete zoompan/rotation modes plus `none`/`random` policies.
- Compositing: layouts/titles/text/graphics are instructed to the AI image/video prompt layer; the ffmpeg renderer itself applies motion, transitions and the audio polish. No per-template CSS/overlay render path in ffmpeg.
- Audio (`finalizeAudio()`, lines 798–835): exactly **one global background music bed** — looped, volume, fade in 1s / fade out 2s, trimmed to duration, ducked under voice via `sidechaincompress`. There is **no per-scene or per-template SFX cue playback, no timed audio events, no sound-layer stacking**. Scene/payload data has only `bg_music_url/title/volume/path` (`localPipelineWorker.js:761, 1920–1969`, `desktop-adapter.js:387–389`).
- Therefore: sound-design and SFX families can be **templates of slots/rules and prompt/audio intent** now; actual timed cue playback needs renderer work → `NEEDS_RENDERER_WORK`.

## 4. Prompt and channel-state wiring (verified)

- `shot_direction` per scene is injected into image prompts (`localPipelineWorker.js:1111, 1265`), AI-video prompts (`2509–2510, 2897–2905` via `shotDirection()`/per-scene `s.shot_direction`), and planning (`749, 1050, 1467, 2421, 2436`). `template_ids` are stored on the scene object.
- Channel-level prompt/state lives on `channel.prompts` (`autopilotEngine.js:1982, 2702, 2782`). `state.settings.prompts` is confirmed dead and unused in engine/renderer (only comments in `ap-settings-stage.js`). `template_style`, `template_strength`, `template_favorites` flow from channel → `autopilotEngine.templateStylePayload()` → job payload → `sceneCtx`.

## 5. UI surfaces and extensibility (verified)

- Both surfaces mount the real React gallery from `src/app/assets/js/source-template-gallery.bundle.js` via `window.VPSourceTemplates.mount()`: Autopilot Saved-channel template stage (`ap-home.js`) and Create Video Visuals & Motion (`dashboard.js`).
- Gallery tabs are **fully data-driven**: source `TemplateGallery.tsx:8` `const ALL = Object.keys(TEMPLATES)`, rendered at `93–95` with `CATEGORY_LABEL[c]` and `TEMPLATES[c].length`. The bridge maps tab index → `Object.keys(TEMPLATES)[index]` (`template-bridge-entry.tsx:53–55`). New families added to `TEMPLATES` + `CATEGORY_LABEL` appear automatically; no hard-coded tab list to edit.
- Shadow-DOM CSS: `source-templates.styles.js` injected into the shadow root (`template-bridge-entry.tsx:29`), host shell in `source-template-host.css`. Compiled CSS preserved verbatim.
- Test/QA gates that assert counts/wiring: `scripts/test-shot-templates.js` (34), `test-source-template-backend.js` (9), `test-motion-wiring.js` (45), `test-round23-wiring.js` (16), `final-gate-syntax.js` (404), and real-Electron `qa-source-template-ui.js` (32 at 375/768/1440). All currently pass 0 failures.

## 6. Open findings carried into Phase 6

- BUG-1500 — seed discarded / no per-channel variation (fix: wrapper-side seed rotation).
- No template cooldown (new capability, extension layer).
- 5 duplicate transition display names (fix additively, IDs preserved).
- Per-template SFX/audio: `NEEDS_RENDERER_WORK`; deliver as slot/rule + prompt/audio-intent templates now.
