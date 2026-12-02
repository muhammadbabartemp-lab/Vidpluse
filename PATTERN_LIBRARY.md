# Pattern library

Status: Phase 2 derived from `docs/reference/36s-documentary-intro-breakdown.md`. Every pattern below is a **slot/rule** description, not baked media. Footage, images, music and SFX must come from public-domain, licensed, generated or royalty-free sources. Retention effects are hypotheses until measured in Phase 10.

## 1. Archival cold open with period audio

- Retention job: signal “this is real history” immediately and earn the first 3 seconds with texture, not exposition.
- Timing: 0:00–0:03.
- Recipe: archival clip slot (worker, notebook, equipment); slow push-in or natural handheld; desaturated warm grade, grain, vignette; projector/tape-crackle bed + low drone; narrow AM-radio EQ on any period speech.
- Scene kinds: historical cold open, disaster, wartime, science breakthrough.
- Slots: `archival_clip`, `period_audio`, `grain_vignette`, `drone_bed`.

## 2. Impact cut with sub-bass boom and camera shake

- Retention job: hard attention reset at a semantic peak; marks “the stakes just changed”.
- Timing: cut at 0:02.5 in reference, synced to the word “discovery”.
- Recipe: hard cut; 2–4 frame subtle camera shake; sub-bass hit with dark echo tail; impact pulse on scale/position; optional dust burst.
- Scene kinds: explosion, reveal, verdict, breakthrough, failure.
- Slots: `impact_sfx`, `shake_amount`, `echo_tail`, `sync_word`.

## 3. Quote card with attribution

- Retention job: gives the viewer a memorable line and a credibility anchor.
- Timing: 0:02.5–0:03.
- Recipe: white serif quote animating in lower-left; smaller tracked all-caps attribution line with name and exact date; hold just long enough to read; no baked copyrighted image.
- Scene kinds: quote, testimony, primary source, document reveal.
- Slots: `quote_text`, `attribution`, `date`, `serif_style`, `read_time`.

## 4. Place/date anchor

- Retention job: removes viewer confusion (“where and when are we?”) and sets up the story’s stakes.
- Timing: 0:04–0:06 in reference, carried by narrator and wide establishing shot.
- Recipe: wide archival or map shot; slow Ken Burns push; on-screen DATE + PLACE tag; soft wind/transition whoosh; underscore replaces drone.
- Scene kinds: exposition, location change, historical setup.
- Slots: `place`, `date`, `establishing_shot`, `anchor_typography`.

## 5. Time-compression graphic

- Retention job: makes elapsed time visible and accelerates narrative momentum.
- Timing: 0:06–0:09.
- Recipe: vintage calendar or clock slot; rapid page flips; land on target month; hand-drawn red marker arc; page-flip and marker-stroke SFX; floating dust over dark charcoal.
- Scene kinds: preparation, countdown, timeline, months/years passing.
- Slots: `start_date`, `end_date`, `calendar_skin`, `marker_color`, `flip_sfx`.

## 6. Hand-drawn red marker highlight

- Retention job: directs the eye to the single fact that matters.
- Timing: after a target label appears, e.g. 0:08–0:09.
- Recipe: textured vector ink stroke; drawn-on animation 0.4–0.8s; felt-tip stroke SFX; saturation limited to one accent colour.
- Scene kinds: document, chart, headline, quote, name reveal.
- Slots: `highlight_target`, `stroke_color`, `stroke_duration`, `marker_sfx`.

## 7. Object hero shot

- Retention job: turns an abstract subject into a concrete, inspectable object.
- Timing: 0:12–0:13.
- Recipe: isolated object slot floating in dark void; slow orbital/lateral drift; rim light; depth haze; cold metallic riser/hum.
- Scene kinds: invention, device, artefact, evidence, machine.
- Slots: `object_asset`, `orbit_speed`, `rim_light`, `metallic_hum`.
- Renderer note: object orbit is MAPPABLE to existing camera modes if pre-rendered as an image/3D slot; true 3D object rendering is NEEDS_RENDERER_WORK.

