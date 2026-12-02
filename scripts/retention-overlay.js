'use strict';
/**
 * ROUND 65 additive template overlay.
 *
 * Source of truth for the four retention / sound template families. This module is
 * deliberately plain CommonJS with no dependencies so the same data can be:
 *   - required by the engine (compiled to vendor/retention-templates.cjs),
 *   - bundled into the React gallery bridge (scripts/template-bridge-entry.tsx),
 *   - emitted as a browser global (retention-templates.data.js).
 *
 * It does NOT modify the exact 1,348-entry videosprint source catalogue. Every
 * existing ID and base is preserved byte-for-byte. New IDs use hp-, rd-, sd- and
 * sfx- prefixes, which cannot collide with the source prefixes (ly-, lk-, m-,
 * t-, x-, tr-, g-). No media is baked in: every template is a slot/rule recipe.
 */

/** [base, display name, retention job, slots, prompt intent, audio intent, compatibility, styles, scene kinds] */
const HOOK_PACKS = [
  ['archival_cold_open', 'Archival Cold Open', 'Earn the first three seconds with texture, not exposition.', ['archival_clip', 'period_audio', 'grain_vignette', 'drone_bed'], 'authentic archival footage, slow push-in, desaturated warm grade, grain and vignette', 'projector whir and tape crackle bed under a low drone', 'native', ['vintage', 'documentary', 'paper'], ['historical', 'action']],
  ['impact_cut', 'Impact Cut', 'Hard attention reset at the semantic peak.', ['impact_sfx', 'shake_amount', 'echo_tail', 'sync_word'], 'hard cut on the spoken discovery word, two to four frames of subtle shake', 'sub-bass hit with a dark echo tail', 'native', ['cinematic', 'documentary', 'clean'], ['action', 'data']],
  ['quote_card', 'Quote Card Attribution', 'Give the viewer a memorable line and a credibility anchor.', ['quote_text', 'attribution', 'date', 'serif_style', 'read_time'], 'white serif quote lower-left with a tracked all-caps attribution and exact date', 'room tone under a single soft paper tick', 'native', ['vintage', 'documentary', 'paper'], ['interview', 'historical', 'emotional']],
  ['place_anchor', 'Place Anchor', 'Remove where-are-we confusion before narration develops.', ['place', 'establishing_shot', 'anchor_typography'], 'wide establishing shot with slow Ken Burns push and a DATE + PLACE tag', 'soft wind transition whoosh, underscore replaces drone', 'native', ['documentary', 'cinematic', 'clean'], ['historical', 'nature', 'map']],
  ['date_anchor', 'Date Anchor', 'Fix the timeline in the viewer\'s head with one clean tag.', ['date', 'anchor_typography', 'transition'], 'calendar date tag over a static period still, hold long enough to read', 'low tick as the tag lands', 'native', ['vintage', 'paper', 'documentary'], ['historical', 'data']],
  ['time_compression', 'Time Compression', 'Make elapsed time visible so the narrative accelerates.', ['start_date', 'end_date', 'calendar_skin', 'marker_color', 'flip_sfx'], 'vintage calendar or clock, rapid page flips landing on the target month, red marker arc', 'page-flip and marker-stroke cues over floating dust', 'needs-renderer-work', ['vintage', 'paper', 'documentary'], ['historical', 'data']],
  ['marker_highlight', 'Red Marker Highlight', 'Direct the eye to the single fact that matters.', ['highlight_target', 'stroke_color', 'stroke_duration', 'marker_sfx'], 'textured ink stroke drawn on in 0.4 to 0.8 seconds, one accent colour only', 'felt-tip stroke cue', 'native', ['paper', 'vintage', 'documentary'], ['data', 'historical', 'emotional']],
  ['object_hero', 'Object Hero Shot', 'Turn an abstract subject into a concrete, inspectable object.', ['object_asset', 'orbit_speed', 'rim_light', 'metallic_hum'], 'isolated object in a dark void with slow lateral drift, rim light and depth haze', 'cold metallic riser and hum', 'needs-renderer-work', ['cinematic', 'clean', 'data'], ['historical', 'data', 'emotional']],
  ['world_transition', 'Physical World Transition', 'Keep one mental space while the topic changes.', ['from_surface', 'to_surface', 'whip_speed', 'motion_blur', 'whoosh_sfx'], 'pull back from a full-screen image to a photo on a wall, fast eased whip-pan to the next surface', 'muffled impact then whip whoosh', 'native', ['vintage', 'paper', 'cinematic'], ['historical', 'comparison']],
  ['numbered_reveal', 'Numbered Reveal Sequence', 'Create a pattern the viewer wants to complete.', ['portrait_slots', 'number_format', 'role_labels', 'reveal_order', 'open_loop_target'], 'continuous 2.5D pan, silhouette portrait illuminates, label with number, name and role', 'light-reveal pop and tick at each card', 'needs-renderer-work', ['vintage', 'documentary', 'paper'], ['interview', 'historical', 'data']],
  ['open_loop', 'Open Loop Hook', 'Leave a deliberate unanswered question at the end of the hook.', ['question_text', 'withheld_item', 'promise_line'], 'final card darkens with one item withheld, promise line states what comes next', 'tension riser that does not resolve', 'native', ['cinematic', 'documentary', 'data'], ['interview', 'historical', 'data']],
  ['promise_card', 'Payoff Promise Card', 'State the payoff so the viewer knows why to stay.', ['promise_line', 'anchor_typography', 'hold_time'], 'single bold promise line over a low-contrast still, held just long enough to read', 'soft sub-layer under the narration', 'native', ['clean', 'documentary', 'cinematic'], ['data', 'interview', 'historical']]
];

