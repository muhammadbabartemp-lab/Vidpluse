# Catalogue summary — verified 2026-12-02

Source: `src/engine/vendor/source-templates.cjs` and `src/app/assets/js/shot-templates.data.js`.

- Total: **1,348** template entries.
- **1,343** distinct display-name strings; transitions have 285 IDs but 280 unique names.
- Eight families:
  - Shot layouts: 370 entries, 74 bases
  - Map animations: 95 entries, 19 bases
  - Film looks: 145 entries, 29 bases
  - Camera motion: 118 entries, 78 bases
  - Titles: 60 entries, 12 bases
  - On-screen text: 120 entries, 15 bases
  - Transitions: 285 entries, 57 bases
  - Animated graphics: 155 entries, 31 bases
- Six style presets: `documentary`, `clean`, `vintage`, `cinematic`, `data`, `paper`.
  - Labels: Documentary, Clean Modern Documentary, Vintage / Archival, Cinematic Emotional, Data & Explainer, Paper Storytelling.
- Scorer inputs: keyword tags, scene kind, mood, style preset, pinned favorites, strength, scene length, wordiness.
- Style presets can hard-veto incompatible families (for example, documentary blocks flashy motion).
- Scorer output: one template ID per family per scene, stored as `template_ids` and summarized in `shot_direction`.
- Renderer: ffmpeg with 18 supported motion modes; all 78 source motion bases are mapped into those 18 modes.
- UI: Autopilot Saved-channel template stage and Create Video Visuals & Motion picker, live previews, pin-to-favorite.
- Known issue to fix: transition display names are not unique.

Example names:
- Layout: `Full Bleed · Teal`, `Title Over Footage · Navy`
- Map: `Map · Country Highlight · Teal`, `Map · Route Line · Gold`
- Look: `Natural · Subtle`, `Archive Film · Heavy`
- Motion: `Zoom In · Gentle`, `Crash Zoom · Fast`
- Title: `Cinema Serif · Rise`, `Wide Caps · Focus`
- Text: `Lower Caption · Typewriter`
- Transition: `Crossfade · Dreamy`, `Slide Left · Quick`
- Graphic: `Vignette Pulse · Accent`, `Film Grain · Primary`
