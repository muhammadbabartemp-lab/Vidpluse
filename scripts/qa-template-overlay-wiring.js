'use strict';
/**
 * Static wiring gate for ROUND 66: source film looks and retention devices must
 * compile into FFmpeg filters, and sound-design templates must produce real cues.
 * No network, no Electron, no API keys.
 */
const path = require('path');
const FfmpegRenderer = require(path.join(__dirname, '..', 'src', 'engine', 'ffmpegRenderer'));

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

const dims = { width: 1920, height: 1080 };
const lookScene = {
    scene_number: 1,
    narration: 'The story begins in 1826, on a rooftop in France.',
    film_look: 'noir',
    template_ids: { shot_layouts: 'ly-minimal-0', film_looks: 'lk-noir-1' },
    retention_templates: [
        { category: 'hook_packs', base: 'date_anchor', id: 'hp-date_anchor-2' },
        { category: 'retention_devices', base: 'before_after', id: 'rd-before_after-2' }
    ]
};
const disabled = FfmpegRenderer.templateVisualFilter(lookScene, dims, false);
check('disabled-keeps-old-graph', disabled === '', JSON.stringify(disabled));

const filter = FfmpegRenderer.templateVisualFilter(lookScene, dims, true);
check('source-look-grade-compiled', filter.includes('eq=saturation=0') && filter.includes('vignette='), filter.slice(0, 80));
check('source-layout-frame-compiled', filter.includes('drawbox=x=23:y=23:'));
check('retention-accent-compiled', filter.includes('drawbox=x=77:y=54:w=230:h=9:color=0xE53935:t=fill'));
check('date-anchor-compiled', filter.includes("text='1826'"));
check('before-after-card-compiled', filter.includes("text='BEFORE / AFTER'"));
check('fonts-are-bundled-relative', filter.includes('fontfile=fonts/BarlowCondensed-800.ttf'));

const visualBases = [
    'archival_cold_open', 'impact_cut', 'quote_card', 'place_anchor', 'date_anchor',
    'time_compression', 'marker_highlight', 'object_hero', 'world_transition',
    'numbered_reveal', 'open_loop', 'promise_card', 'open_loop_device',
    'pattern_interrupt', 'progress_cue', 'stake_escalation', 'cliffhanger_card',
    'question_loop', 'countdown', 'scoreboard', 'before_after', 'puzzle_piece'
];
const missingLabels = visualBases.filter((base) => {
    const f = FfmpegRenderer.templateVisualFilter({
        scene_number: 3,
        narration: 'A plain scene.',
        retention_templates: [{ category: 'hook_packs', base, id: 'hp-test' }]
    }, dims, true);
    return !f.includes('drawtext=');
});
check('all-22-visual-bases-have-cards', missingLabels.length === 0, missingLabels.join(',') || '22/22');

const soundScene = {
    film_look: '',
    template_ids: {},
    retention_templates: [
        { category: 'sound_design', base: 'period_audio', audio_intent: 'tape bed', variant: 0 },
        { category: 'sound_design', base: 'impact_boom', audio_intent: 'impact', variant: 1 },
        { category: 'sfx_cues', base: 'pan_whoosh', audio_intent: 'whoosh', variant: 0 }
    ]
};
const cues = FfmpegRenderer.buildSfxCues([soundScene], [0], [4], true).sfxCues;
check('sound-design-has-real-cue', cues.some(c => c.type === 'tape_crackle'), JSON.stringify(cues));
check('impact-has-real-cue', cues.some(c => c.type === 'sub_bass_hit'));
check('sfx-cue-still-rendered', cues.some(c => c.type === 'pan_whoosh'));
check('hard-variant-preserved', cues.some(c => c.type === 'sub_bass_hit' && c.strength === 'hard'));
const offCues = FfmpegRenderer.buildSfxCues([soundScene], [0], [4], false).sfxCues;
check('overlay-off-is-audio-neutral', offCues.length === 0, String(offCues.length));

const many = Array.from({ length: 8 }, () => soundScene);
const capped = FfmpegRenderer.buildSfxCues(many, many.map((_, i) => i * 4), many.map(() => 4), true).sfxCues;
check('cue-count-capped-at-12', capped.length === 12, String(capped.length));

console.log('---');
console.log('TEMPLATE_OVERLAY_WIRING PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);