const RETENTION_DEVICES = [
  ['open_loop_device', 'Open Loop Device', 'Reopen an unanswered question at a mid-video beat.', ['question_text', 'recall_anchor'], 'short on-screen question that recalls an earlier promise without answering it', 'unresolved tick under the line', 'native', ['documentary', 'cinematic', 'data'], ['interview', 'historical', 'data']],
  ['pattern_interrupt', 'Pattern Interrupt', 'Break a monotony run before attention drifts.', ['interrupt_type', 'sync_word', 'duration'], 'unexpected hard cut or scale jump on the narration beat, then settle', 'short impact or reverse whoosh', 'native', ['clean', 'cinematic', 'documentary'], ['action', 'data', 'interview']],
  ['progress_cue', 'Progress Cue', 'Show how far through the story the viewer is.', ['progress_type', 'current_step', 'total_steps'], 'thin progress line or step counter, updated at each section boundary', 'quiet UI tick on update', 'native', ['clean', 'data', 'documentary'], ['data', 'historical', 'comparison']],
  ['stake_escalation', 'Stake Escalation', 'Raise the cost of the question at a beat.', ['stake_line', 'scale_visual', 'hold_time'], 'visual scale jump or tightening frame with one escalated stake line', 'low pulse that rises into the line', 'native', ['cinematic', 'documentary'], ['action', 'historical', 'emotional']],
  ['cliffhanger_card', 'Cliffhanger Card', 'End a segment on a gap the viewer wants closed.', ['withheld_item', 'promise_line'], 'dark final card with one item withheld and a short next-beat promise', 'riser cut before resolution', 'native', ['cinematic', 'documentary', 'data'], ['interview', 'data', 'historical']],
  ['question_loop', 'Question Loop', 'Keep the viewer asking across several scenes.', ['question_text', 'answer_delay'], 'on-screen question early, answer visually withheld until a later beat', 'soft unresolved bed while the question is open', 'native', ['documentary', 'clean', 'data'], ['data', 'interview', 'historical']],
  ['countdown', 'Countdown Device', 'Impose a visible deadline on the narrative.', ['start_value', 'end_value', 'unit_label'], 'counting number or clock over the scene, stepping at each beat', 'metronomic tick that accelerates', 'native', ['data', 'cinematic', 'clean'], ['action', 'data', 'historical']],
  ['scoreboard', 'Scoreboard Device', 'Make accumulation visible across a list or argument.', ['labels', 'values', 'update_rule'], 'running tally or two-column scoreboard that updates as evidence lands', 'soft tick on each increment', 'native', ['data', 'clean', 'documentary'], ['data', 'comparison']],
  ['before_after', 'Before After Device', 'Force a comparison the viewer can resolve instantly.', ['before_label', 'after_label', 'split_rule'], 'clean split frame with before and after labels, reveal on the narration beat', 'short transition whoosh on reveal', 'native', ['clean', 'data', 'documentary'], ['comparison', 'data', 'historical']],
  ['puzzle_piece', 'Puzzle Piece Device', 'Withhold one piece so the picture feels incomplete.', ['missing_piece', 'assembled_count', 'total_count'], 'grid or board with one slot left empty until the payoff beat', 'quiet absence: bed drops out for one beat', 'native', ['data', 'documentary', 'paper'], ['data', 'historical', 'comparison']]
];

