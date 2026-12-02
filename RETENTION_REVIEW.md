# Retention review — ROUND 65

Status: Phase 8. This is a **design review against the supplied 36-second reference**, not a measurement of retention. No percentage lift is claimed.

## Reference quality bar

Source: `docs/reference/36s-documentary-intro-breakdown.md` and `PATTERN_LIBRARY.md`. The reference earns attention with an archival cold open, period audio, an impact cut at the semantic peak, quote/date/place anchors, a time-compression graphic, a red marker highlight, an object hero shot, a physical-world transition, a numbered reveal sequence with an open loop, a continuous 2.5D set rig, layered sound and a music arc. Visual change occurs roughly every 1–2 seconds.

## Family review (score 1–5 against the reference, 4 = ship threshold)

| Family | Retention job coverage | Reference fidelity | Wire status | Score | Decision |
|---|---|---|---|---:|---|
| HOOK_PACKS | 12 distinct first-30s jobs; each base maps to a reference beat | Strong on cold open, impact, anchors, reveal, open loop; calendar/object-hero/2.5D need compositing work | Engine + both UIs + prompts | 4 | Ship |
| RETENTION_DEVICES | Open loops, interrupts, progress, stakes, cliffhangers, countdown, scoreboard, before/after, puzzle piece | Covers the reference's completion pattern and withheld-item device | Engine + both UIs + prompts | 4 | Ship |
| SOUND_DESIGN | Period texture, drone, riser, impact, whoosh, marker, tick, heartbeat, ducking, music arc | Matches the reference's sound layers and music arc at intent level; beds implemented where ffmpeg can do it | Prompt intent + synthetic cue renderer | 4 | Ship |
| SFX_CUES | 12 named cues with offset rules and soft/hard intensity | Matches shutter, page flip, marker tick, pan whoosh, sub-bass, silence cut; texture cues are approximations | Real ffmpeg-generated cues mixed at scene offsets | 4 | Ship |

Nothing scored below 4, so no family was returned for rework. Items genuinely outside the renderer (native 3D object orbit, true multi-layer 2.5D parallax) are excluded from the score rather than claimed as shipped: they remain `NEEDS_RENDERER_WORK`.

## Honest limitations

- The reference is a single 36-second example, not an A/B test. Pattern fidelity is a design judgment.
- Synthetic ffmpeg cues approximate film sound; they are not period-accurate recordings and use no copyrighted media.
- Text-only prompt intent reaches image/video prompts; it does not guarantee the visual generator will render the exact device.
- Retention effects must be measured with the Phase 10 plan before any claim is made.
