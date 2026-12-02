'use strict';
/**
 * ROUND 65 contract gate for rendered retention / sound-template SFX.
 * Static assertions plus real FFmpeg generation, probing and mixing - no string-only tests.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FfmpegRenderer = require(path.join(ROOT, 'src/engine/ffmpegRenderer.js'));
const { ffmpegPath, ffprobePath } = require(path.join(ROOT, 'src/utils/binaries.js'));
const SRC = fs.readFileSync(path.join(ROOT, 'src/engine/ffmpegRenderer.js'), 'utf8');

let pass = 0;
let fail = 0;
async function check(name, fn) {
    try { await fn(); pass++; console.log('PASS ' + name); }
    catch (e) { fail++; console.error('FAIL ' + name + ' — ' + e.message); }
}

function probe(file) {
    const out = execFileSync(ffprobePath, ['-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', file], { encoding: 'utf8' });
    const j = JSON.parse(out);
    return {
        hasAudio: (j.streams || []).some(s => s.codec_type === 'audio'),
        hasVideo: (j.streams || []).some(s => s.codec_type === 'video'),
        duration: parseFloat((j.format || {}).duration) || 0
    };
}

function makeSilentMaster(file, seconds) {
    execFileSync(ffmpegPath, ['-hide_banner', '-v', 'error',
        '-f', 'lavfi', '-i', `color=c=black:s=64x64:r=25:d=${seconds}`,
        '-f', 'lavfi', '-i', `anullsrc=r=44100:cl=stereo`,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k',
        '-t', String(seconds), '-y', file], { stdio: ['ignore', 'ignore', 'pipe'] });
}

async function main() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-retention-sfx-'));
    try {
        await check('static-finalizeaudio-accepts-cues', () => {
            const sig = SRC.match(/static\s+async\s+finalizeAudio\s*\(\{([^}]*)\}\)/);
            assert.ok(sig, 'finalizeAudio signature found');
            assert.ok(/\bsfxCues\b/.test(sig[1]), 'sfxCues parameter');
            assert.ok(/\bsoundDesign\b/.test(sig[1]), 'soundDesign parameter');
            assert.ok(/adelay=/.test(SRC), 'adelay used for cue offsets');
            assert.ok(/amix=inputs=/.test(SRC), 'amix used for cue mixing');
            assert.ok(/sidechaincompress/.test(SRC), 'existing music ducking preserved');
        });

        await check('static-cues-are-ffmpeg-synthetic-only', () => {
            const from = SRC.indexOf('const SFX_RECIPES');
            const to = SRC.indexOf('const SFX_TYPES');
            assert.ok(from > 0 && to > from, 'recipe table found');
            const block = SRC.slice(from, to);
            assert.ok(/aevalsrc/.test(block), 'aevalsrc source');
            assert.ok(/anoisesrc/.test(block), 'anoisesrc source');
            assert.ok(!/\.(mp3|wav|m4a|ogg|flac)\b/i.test(block), 'no external audio content files in cue recipes');
            assert.ok(/'-f',\s*'lavfi'/.test(SRC), 'lavfi input flag');
            assert.ok(/SFX_MAX_CUES\s*=\s*12/.test(SRC), '12-cue cap');
            for (const rule of ['at_cut', 'after_settle', 'continuous', 'sync_word']) {
                assert.ok(new RegExp('\\b' + rule + '\\b').test(SRC), 'offset rule ' + rule);
            }
        });

        await check('static-unknown-cue-type-is-skipped', () => {
            assert.ok(/not supported; skipped/.test(SRC), 'warning on unsupported type');
            assert.ok(/SFX generation failed/.test(SRC), 'generation failure is non-fatal');
            assert.ok(/SFX mix failed/.test(SRC), 'mix failure retries plain mix');
        });

        await check('scene-cue-propagation-and-cap', () => {
            const scenes = [
                { retention_templates: [
                    { category: 'sfx_cues', id: 'sfx-sub_bass_hit-0', base: 'sub_bass_hit', audio_intent: 'boom; offset: sync_word' },
                    { category: 'sound_design', audio_intent: 'tape crackle bed' }
                ] },
                { retention_templates: [
                    { category: 'sfx_cues', id: 'sfx-silence_cut-1', base: 'silence_cut', audio_intent: 'bed mutes; offset: at_cut' },
                    { category: 'sfx_cues', id: 'sfx-page_flip-0', base: 'page_flip', audio_intent: 'flip; offset: after_settle' }
                ] }
            ];
            const { sfxCues, soundDesign } = FfmpegRenderer.buildSfxCues(scenes, [0, 3], [3, 2]);
            assert.deepStrictEqual(sfxCues, [
                { at: 1.5, type: 'sub_bass_hit', strength: 'soft' },
                { at: 3, type: 'silence_cut', strength: 'hard' },
                { at: 3.25, type: 'page_flip', strength: 'soft' }
            ]);
            assert.deepStrictEqual(soundDesign, ['tape crackle bed']);
            const many = [0, 1, 2, 3, 4].map(() => ({ retention_templates: Array.from({ length: 6 }, (_, i) => ({
                category: 'sfx_cues', id: `sfx-sub_bass_hit-0-${i}`, base: 'sub_bass_hit', audio_intent: 'offset: at_cut'
            })) }));
            assert.strictEqual(FfmpegRenderer.buildSfxCues(many, [0, 1, 2, 3, 4], [1, 1, 1, 1, 1]).sfxCues.length, 12);
        });

        const cueFiles = [];
        await check('generate-and-probe-3-synthetic-cues', async () => {
            const types = ['sub_bass_hit', 'tape_crackle', 'projector_whir', 'shutter_click'];
            for (let i = 0; i < types.length; i++) {
                const file = path.join(dir, `cue_${types[i]}.wav`);
                const made = await FfmpegRenderer.generateSfxCue(types[i], file, i % 2 ? 'hard' : 'soft');
                assert.strictEqual(made, file, 'generated ' + types[i]);
                assert.ok(fs.existsSync(file) && fs.statSync(file).size > 44, 'non-empty WAV ' + types[i]);
                const info = probe(file);
                assert.ok(info.hasAudio, types[i] + ' has audio stream');
                assert.ok(info.duration > 0, types[i] + ' duration > 0');
                cueFiles.push(file);
            }
        });

        await check('unsupported-cue-type-is-never-fatal', async () => {
            const file = path.join(dir, 'bogus.wav');
            const made = await FfmpegRenderer.generateSfxCue('not_a_real_cue', file);
            assert.strictEqual(made, false);
            assert.ok(!fs.existsSync(file));
        });

        const master = path.join(dir, 'master.mp4');
        await check('finalizeaudio-mixes-two-cues-into-silent-master', async () => {
            makeSilentMaster(master, 3);
            const out = path.join(dir, 'mixed.mp4');
            await FfmpegRenderer.finalizeAudio({
                rawMaster: master, outputPath: out, bgMusicPath: null, bgMusicVolume: 0.15, totalDuration: 3,
                sfxCues: [
                    { at: 0.4, type: 'sub_bass_hit', strength: 'hard' },
                    { at: 1.6, type: 'pan_whoosh', strength: 'soft' }
                ],
                soundDesign: ['prompt-only bed intent']
            });
            assert.ok(fs.existsSync(out) && fs.statSync(out).size > 1000, 'output exists');
            const info = probe(out);
            assert.ok(info.hasVideo, 'video stream preserved');
            assert.ok(info.hasAudio, 'output has audio stream');
            assert.ok(Math.abs(info.duration - 3) < 0.15, 'duration close to 3s, got ' + info.duration);
            assert.ok(!fs.existsSync(path.join(dir, 'sfx_0_sub_bass_hit.wav')), 'temporary cue WAVs cleaned up');
        });

        await check('finalizeaudio-silence-cut-dip', async () => {
            const out = path.join(dir, 'dipped.mp4');
            await FfmpegRenderer.finalizeAudio({
                rawMaster: master, outputPath: out, bgMusicPath: null, bgMusicVolume: 0.15, totalDuration: 3,
                sfxCues: [{ at: 1.0, type: 'glass_break' }, { at: 2.0, type: 'silence_cut' }]
            });
            assert.ok(fs.existsSync(out) && fs.statSync(out).size > 1000, 'output exists');
            const info = probe(out);
            assert.ok(info.hasAudio, 'output has audio stream');
            assert.ok(Math.abs(info.duration - 3) < 0.15, 'duration close to 3s, got ' + info.duration);
        });

        await check('no-cues-path-unchanged', async () => {
            const out = path.join(dir, 'plain.mp4');
            await FfmpegRenderer.finalizeAudio({ rawMaster: master, outputPath: out, bgMusicPath: null, bgMusicVolume: 0.15, totalDuration: 3 });
            const info = probe(out);
            assert.ok(info.hasAudio && info.hasVideo, 'voice+video mix intact');
            assert.ok(Math.abs(info.duration - 3) < 0.15, 'duration close to 3s, got ' + info.duration);
        });
    } finally {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* best effort */ }
    }
    console.log('---');
    console.log(`RETENTION_SFX PASS ${pass} / FAIL ${fail}`);
    if (fail) process.exitCode = 1;
}

main().catch((e) => {
    console.error('FAIL unexpected error — ' + (e && e.stack || e));
    process.exitCode = 1;
});
