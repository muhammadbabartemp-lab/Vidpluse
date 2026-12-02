# Template specification — Phase 4 (ROUND 65)

Status: matches the **verified real schema** from Phase 1. Any field not marked supported is proposal-only until the architecture decision is approved.

## 1. Core template record (verified — source `src/lib/templates.ts:11`)

```ts
type Template = { id: string; name: string; base: string; variant: number };
```

- Catalogues are `Record<Category, Template[]>`; `Category` is currently a fixed union of the 8 source families.
- `CATEGORY_LABEL: Record<Category, string>` drives every gallery tab (`TemplateGallery.tsx:8, 93–95`).
- ID construction is source-stable (`ly-`, `lk-`, `m-`, `t-`, `x-`, `tr-`, `g-` prefixes). New families must use new prefixes (proposed `hp-`, `rd-`, `sd-`, `sfx-`) and never collide.
- Display names must be unique **within a family**; aim globally unique. Do not rename existing templates without approval.

## 2. Extension metadata record (proposal — additive sidecar, not a schema break)

Each new template gets a sidecar keyed by its stable ID:

| Field | Type | Purpose | Supported today |
|---|---|---|---|
| `id` | string | Stable key, new prefix | Yes |
| `name` | string | Unique display name | Yes |
| `base` | string | Scorer keyword + variant axis | Yes |
| `variant` | number | Strength/density axis | Yes |
| `family` | string | One of the 4 new families | Yes (new) |
| `retention_job` | string | The single attention job it performs | Metadata only |
| `slots` | string[] | Named inputs the recipe needs | Metadata only |
| `prompt_intent` | string | Fragment appended to image/video prompts | Via `shot_direction` |
| `audio_intent` | string | Bed/cue description | Prompt only; timed playback NEEDS_RENDERER_WORK |
| `compatibility` | 'native' | 'prompt-only' | 'needs-renderer-work' | Honest capability flag | Yes |
| `style_affinity` | string[] | Which of the 6 styles it fits | Scorer input |
| `scene_kinds` | string[] | Which detected scene kinds it fits | Scorer input |
| `license` | string | Slot source rule (generated/royalty-free/PD) | Metadata only |

## 3. Scorer contract (verified — `source-templates.cjs:699–739`)

New families plug into the existing scorer unchanged:
- `jitter = hash(id) % 10`; keyword tag `+10`; scene-kind family `+14`; mood look `+6` / motion `+5`; style preset `+8` or `-1e9` veto; favorites `+25`; strength `±10`; short-scene flashy `-30`; wordy-graphic `-12`.
- Style presets: `documentary` (veto-only), `clean`, `vintage`, `cinematic`, `data`, `paper` (hard locks). New families must supply preset-compatible bases or be excluded by the lock, exactly like source families.
- **Variation fix (BUG-1500):** the source `pickForScene` discards `seed`. The fix belongs in `src/engine/shotTemplateEngine.js` wrapper: after the source pick, a seed-derived rotation selects among the top-N scored candidates, with a per-channel cooldown key. The vendored source module is not edited.

## 4. Renderer contract (verified — `ffmpegRenderer.js`)

- Motion: 18 modes; 78 source motion bases mapped in `motion-profiles.js`. New visual families must reuse these modes; anything else → `needs-renderer-work`.
- Audio: exactly one global music bed — looped, volume, fade in/out, ducked under voice via `sidechaincompress` (`finalizeAudio`, 798–835). No per-scene cue playback exists. SOUND_DESIGN maps to prompt intent + this bed. SFX_CUES timed playback is NEEDS_RENDERER_WORK.
- Compositing: layouts/titles/text/graphics are applied through AI prompts, not ffmpeg overlays. New visual families are prompt recipes unless a pre-composed asset slot is supplied.

## 5. UI contract (verified — `template-bridge-entry.tsx`, `TemplateGallery.tsx`)

- Tabs are `Object.keys(TEMPLATES)` + `CATEGORY_LABEL`. Adding families requires extending both in the compiled gallery source; a hard-coded tab list does not exist to edit.
- Mount options: `initial`, `onPick`, `onCategory`, `onFavorites`. An `onCategory` add needs no UI change if categories are data-driven.
- Preview canvas is the React `TemplateGallery` with a sample still; previews are CSS/transition-based, not media files.
- Hidden payload fields already exist: `template-favorites-input`, `template-style-input`, `template-strength-input`.

## 6. Compatibility and migration

- Old projects store template IDs in `template_ids` and text in `shot_direction`. New families only add IDs; old IDs resolve unchanged through the source module.
- No DB schema change is required for the sidecar if it is authored as a JS module (not persisted rows). If per-channel cooldown state must persist, it goes in the channel record alongside `channel.prompts`, not `state.settings.prompts` (confirmed dead).

## 7. Open architecture decision (needs user approval before Phase 6)

Two ways to add families to the compiled React gallery:
1. Extend the source `TEMPLATES` + `CATEGORY_LABEL` and rebuild the bundle (changes the 1,348 base source copy; count assertion must move to 1,468).
2. Ship new families as a VidPulse-owned overlay surfaced in both UI mounts, leaving the exact 1,348 source catalogue byte-for-byte unchanged.

Recommendation: option 2, to honour "preserve existing templates" and keep the exact source copy intact. Confirmation is required because it affects the gallery's data source.
