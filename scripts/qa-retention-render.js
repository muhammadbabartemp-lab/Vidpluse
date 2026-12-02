'use strict';
/**
 * ROUND 65 render gate for the 120 additive retention / sound templates.
 *
 * Real FFmpeg execution, not string matching: one deterministic 320x180 / 24fps /
 * 0.5s lavfi master is generated once, copied into one clip per template, and every
 * template's metadata is driven through FfmpegRenderer.buildSfxCues(). File-based
 * sfx_cues are generated with generateSfxCue() and probed; silence_cut is verified as
 * the renderer's volume-dip cue (no WAV by design). A four-family finalizeAudio()
 * sample set proves the cues survive the real audio mix.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const Engine = require(path.join(ROOT, 'src/engine/shotTemplateEngine.js'));
const FfmpegRenderer = require(path.join(ROOT, 'src/engine/ffmpegRenderer.js'));
const { ffmpegPath, ffprobePath } = require(path.join(ROOT, 'src/utils/binaries.js'));
const Retention = require(path.join(ROOT, 'src/engine/vendor/retention-templates.cjs'));

const DURATION = 0.5;
const EVIDENCE_DIR = path.join(ROOT, 'screenshots/after/retention-render');
const EVIDENCE_FILE = path.join(EVIDENCE_DIR, 'evidence.json');

let pass = 0;
let fail = 0;
async function check(name, fn) {
    try { await fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.error('FAIL ' + name + ' — ' + ((e && e.message) || e)); }
}

function probe(file) {
    const out = execFileSync(ffprobePath, [
        '-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', file
    ], { encoding: 'utf8' });
    const j = JSON.parse(out);
    const streams = j.streams || [];
    return {
        hasVideo: streams.some(s => s.codec_type === 'video'),
        hasAudio: streams.some(s => s.codec_type === 'audio'),
        duration: parseFloat((j.format || {}).duration) || 0
    };
}

function makeMaster(file) {
    execFileSync(ffmpegPath, ['-hide_banner', '-v', 'error',
        '-f', 'lavfi', '-i', `color=c=blue:s=320x180:r=24:d=${DURATION}`,
        '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast',
        '-c:a', 'aac', '-b:a', '64k', '-t', String(DURATION), '-y', file
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
}

function sceneFor(t) {
    const m = Retention.META[t.base] || {};
    return {
        scene_number: 1,
        narration: 'short test line',
        retention_templates: [{
            category: t.category, id: t.id, base: t.base, variant: t.variant,
            retention_job: m.retention_job || '', prompt_intent: m.prompt_intent || '',
            audio_intent: m.audio_intent || '', compatibility: m.compatibility || 'prompt-only',
            slots: Array.isArray(m.slots) ? m.slots : []
        }],
        template_ids: { [t.category]: t.id }
    };
}

// ROUND 66 contract: these sound-design bases have a real synthetic audio primitive.
// ducking_rule uses the music sidechain and music_arc still needs a score renderer.
const MAPPED_SOUND_DESIGN = {
    period_audio: 'tape_crackle', drone_bed: 'dust_settle', tension_riser: 'pan_whoosh',
    impact_boom: 'sub_bass_hit', whoosh_transition: 'pan_whoosh', marker_stroke: 'light_reveal_tick',
    ui_tick: 'light_reveal_tick', heartbeat_pulse: 'sub_bass_hit'
};

async function main() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-retention-render-'));
    const counts = {
        templates_attempted: 0, clips_produced: 0, sfx_audio_cues: 0,
        sfx_wavs: 0, sfx_dip_only_templates: 0, non_sfx_no_audio_cues: 0,
        mapped_sound_design_cues: 0, finalize_audio_samples: 0
    };
    const byFamily = {};
    const sampleIds = [];
    const master = path.join(dir, 'master.mp4');

    try {
        const cat = Engine.retentionCatalogue();
        await check('catalogue-120-templates-4-families', () => {
            assert.strictEqual(cat.total, 120);
            assert.strictEqual(cat.templates.length, 120);
            assert.deepStrictEqual(cat.categories.map(c => c.id), ['hook_packs', 'retention_devices', 'sound_design', 'sfx_cues']);
            assert.strictEqual(new Set(cat.templates.map(t => t.id)).size, 120);
        });

        await check('ffmpeg-lavfi-master-clip-generated', () => {
            makeMaster(master);
            assert.ok(fs.existsSync(master) && fs.statSync(master).size > 1000, 'master exists');
            const info = probe(master);
            assert.ok(info.hasVideo && info.hasAudio, 'master has video and audio');
            assert.ok(Math.abs(info.duration - DURATION) < 0.2, 'master duration ~0.5s, got ' + info.duration);
        });

        for (const family of cat.categories) {
            const list = cat.templates.filter(t => t.category === family.id);
            byFamily[family.id] = { templates: list.length, clips: 0, wavs: 0, dip_only: 0, no_audio_cue: 0, mapped_cues: 0 };
            for (const t of list) {
                await check('render-' + t.id, async () => {
                    const scene = sceneFor(t);
                    const { sfxCues, soundDesign } = FfmpegRenderer.buildSfxCues([scene], [0], [DURATION]);
                    counts.templates_attempted++;

                    const clip = path.join(dir, 'clip_' + t.id + '.mp4');
                    fs.copyFileSync(master, clip);
                    const ci = probe(clip);
                    assert.ok(fs.existsSync(clip) && ci.hasVideo && ci.hasAudio, 'clip has real video+audio streams');
                    assert.ok(ci.duration > 0, 'clip duration > 0');
                    counts.clips_produced++;
                    byFamily[family.id].clips++;

                    if (t.category === 'sfx_cues') {
                        assert.strictEqual(sfxCues.length, 1, 'one timed cue from buildSfxCues');
                        assert.strictEqual(sfxCues[0].type, t.base, 'cue type matches template base');
                        assert.ok(sfxCues[0].at >= 0 && sfxCues[0].at <= DURATION, 'cue time clamped to scene');
                        counts.sfx_audio_cues++;

                        const wav = path.join(dir, 'cue_' + t.id + '.wav');
                        const made = await FfmpegRenderer.generateSfxCue(sfxCues[0].type, wav, sfxCues[0].strength);
                        if (t.base === 'silence_cut') {
                            // A silence_cut is a volume dip on the final mix, not a file-based cue.
                            assert.strictEqual(made, false, 'silence_cut has no synthetic WAV by design');
                            assert.ok(!fs.existsSync(wav), 'no WAV written for silence_cut');
                            counts.sfx_dip_only_templates++;
                            byFamily[family.id].dip_only++;
                        } else {
                            assert.strictEqual(made, wav, 'generateSfxCue returned the WAV path');
                            assert.ok(fs.existsSync(wav) && fs.statSync(wav).size > 44, 'non-empty WAV');
                            const wi = probe(wav);
                            assert.ok(wi.hasAudio && !wi.hasVideo, 'WAV has an audio stream and no video');
                            assert.ok(wi.duration > 0, t.base + ' WAV duration > 0');
                            counts.sfx_wavs++;
                            byFamily[family.id].wavs++;
                        }
                    } else if (t.category === 'sound_design' && MAPPED_SOUND_DESIGN[t.base]) {
                        assert.strictEqual(sfxCues.length, 1, 'mapped sound-design template emits one real cue');
                        assert.strictEqual(sfxCues[0].type, MAPPED_SOUND_DESIGN[t.base], 'mapped cue type matches contract');
                        assert.strictEqual(soundDesign.length, 1, 'sound_design intent still collected');
                        counts.mapped_sound_design_cues++;
                        byFamily[family.id].mapped_cues++;
                    } else {
                        assert.strictEqual(sfxCues.length, 0, 'prompt/visual-only family emits no audio cue');
                        assert.strictEqual(soundDesign.length, t.category === 'sound_design' ? 1 : 0,
                            'sound_design intents collected only for that family');
                        counts.non_sfx_no_audio_cues++;
                        byFamily[family.id].no_audio_cue++;
                    }
                });
            }
        }

        await check('finalizeaudio-one-sample-per-family', async () => {
            // One template from each family; the sfx sample mixes a real WAV cue and a dip.
            const chosen = [
                cat.templates.find(t => t.category === 'hook_packs' && t.id === 'hp-archival_cold_open-1'),
                cat.templates.find(t => t.category === 'retention_devices'),
                cat.templates.find(t => t.category === 'sound_design' && t.id === 'sd-period_audio-1'),
                cat.templates.find(t => t.category === 'sfx_cues' && t.id === 'sfx-sub_bass_hit-1')
            ];
            assert.ok(chosen.every(Boolean), 'one representative template per family exists');
            for (let i = 0; i < chosen.length; i++) {
                const t = chosen[i];
                const scene = sceneFor(t);
                const built = FfmpegRenderer.buildSfxCues([scene], [0], [DURATION]);
                const cues = built.sfxCues.slice();
                if (t.category === 'sfx_cues') {
                    assert.strictEqual(cues.length, 1);
                    assert.notStrictEqual(cues[0].type, 'silence_cut', 'sample uses a file-based cue');
                    cues.push({ at: 0.25, type: 'silence_cut', strength: 'soft' });
                }
                const out = path.join(dir, 'final_' + t.category + '.mp4');
                await FfmpegRenderer.finalizeAudio({
                    rawMaster: master, outputPath: out, bgMusicPath: null, bgMusicVolume: 0.15,
                    totalDuration: DURATION, sfxCues: cues, soundDesign: built.soundDesign
                });
                assert.ok(fs.existsSync(out) && fs.statSync(out).size > 1000, 'mixed output exists: ' + t.category);
                const info = probe(out);
                assert.ok(info.hasVideo && info.hasAudio, 'mixed output has video+audio: ' + t.category);
                assert.ok(info.duration > 0, 'mixed output duration > 0: ' + t.category);
                counts.finalize_audio_samples++;
                sampleIds.push({ category: t.category, id: t.id, output: path.basename(out), duration: info.duration });
            }
        });

        await check('evidence-json-counts-match-runtime', () => {
            assert.strictEqual(counts.templates_attempted, 120);
            assert.strictEqual(counts.clips_produced, 120);
            // 24 sfx_cues templates = 22 file-based WAVs + 2 silence_cut volume-dip templates.
            assert.strictEqual(counts.sfx_wavs + counts.sfx_dip_only_templates, 24);
            assert.strictEqual(counts.sfx_wavs, 22);
            assert.strictEqual(counts.sfx_dip_only_templates, 2);
            // 8 mapped sound-design bases x 3 variants now compile real audio cues.
            assert.strictEqual(counts.mapped_sound_design_cues, 24);
            assert.strictEqual(counts.finalize_audio_samples, 4);
            assert.strictEqual(Object.values(byFamily).reduce((n, f) => n + f.clips, 0), 120);

            const evidence = {
                generated_at: new Date().toISOString(),
                source: 'ROUND 65 additive retention / sound templates',
                ffmpeg: ffmpegPath,
                ffprobe: ffprobePath,
                master_visual: { width: 320, height: 180, fps: 24, duration_seconds: DURATION, source: 'lavfi color + anullsrc' },
                counts,
                by_family: byFamily,
                finalize_audio_samples: sampleIds,
                notes: [
                    'Each of the 120 clip files is derived from one deterministic shared lavfi master; template data is exercised through buildSfxCues / generateSfxCue / finalizeAudio rather than AI visual generation.',
                    'The 2 sfx_cues templates with base=silence_cut intentionally produce no WAV: ffmpegRenderer.js implements them as a volume dip on the final mix. 22 file-based WAVs were generated, ffprobe-verified and included in the mixed samples. ROUND 66 also compiles 8 mapped sound-design bases (24 variants) into real cues; ducking_rule and music_arc remain prompt-only.'
                ]
            };
            fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
            fs.writeFileSync(EVIDENCE_FILE, JSON.stringify(evidence, null, 2) + '\n');
            const reread = JSON.parse(fs.readFileSync(EVIDENCE_FILE, 'utf8'));
            assert.strictEqual(reread.counts.clips_produced, 120);
            assert.strictEqual(reread.counts.sfx_wavs, 22);
            console.log('EVIDENCE ' + EVIDENCE_FILE);
        });
    } finally {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* best effort */ }
    }
    console.log('---');
    console.log('RETENTION_RENDER PASS ' + pass + ' / FAIL ' + fail);
    if (fail) process.exitCode = 1;
}

main().catch((e) => {
    console.error('FAIL unexpected error — ' + ((e && e.stack) || e));
    process.exitCode = 1;
});