const SOUND_DESIGN = [
  ['period_audio', 'Period Audio Treatment', 'Signal real history through the sonic texture.', ['period_band', 'eq_profile'], 'archival texture appropriate to the period, narrow-band when it is speech', 'tape crackle and room tone with period-limited EQ', 'prompt-only', ['vintage', 'paper', 'documentary'], ['historical', 'interview']],
  ['drone_bed', 'Drone Bed', 'Sustain unease under an opening or reveal.', ['drone_root', 'energy_floor'], 'dark low-frequency bed under the first scenes, no high-frequency clutter', 'looped low drone, faded in', 'native', ['cinematic', 'documentary'], ['historical', 'action', 'mysterious']],
  ['tension_riser', 'Tension Riser', 'Build forward motion into a hit.', ['riser_length', 'target_beat'], 'forward-moving visual cadence that tightens toward the impact beat', 'rising filtered noise or pitch layer into the hit', 'needs-renderer-work', ['cinematic', 'documentary', 'data'], ['action', 'historical', 'data']],
  ['impact_boom', 'Impact Boom', 'Punctuate a reveal with physical weight.', ['impact_strength', 'echo_tail'], 'frame-level shake or scale pulse on the reveal', 'sub-bass boom with a short dark tail', 'needs-renderer-work', ['cinematic', 'documentary'], ['action', 'data', 'historical']],
  ['whoosh_transition', 'Whoosh Transition', 'Bind a visual transition to a sound event.', ['whip_speed', 'direction'], 'fast eased pan or wipe matching the whoosh direction', 'filtered noise sweep synchronized to the cut', 'needs-renderer-work', ['cinematic', 'clean', 'vintage'], ['comparison', 'historical', 'action']],
  ['marker_stroke', 'Marker Stroke Bed', 'Make a highlight feel intentional.', ['target_label', 'stroke_duration'], 'ink stroke drawn on the highlighted element', 'felt-tip stroke cue at the draw-on', 'needs-renderer-work', ['paper', 'vintage', 'documentary'], ['data', 'historical']],
  ['ui_tick', 'UI Tick Layer', 'Make on-screen events feel deliberate.', ['tick_target', 'tick_rate'], 'small on-screen state change at each tick', 'short clean click at the state change', 'needs-renderer-work', ['clean', 'data'], ['data', 'comparison']],
  ['heartbeat_pulse', 'Heartbeat Pulse', 'Mirror rising anxiety in the picture and sound.', ['pulse_rate', 'target_beat'], 'subtle scale pulse synchronized with the low beat', 'paired low thumps at the pulse rate', 'needs-renderer-work', ['cinematic', 'documentary'], ['action', 'emotional', 'mysterious']],
  ['ducking_rule', 'Narration Ducking Rule', 'Keep narration intelligible over sound layers.', ['ducking_db', 'release_time'], 'no visual change; applies to the audio bed only', 'sidechain duck 6 to 10 dB under voice with a short release', 'native', ['documentary', 'clean', 'cinematic'], ['interview', 'historical', 'data']],
  ['music_arc', 'Music Arc', 'Carry forward motion without competing with information.', ['energy_arc', 'swell_beat', 'pullback_beat'], 'visual cadence that matches the music energy: sparse at exposition, dense at reveals', 'dark drone to pulsing underscore to swell at reveals, pull back at exposition', 'native', ['cinematic', 'documentary', 'data'], ['historical', 'data', 'emotional']]
];

