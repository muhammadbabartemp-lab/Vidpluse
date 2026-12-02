# Catalogue changes — ROUND 65

## Phase 0
- Created `backups/template-catalogue-2026-12-02-pre-hookpacks.json` — full 1,348-entry catalogue snapshot with source-file SHA-256 hashes before any expansion.
- Saved reference copies under `docs/reference/`.
- No template ID, name, family, scorer, renderer or UI code was changed yet.

## Phase 1–4 (verification and design; no catalogue code changed)
- Finalized `TEMPLATE_SYSTEM_MAP.md` from direct code verification: exact schema, ID prefixes, scorer weights/vetoes, no cooldown, no per-scene SFX, prompt/channel wiring, data-driven gallery tabs.
- Confirmed 1,348 templates / 8 families, all IDs unique, 5 duplicate transition display names (IDs unique).
- Wrote `PATTERN_LIBRARY.md` (12 reference-derived patterns + first-30s beat sheet), `TAXONOMY_PLAN.md` (4 new families, 120 templates) and `TEMPLATE_SPEC.md` (real schema + additive sidecar).

## Phase 6 (additive overlay — source catalogue untouched)
- New source of truth: `scripts/retention-overlay.js` — 120 templates in 4 families (HOOK_PACKS 36, RETENTION_DEVICES 30, SOUND_DESIGN 30, SFX_CUES 24), each with a sidecar metadata record (retention job, slots, prompt/audio intent, compatibility, style affinity, scene kinds, license). No media baked in; all recipes are slot/rule descriptions.
- Generator `scripts/generate-retention-templates.js` emits deterministic copies:
  - `src/engine/vendor/retention-templates.cjs` (engine)
  - `src/app/assets/js/retention-templates.data.js` (browser `window.VPRetentionTemplates`)
- Engine `src/engine/shotTemplateEngine.js`: `retentionCatalogue()` and `pickRetention()` added; overlay is opt-in via `payload.retention_templates_enabled`. Source `catalogue()` still returns exactly 1,348/8. Seed now includes channel identity; top-4 seed rotation + a 2-scene per-family base cooldown provide per-channel variation. `template_ids`, `shot_direction` and new `retention_templates` / `retention_direction` fields carry the picks into prompts.
- Channel payload `src/engine/autopilotEngine.js`: `templateStylePayload()` adds `retention_templates_enabled` from `channel.template.retentionTemplatesEnabled`; `channels-update` already allows the `template` patch (picks stored in `channel.template.retentionPicks`).
- Create Video `src/app/assets/js/desktop-adapter.js`: sends `retention_templates_enabled` from `#retention-templates-enabled`.
- UI: `src/app/index.html` loads `retention-templates.data.js`, `retention-gallery.js` and scoped `retention-gallery.css`; adds the toggle and gallery host. `src/app/assets/js/retention-gallery.js` is a plain-DOM 4-family picker with compatibility badges. Mounted on Autopilot (`ap-home.js`, with `home-retention-template-pick` action persisting to the channel) and Create Video (`dashboard.js`, syncing `#retention-template-pick`).
- Existing 1,348 IDs, bases, names, scorer and gallery bundle are byte-for-byte unchanged.
