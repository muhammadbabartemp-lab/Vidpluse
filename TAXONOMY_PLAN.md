# Taxonomy plan — Phase 3 (ROUND 65)

Status: drafted from verified Phase 1 map + Phase 2 pattern library. No catalogue code changed yet. All counts are proposals to be confirmed after the architecture decision in Phase 4/5.

## Design rules (fixed by the user's brief)

1. Preserve all 1,348 existing IDs and their `base` values. New families are additive only.
2. Quality over quantity: propose ~120 new templates in 4 families, each with an explicit retention job. Reject any entry whose only purpose is "looks nice".
3. Every new entry uses the **real schema** `{ id, name, base, variant }` plus a parallel metadata record (see TEMPLATE_SPEC.md). No breaking schema change to the shipped catalogue.
4. No copyrighted media is baked in. Templates are slot/rule recipes; footage, images, music and SFX come from public-domain, licensed, generated or royalty-free sources.
5. Randomization + per-channel variation + cooldown are added at the VidPulse engine wrapper (BUG-1500), not by mutating the exact source scorer.
6. Timed SFX cue playback is `NEEDS_RENDERER_WORK`; the family ships now as prompt/audio-intent + cue slots.
7. Retention outcomes are hypotheses until measured (Phase 10). Nothing here claims an improvement.

## Proposed families

### HOOK_PACKS — 12 bases x 3 variants = 36
First 0–30 s opening recipes derived from the 36-second reference. Bases: `archival_cold_open`, `impact_cut`, `quote_card`, `place_anchor`, `date_anchor`, `time_compression`, `marker_highlight`, `object_hero`, `world_transition`, `numbered_reveal`, `open_loop`, `promise_card`. Variants: Minimal / Standard / Max (pacing + density, mirroring the source `variant` axis). Retention jobs: earn first 3 s with texture, reset attention at a semantic peak, give a credibility anchor, remove "where/when" confusion, make elapsed time visible, direct the eye, make the subject concrete, keep one mental space across a topic change, create a completion pattern, leave an unanswered question, state the payoff.

### RETENTION_DEVICES — 10 bases x 3 variants = 30
Reusable devices for the body that reopen attention loops. Bases: `open_loop`, `pattern_interrupt`, `progress_cue`, `stake_escalation`, `cliffhanger_card`, `question_loop`, `countdown`, `scoreboard`, `before_after`, `puzzle_piece`. Retention jobs: create an unanswered question, break a monotony run, show "how far / how much left", raise stakes at a beat, end a segment on a gap, keep the viewer asking, impose a deadline, make accumulation visible, force a comparison, withhold one piece of the picture.

### SOUND_DESIGN — 10 bases x 3 variants = 30
Audio beds and arcs as rule templates. These map to **prompt intent** (so generated footage/search terms carry the sonic mood) and to the existing single global music bed (loop/volume/duck/fade). They do **not** claim per-cue playback. Bases: `period_audio`, `drone_bed`, `tension_riser`, `impact_boom`, `whoosh_transition`, `marker_stroke`, `ui_tick`, `heartbeat_pulse`, `ducking_rule`, `music_arc`. Retention jobs: signal "real history" via period texture, sustain unease, build to a hit, punctuate a reveal, bind a transition, emphasize a highlight, make an on-screen event feel intentional, mirror anxiety, keep narration intelligible, carry forward motion under information.

### SFX_CUES — 12 bases x 2 variants = 24
Exact-offset cue slots. Shipped as metadata + prompt/audio intent now; actual timed playback is `NEEDS_RENDERER_WORK`. Bases: `sub_bass_hit`, `tape_crackle`, `projector_whir`, `shutter_click`, `page_flip`, `light_reveal_tick`, `pan_whoosh`, `dust_settle`, `glass_break`, `metal_creak`, `radio_static`, `silence_cut`. Variants: Soft / Hard (intensity). Each record carries `offset_rule` (e.g. `sync_word`, `at_cut`, `after_settle`) and `ducking_rule`.

## Expansion gaps and priorities

- **P0 (this batch):** HOOK_PACKS + RETENTION_DEVICES — directly target the first 30 s, no renderer dependency for the visual/prompt half.
- **P1 (this batch):** SOUND_DESIGN — prompt + global-bed mapping, no renderer dependency.
- **P2 (this batch, flagged):** SFX_CUES — metadata only until renderer work is approved.
- **Deferred:** true 2.5D multi-layer parallax, native 3D object orbit, per-cue audio mixing — all NEEDS_RENDERER_WORK, require approval before starting.

## Existing-family duplication finding

`transition` has 285 IDs but 280 unique display names; 5 `Zoom Through · {Snap,Quick,Classic,Smooth,Dreamy}` names occur twice (one set from `transBases`, one from `CUTS`). IDs are unique and stable. **No rename will be made without explicit user approval** (per the "ask before renaming" rule); recorded here as a known cosmetic finding.

## Target counts (proposal, to confirm)

| Family | Bases | Variants | Total |
|---|---:|---:|---:|
| HOOK_PACKS | 12 | 3 | 36 |
| RETENTION_DEVICES | 10 | 3 | 30 |
| SOUND_DESIGN | 10 | 3 | 30 |
| SFX_CUES | 12 | 2 | 24 |
| **New total** | **44** | — | **120** |
| Existing (unchanged) | — | — | 1,348 |
| **Combined after approval** | — | — | **1,468** |