const SFX_CUES = [
  ['sub_bass_hit', 'Sub Bass Hit', 'Give an impact physical weight.', ['offset_rule', 'strength', 'echo_tail'], 'camera shake or scale pulse at the hit', 'low sine boom with a short tail; offset: sync_word', 'needs-renderer-work', ['cinematic', 'documentary'], ['action', 'data']],
  ['tape_crackle', 'Tape Crackle', 'Establish archival authenticity immediately.', ['offset_rule', 'density'], 'grain and film-gate texture over archival footage', 'low-level crackle bed; offset: at_cut', 'needs-renderer-work', ['vintage', 'paper'], ['historical']],
  ['projector_whir', 'Projector Whir', 'Place the viewer in a period screening room.', ['offset_rule', 'level'], 'projector flicker or gate weave on archival stills', 'steady mechanical whir; offset: at_cut', 'needs-renderer-work', ['vintage', 'paper'], ['historical']],
  ['shutter_click', 'Shutter Click', 'Mark a single captured evidence frame.', ['offset_rule', 'count'], 'brief freeze frame with a photo-border flash', 'short mechanical click; offset: sync_word', 'needs-renderer-work', ['vintage', 'documentary', 'paper'], ['historical', 'interview']],
  ['page_flip', 'Page Flip', 'Make elapsed time audible during compression.', ['offset_rule', 'rate'], 'rapid calendar or document page flips', 'paper flip cue per page; offset: at_cut', 'needs-renderer-work', ['vintage', 'paper'], ['historical', 'data']],
  ['light_reveal_tick', 'Light Reveal Tick', 'Punctuate each numbered reveal.', ['offset_rule', 'count'], 'silhouette illuminates and label appears', 'soft tick at the light reveal; offset: after_settle', 'needs-renderer-work', ['vintage', 'documentary', 'paper'], ['interview', 'historical']],
  ['pan_whoosh', 'Pan Whoosh', 'Sell a fast surface transition.', ['offset_rule', 'direction'], 'fast eased pan with horizontal motion blur', 'noise sweep matching the pan; offset: at_cut', 'needs-renderer-work', ['cinematic', 'vintage', 'clean'], ['comparison', 'historical']],
  ['dust_settle', 'Dust Settle', 'Give a set rig a physical room texture.', ['offset_rule', 'density'], 'floating dust over the set with consistent light direction', 'very low airy bed; offset: continuous', 'needs-renderer-work', ['vintage', 'paper', 'cinematic'], ['historical', 'interview']],
  ['glass_break', 'Glass Break', 'Reset attention at a hard turning point.', ['offset_rule', 'strength'], 'hard cut with a brief high-contrast flash', 'bright transient with a short decay; offset: sync_word', 'needs-renderer-work', ['cinematic', 'documentary'], ['action', 'historical']],
  ['metal_creak', 'Metal Creak', 'Add tension to an object or machine shot.', ['offset_rule', 'level'], 'slow object drift with rim light', 'low creak under the drift; offset: continuous', 'needs-renderer-work', ['cinematic', 'vintage'], ['historical', 'action']],
  ['radio_static', 'Radio Static', 'Signal a period broadcast or distant signal.', ['offset_rule', 'band'], 'period radio or monitor prop in frame', 'narrow-band static bed; offset: at_cut', 'needs-renderer-work', ['vintage', 'documentary'], ['historical', 'interview']],
  ['silence_cut', 'Silence Cut', 'Use absence as the attention reset.', ['offset_rule', 'duration'], 'single held frame or hard black', 'bed mutes for a short beat then returns; offset: sync_word', 'needs-renderer-work', ['cinematic', 'documentary', 'clean'], ['emotional', 'historical', 'action']]
];

const FAMILY_DEFS = [
  { id: 'hook_packs', label: 'Hook packs', prefix: 'hp', variants: ['Minimal', 'Standard', 'Max'], rows: HOOK_PACKS },
  { id: 'retention_devices', label: 'Retention devices', prefix: 'rd', variants: ['Minimal', 'Standard', 'Max'], rows: RETENTION_DEVICES },
  { id: 'sound_design', label: 'Sound design', prefix: 'sd', variants: ['Minimal', 'Standard', 'Max'], rows: SOUND_DESIGN },
  { id: 'sfx_cues', label: 'SFX cues', prefix: 'sfx', variants: ['Soft', 'Hard'], rows: SFX_CUES }
];

const CATEGORY_LABEL = {};
const FAMILIES = {};
const META = {};

for (const def of FAMILY_DEFS) {
  CATEGORY_LABEL[def.id] = def.label;
  FAMILIES[def.id] = [];
  for (const row of def.rows) {
    const [base, name, retentionJob, slots, promptIntent, audioIntent, compatibility, styles, sceneKinds] = row;
    META[base] = {
      family: def.id,
      retention_job: retentionJob,
      slots: slots.slice(),
      prompt_intent: promptIntent,
      audio_intent: audioIntent,
      compatibility,
      style_affinity: styles.slice(),
      scene_kinds: sceneKinds.slice(),
      license: 'slot-only: generated, public-domain or royalty-free sources; no baked media'
    };
    def.variants.forEach((variant, i) => {
      FAMILIES[def.id].push({
        id: `${def.prefix}-${base}-${i}`,
        name: `${name} · ${variant}`,
        base,
        variant: i,
        variant_label: variant
      });
    });
  }
}

const TOTAL = Object.values(FAMILIES).reduce((n, list) => n + list.length, 0);

module.exports = { FAMILIES, CATEGORY_LABEL, META, TOTAL, FAMILY_DEFS };