## 8. Physical-world transition

- Retention job: keeps the viewer inside one continuous mental space while the topic changes.
- Timing: 0:14–0:15.
- Recipe: pull back from full-screen image to reveal it as a photo on a wall; fast eased whip-pan with horizontal motion blur to next surface (chalkboard/corkboard/map); muffled impact then whip-whoosh.
- Scene kinds: topic change, move from event to explanation, evidence board reveal.
- Slots: `from_surface`, `to_surface`, `whip_speed`, `motion_blur`, `whoosh_sfx`.

## 9. Numbered reveal sequence with open loop

- Retention job: creates a pattern the viewer wants to complete; the blacked-out next item is a deliberate open loop.
- Timing: 0:15–0:36; one item every 1.5–3s.
- Recipe: continuous 2.5D pan across board; portrait starts silhouette; illuminate; label with number, name, role; light-reveal pop/tick; deliberately leave next card black.
- Scene kinds: people, teams, suspects, ranking, lineup, chain of command.
- Slots: `portrait_slots[]`, `number_format`, `role_labels`, `reveal_order`, `open_loop_target`.

## 10. 2.5D set rig

- Retention job: sustained visual motion without cutting, reducing cognitive reset and maintaining a “detective desk” feeling.
- Timing: entire 0:15–0:36 sequence in reference.
- Recipe: one virtual camera moving across chalkboard, corkboard, desk or map table; Venetian-blind shadows; floating dust; consistent light direction; pan easing; small settle at each beat.
- Scene kinds: explanation, investigation, network of people, chronology.
- Slots: `set_type`, `camera_path`, `surface_texture`, `dust`, `light_direction`.
- Renderer note: if assets are pre-composed layers, MAPPABLE; native multi-layer parallax is NEEDS_RENDERER_WORK.

## 11. Sound layers

- Retention job: makes cuts and graphics feel intentional; supplies urgency under narration.
- Timing: continuous beds plus exact event hits.
- Recipe: projector whir / tape crackle (0–3s); AM-radio EQ on archival speech; tension riser into impact; desert wind; shutter click; paper flip; marker stroke; light-reveal tick; pan whoosh; sub-bass hit; whoosh on whip-pan.
- Scene kinds: all hook scenes; sparingly in body.
- Slots: `ambience_bed`, `eq_profile`, `riser`, `impact_hit`, `ui_tick`, `transition_whoosh`, `ducking_rule`.
- Copyright rule: SFX must be generated or royalty-free; no film audio stems.

## 12. Music arc under narration

- Retention job: builds forward motion without competing with information.
- Timing: dark drone 0–3s; pulsing underscore 0:04 onward; swell at reveals; pull back at exposition.
- Recipe: low synth/cello pulse, sparse dark piano, subtle rhythmic ticking; duck 6–10 dB under VO; remove high-frequency clutter in 2–5 kHz where narration lives.
- Scene kinds: documentary hook, suspense, investigation.
- Slots: `drone_bed`, `pulse_layer`, `tick_layer`, `ducking_db`, `energy_arc`.

## First 30 seconds beat sheet (hypothesis to test)

- 0–3s: archival cold open with period audio; one concrete image; impact cut and quote/attribution by 3s.
- 3–8s: clear promise + place/date anchor; narrator enters; wide establishing shot with slow push; music shifts from drone to pulse.
- 8–15s: time compression, one hand-drawn highlight, object hero shot, first physical-world transition; establish the question the video will answer.
- 15–30s: continuous 2.5D set rig with 3–5 numbered reveals; leave the next item dark as an open loop; land on a promise of what comes next.

Visual-change rhythm rule: in the hook, a new visual, camera move, graphic or sound event should occur at least every 1–2 seconds; no static shot longer than ~3 seconds. This is a starting hypothesis, not a proven threshold; tune by measuring 30-second retention.
