/**
 * VidPulse AI - Voice Studio: script -> one voiceover file (MP3) saved in Videos\VidPulse\Voiceovers,
 * named after the script's first words.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const config = require('../../config');
const binaries = require('../utils/binaries');
const VoiceEngine = require('./voiceEngine');

function ff(args) {
    return new Promise((resolve, reject) => execFile(binaries.ffmpegPath, args, { windowsHide: true, maxBuffer: 1024 * 1024 }, (e, so, se) => e ? reject(new Error(String(se || e.message).trim().split('\n').pop())) : resolve()));
}

/** Script -> chunks of whole sentences (~500 chars) so long scripts voice reliably */
function chunks(text) {
    let LS = null;
    try { LS = require('./languageSupport'); } catch (_) {}
    const sentences = LS && LS.splitSentences ? LS.splitSentences(text) : String(text).split(/(?<=[.!?۔؟।。！？])\s+/);
    const out = [];
    let cur = '';
    for (const s of sentences.map(x => String(x).trim()).filter(Boolean)) {
        if (cur && (cur + ' ' + s).length > 500) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
    }
    if (cur) out.push(cur);
    return out;
}

async function generate({ text, voiceId, lang = null, speed = 1 }, onProgress = () => {}) {
    const script = String(text || '').replace(/\r/g, '').trim();
    if (script.length < 2) throw new Error('Paste a script first.');
    if (!voiceId) throw new Error('Pick a voice first.');
    const parts = chunks(script);
    const workDir = path.join(config.paths.temp, `voice_${Date.now().toString(36)}`);
    fs.mkdirSync(workDir, { recursive: true });
    try {
        const scenes = parts.map((t, i) => ({ scene_number: i + 1, narration: t }));
        let done = 0;
        onProgress(2, `Recording 0 of ${scenes.length}...`);
        await VoiceEngine.synthesizeAll(scenes, {
            voiceId, workDir, speed: Number(speed) || 1, lang, language: lang,
            log: (m) => console.warn(`[Voice Studio] ${m}`),
            onScene: () => onProgress(2 + Math.round((++done / scenes.length) * 88), `Recording ${done} of ${scenes.length}...`)
        });
        const files = scenes.map(s => s.localAudioPath).filter(f => f && fs.existsSync(f));
        if (files.length !== scenes.length) throw new Error(`${scenes.length - files.length} part(s) could not be voiced. Try again or pick another voice.`);

        onProgress(93, 'Saving the audio file...');
        const outDir = path.join(config.paths.output, 'Voiceovers');
        fs.mkdirSync(outDir, { recursive: true });
        const base = (script.split(/\s+/).slice(0, 6).join(' ').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60)) || 'Voiceover';
        let outPath = path.join(outDir, `${base}.mp3`);
        for (let n = 2; fs.existsSync(outPath); n++) outPath = path.join(outDir, `${base} (${n}).mp3`);
        const list = path.join(workDir, 'list.txt');
        fs.writeFileSync(list, files.map(f => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
        await ff(['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c:a', 'libmp3lame', '-q:a', '2', outPath]);
        const duration = scenes.reduce((a, s) => a + (Number(s.duration) || 0), 0);
        onProgress(100, 'Done');
        return { path: outPath, name: path.basename(outPath), folder: outDir, duration };
    } finally {
        try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
    }
}

module.exports = { generate };
