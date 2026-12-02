/**
 * VidPulse AI Desktop - Speech-to-Text & Acoustic Alignment Bridge
 * Uses the bundled whisper.cpp CLI for word-level timestamps, falling back to
 * proportional word-count pacing when transcription is unavailable.
 */

const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const binaries = require('../utils/binaries');
let LS = null;
try { LS = require('./languageSupport'); } catch (e) { LS = null; }

// Whisper emits these for silence / non-speech; they are not narration words
const NON_SPEECH = /^\s*[\[(].*[\])]\s*$/;

function pipelineStopped() {
    const err = new Error('STOPPED');
    err.code = 'STOPPED';
    return err;
}

class SttAligner {
    /**
     * Align or split master voiceover audio into scenes with word timestamps
     * @param {string} audioPath - Path to master audio file
     * @param {Array} scenes - Scene objects with narration text; if empty, scenes are built from the transcript
     * @param {string} projectDir - Destination folder for split scene audios
     * @param {Function} onProgress - Optional (percent 0-100, message) callback for transcription
     * @param {Function} planScenes - Optional async (transcriptText) => scenes: plans scenes, search terms and
     *   image prompts from the transcript when no scenes were given (falls back to sentence scenes)
     * @returns {Promise<Array>} Scenes with localAudioPath, duration and wordTimestamps
     */
    static async alignAndSplitAudio(audioPath, scenes, projectDir, onProgress = null, planScenes = null, { lang = null, language = null, shouldAbort = null } = {}) {
        if (!fs.existsSync(audioPath)) {
            throw new Error(`Master audio file not found: ${audioPath}`);
        }

        const totalDuration = SttAligner.probeDuration(audioPath);

        let words = [];
        let whisperProblem = '';
        // Fast path: Groq Whisper when a saved key is configured. Any failure
        // (or abort) falls through to bundled whisper.cpp exactly as before.
        const groqResult = await SttAligner.groqWords(audioPath, SttAligner.langFor(lang || language, scenes), onProgress, shouldAbort);
        if (groqResult && groqResult.length) {
            words = groqResult;
        } else if (binaries.isWhisperAvailable()) {
            const whisperLang = SttAligner.langFor(lang || language, scenes);
            try {
                words = await SttAligner.transcribeWords(audioPath, projectDir, onProgress, { lang: whisperLang });
            } catch (err) {
                if (err && (err.code === 'STOPPED' || err.code === 'HALTED')) throw err;
                whisperProblem = err.message;
                console.warn('[SttAligner] whisper.cpp transcription failed:', err.message);
            }
            // Second try with plain settings (no DTW timing, language auto): DTW can fail on some PCs
            // or very long files, and a wrong language guess can come back empty
            if (words.length === 0) {
                try {
                    if (onProgress) onProgress(0, 'Transcribing voiceover again with safe settings...');
                    words = await SttAligner.transcribeWords(audioPath, projectDir, onProgress, { lang: 'auto', safe: true });
                    if (words.length) whisperProblem = '';
                } catch (err) {
                    if (err && (err.code === 'STOPPED' || err.code === 'HALTED')) throw err;
                    whisperProblem = whisperProblem || err.message;
                    console.warn('[SttAligner] whisper.cpp safe retry failed:', err.message);
                }
            }
            if (words.length === 0 && !whisperProblem) whisperProblem = 'no speech was recognised in the file';
        } else {
            whisperProblem = 'the speech recogniser is missing from this installation';
            console.warn('[SttAligner] whisper.cpp not bundled, using proportional pacing');
        }

        if (!scenes || scenes.length === 0) {
            if (words.length === 0) {
                const reason = String(whisperProblem || '').split('\n')[0].slice(0, 180);
                throw new Error(`Could not transcribe the uploaded audio${reason ? ` (${reason})` : ''}. Please paste the script text for this voiceover, or try an MP3/WAV file.`);
            }
            // The transcript is the script: the AI plans scenes from it, then the audio is cut to match
            if (planScenes) {
                try {
                    const planned = await planScenes(words.map(w => w.word).join(' ').replace(/\s+/g, ' ').trim());
                    if (Array.isArray(planned) && planned.length) scenes = planned;
                } catch (err) {
                    console.warn('[SttAligner] AI planning of the transcript failed, using sentence scenes:', err.message);
                }
            }
            if (!scenes || scenes.length === 0) scenes = SttAligner.buildScenesFromWords(words);
        }

        const cuts = words.length > 0
            ? SttAligner.cutPointsFromWords(scenes, words, totalDuration)
            : SttAligner.cutPointsProportional(scenes, totalDuration);

        for (let i = 0; i < scenes.length; i++) {
            const scene = scenes[i];
            const start = cuts[i];
            const end = cuts[i + 1];
            const sceneDur = Math.max(0.5, end - start);
            const sceneAudioPath = path.join(projectDir, `scene_audio_${i + 1}.mp3`);

            scene.duration = sceneDur;
            scene.audio_duration = sceneDur;
            scene.wordTimesSource = words.length ? 'whisper' : null;
            scene.wordTimestamps = words
                .filter(w => w.start >= start && w.start < end)
                .map(w => ({
                    word: w.word,
                    offsetMs: Math.round((w.start - start) * 1000),
                    durationMs: Math.max(50, Math.round((w.end - w.start) * 1000))
                }));

            if (totalDuration > 0) {
                try {
                    execFileSync(binaries.ffmpegPath, [
                        '-y', '-v', 'error',
                        '-ss', start.toFixed(3), '-t', sceneDur.toFixed(3), '-i', audioPath,
                        '-c:a', 'libmp3lame', '-q:a', '2', sceneAudioPath
                    ], { stdio: 'ignore', windowsHide: true, timeout: 120000 });
                    scene.localAudioPath = sceneAudioPath;
                } catch (e) {
                    console.warn(`[SttAligner] Audio slice failed for scene ${i + 1}:`, e.message);
                    scene.localAudioPath = null;
                }
            }
        }

        return scenes;
    }

    /** Sources whose stored word timestamps may be used by the renderer/editor. */
    static isTrustedWordSource(source) {
        return source === 'tts' || source === 'whisper' || source === 'text';
    }

    static hasWordTimes(scene) {
        return !!scene && SttAligner.isTrustedWordSource(scene.wordTimesSource)
            && Array.isArray(scene.wordTimestamps) && scene.wordTimestamps.length > 0;
    }

    static audioFingerprint(audioPath) {
        try {
            const stat = fs.statSync(audioPath);
            return `${path.basename(audioPath)}:${stat.size}:${Math.round(stat.mtimeMs)}`;
        } catch (e) {
            return String(audioPath || '');
        }
    }

    /** One scene's share of the caption-cache identity. */
    static sceneCaptionSignature(scene, lang) {
        return JSON.stringify([
            String(scene && scene.scene_number || ''),
            String((scene && (scene.narration || scene.text)) || '').replace(/\s+/g, ' ').trim(),
            Math.round((Number(scene && (scene.audio_duration || scene.duration)) || 0) * 1000),
            String((scene && scene.voiceEngine) || ''),
            SttAligner.audioFingerprint(scene && scene.localAudioPath)
        ]);
    }

    /** Cache identity: the ordered scene list, measured durations, audio files and language. */
    static captionSignature(scenes, lang) {
        const payload = (Array.isArray(scenes) ? scenes : [])
            .map(s => SttAligner.sceneCaptionSignature(s, lang));
        return crypto.createHash('sha256')
            .update(JSON.stringify({ version: 2, lang: lang || 'auto', scenes: payload }))
            .digest('hex').slice(0, 24);
    }

    static captionCachePath(projectDir, sig) {
        return path.join(projectDir, `caption_words_${sig}.json`);
    }

    static loadCaptionCache(projectDir, sig, count, lang) {
        try {
            const file = SttAligner.captionCachePath(projectDir, sig);
            if (!fs.existsSync(file)) return null;
            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (!data || data.version !== 2 || data.sig !== sig || data.lang !== (lang || 'auto')) return null;
            if (!Array.isArray(data.scenes) || data.scenes.length !== count) return null;
            return data;
        } catch (e) {
            return null;
        }
    }

    static saveCaptionCache(projectDir, sig, lang, source, engine, perScene) {
        try {
            const payload = {
                version: 2,
                sig,
                lang: lang || 'auto',
                source,
                engine,
                savedAt: new Date().toISOString(),
                scenes: perScene.map((words) => Array.isArray(words) ? words : [])
            };
            fs.writeFileSync(SttAligner.captionCachePath(projectDir, sig), JSON.stringify(payload), 'utf8');
        } catch (e) {
            console.warn('[SttAligner] Could not save caption cache:', e.message);
        }
    }

    static groqUsable() {
        if (!SttAligner.groqApiKey()) return false;
        try {
            const engine = require('./groqCaptionEngine');
            if (typeof engine.isAuthDisabled === 'function' && engine.isAuthDisabled()) return false;
            if (typeof engine.isRateLimited === 'function' && engine.isRateLimited()) return false;
            return true;
        } catch (e) {
            return false;
        }
    }

    /** Build one concat audio file for only the scenes that still need timings. */
    static buildCaptionAudio(scenes, projectDir, tag) {
        const entries = [];
        const valid = [];
        let start = 0;
        scenes.forEach((scene, index) => {
            if (!scene || !scene.localAudioPath || !fs.existsSync(scene.localAudioPath)) return;
            const duration = Math.max(0.5, Number(scene.audio_duration || scene.duration) || 3);
            entries.push({ scene, index, start, duration });
            valid.push(scene);
            start += duration;
        });
        if (!valid.length) return null;
        const audioPath = path.join(projectDir, `caption_master_${tag}.mp3`);
        const listPath = path.join(projectDir, `caption_concat_${tag}.txt`);
        fs.writeFileSync(listPath, valid.map(s => `file '${String(s.localAudioPath).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
        execFileSync(binaries.ffmpegPath, [
            '-y', '-v', 'error', '-f', 'concat', '-safe', '0',
            '-i', listPath, '-c:a', 'libmp3lame', '-q:a', '2', audioPath
        ], { stdio: 'ignore', windowsHide: true, timeout: 120000 });
        return {
            audioPath,
            entries,
            cleanup: () => {
                for (const file of [audioPath, listPath]) {
                    try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (_) {}
                }
            }
        };
    }

    /** Put global transcription seconds back onto the scene that owns that time slot. */
    static mapCaptionWords(words, entries) {
        const mapped = entries.map(() => []);
        const sorted = (Array.isArray(words) ? words : [])
            .map(w => ({
                word: String(w && w.word || '').trim(),
                start: Number(w && w.start),
                end: Number(w && w.end)
            }))
            .filter(w => w.word && Number.isFinite(w.start) && Number.isFinite(w.end))
            .sort((a, b) => a.start - b.start);
        let cursor = 0;
        for (const word of sorted) {
            while (cursor < entries.length && word.start >= entries[cursor].start + entries[cursor].duration) cursor++;
            const entry = entries[cursor];
            if (!entry) break;
            const end = Math.max(word.start + 0.05, word.end);
            const offsetMs = Math.max(0, Math.round((word.start - entry.start) * 1000));
            const roomMs = Math.max(50, Math.round((entry.start + entry.duration - word.start) * 1000));
            const durationMs = Math.max(50, Math.min(roomMs, Math.round((end - word.start) * 1000)));
            mapped[entry.index].push({ word: word.word, offsetMs, durationMs });
        }
        return mapped;
    }

    /** Narration-text timing fallback: words are paced inside each scene's own slot. */
    static paceNarrationWords(entries, lang) {
        return entries.map((entry) => {
            const text = String((entry.scene && (entry.scene.narration || entry.scene.text)) || '').trim();
            if (!text) return [];
            let words = [];
            let info = null;
            try { info = LS && LS.resolveLanguage(lang || null, text); } catch (e) { info = null; }
            try {
                words = info && LS && LS.NO_SPACE_SCRIPTS.has(info.script)
                    ? LS.splitWords(text, info)
                    : text.split(/\s+/).filter(Boolean);
            } catch (e) {
                words = text.split(/\s+/).filter(Boolean);
            }
            if (!words.length) return [];
            const speech = Number(entry.scene && entry.scene.speechDuration) || 0;
            const span = Math.max(0.5, Math.min(entry.duration, speech > 0 ? speech : entry.duration));
            const step = span / words.length;
            return words.map((word, i) => ({
                word: String(word),
                offsetMs: Math.round(i * step * 1000),
                durationMs: Math.max(50, Math.round(step * 1000))
            }));
        });
    }

    static applyCaptionWords(todo, perScene, source, engine, sig) {
        let applied = 0;
        todo.forEach((scene, i) => {
            const words = Array.isArray(perScene[i]) ? perScene[i] : [];
            if (!words.length) return;
            scene.wordTimestamps = words;
            scene.wordTimesSource = source;
            scene.wordTimeEngine = engine;
            // Remembers which ordered scene list produced these words. A later edit to narration,
            // duration, audio file or scene order changes the batch signature and re-aligns it.
            if (sig) scene.captionWordsKey = sig;
            applied++;
        });
        return applied;
    }

    /**
     * One merged alignment pass for every scene that still needs word timings.
     * Healthy Groq → one Groq request. Any failure → local whisper, then text pacing.
     * No per-scene Groq fan-out, ever.
     */
    static async alignScenes(scenes, projectDir, onProgress = null, { lang = null, language = null, shouldAbort = null, threads = null } = {}) {
        const check = () => { if (typeof shouldAbort === 'function' && shouldAbort()) throw pipelineStopped(); };
        const list = Array.isArray(scenes) ? scenes : [];
        if (!list.length) return;
        check();
        const effectiveLang = SttAligner.langFor(lang || language, list);
        const sig = SttAligner.captionSignature(list, effectiveLang);
        const groqReady = SttAligner.groqUsable();
        // Timestamps produced by the merged pass belong to one ordered scene list. A narration,
        // duration, audio-file or scene-order change invalidates every scene in that batch.
        const needsAlignment = (s) => {
            if (!s || !s.localAudioPath || !fs.existsSync(s.localAudioPath)) return false;
            if (s.wordTimesSource === 'tts') return false;
            if (!SttAligner.hasWordTimes(s)) return true;
            if (s.wordTimesSource === 'text' && groqReady) return true;
            if (s.captionWordsKey && s.captionWordsKey !== sig) return true;
            return false;
        };
        const todo = list.filter(needsAlignment);
        if (!todo.length) return;
        const reportProgress = (done) => {
            if (typeof onProgress === 'function') onProgress(Math.min(done, todo.length), todo.length);
        };
        reportProgress(0);

        const cached = SttAligner.loadCaptionCache(projectDir, sig, todo.length, effectiveLang);
        // Text pacing is only a fallback: a healthy Groq key should replace it with real words.
        if (cached && !(cached.source === 'text' && groqReady)) {
            // saveCaptionCache() stores one array of word objects per scene, not {words} wrappers.
            SttAligner.applyCaptionWords(todo, cached.scenes, cached.source, cached.engine || 'cache', sig);
            reportProgress(todo.length);
            return;
        }

        const plainEntries = todo.map((scene, i) => ({
            scene, index: i, duration: Math.max(0.5, Number(scene.audio_duration || scene.duration) || 3)
        }));
        const useTextFallback = (entries) => {
            const paced = SttAligner.paceNarrationWords(entries, effectiveLang);
            SttAligner.applyCaptionWords(todo, paced, 'text', 'narration', sig);
            SttAligner.saveCaptionCache(projectDir, sig, effectiveLang, 'text', 'narration', paced);
            reportProgress(todo.length);
        };

        let master = null;
        try {
            check();
            try {
                master = SttAligner.buildCaptionAudio(todo, projectDir, sig);
            } catch (err) {
                if (err && (err.code === 'STOPPED' || err.code === 'HALTED')) throw err;
                console.warn('[SttAligner] Caption audio merge failed; using narration pacing:', err.message);
            }
            if (!master) {
                useTextFallback(plainEntries);
                return;
            }
            if (groqReady) {
                try {
                    const engine = require('./groqCaptionEngine');
                    const words = await engine.transcribeWords(master.audioPath, {
                        apiKey: SttAligner.groqApiKey(),
                        lang: effectiveLang && effectiveLang !== 'auto' ? effectiveLang : null,
                        onProgress: (pct) => reportProgress(Math.round((Number(pct) || 0) / 100 * todo.length)),
                        shouldAbort
                    });
                    const mapped = SttAligner.mapCaptionWords(words, master.entries);
                    if (mapped.some(arr => arr.length)) {
                        SttAligner.applyCaptionWords(todo, mapped, 'whisper', 'groq', sig);
                        SttAligner.saveCaptionCache(projectDir, sig, effectiveLang, 'whisper', 'groq', mapped);
                        reportProgress(todo.length);
                        return;
                    }
                } catch (err) {
                    if (err && (err.code === 'STOPPED' || err.code === 'HALTED')) throw err;
                    const reason = err && err.code ? err.code : (err && err.message ? err.message : 'error');
                    console.warn('[SttAligner] Groq captions unavailable; using local timing:', String(reason).slice(0, 120));
                }
            }

            check();
            if (binaries.isWhisperAvailable()) {
                try {
                    const localThreads = threads || SttAligner.defaultThreads();
                    const words = await SttAligner.transcribeWords(master.audioPath, projectDir,
                        (pct) => reportProgress(Math.round((Number(pct) || 0) / 100 * todo.length)),
                        { lang: effectiveLang, threads: localThreads });
                    const mapped = SttAligner.mapCaptionWords(words, master.entries);
                    if (mapped.some(arr => arr.length)) {
                        SttAligner.applyCaptionWords(todo, mapped, 'whisper', 'whisper.cpp', sig);
                        SttAligner.saveCaptionCache(projectDir, sig, effectiveLang, 'whisper', 'whisper.cpp', mapped);
                        reportProgress(todo.length);
                        return;
                    }
                } catch (err) {
                    if (err && (err.code === 'STOPPED' || err.code === 'HALTED')) throw err;
                    console.warn('[SttAligner] Local speech timing failed; using narration pacing:', err.message);
                }
            }

            check();
            useTextFallback(master.entries);
        } finally {
            if (master && master.cleanup) master.cleanup();
        }
    }

    /**
     * whisper -l value. Latin-script (or unknown) text keeps 'auto' exactly as before; non-Latin
     * scripts pass their language (ur, ar, hi, zh...) so whisper does not guess Hindi for Urdu etc.
     * @param {string|object|null} option - language from the pipeline (code, locale or detectScript result)
     * @param {Array} scenes - used to detect the script when no option is given
     */
    static langFor(option, scenes = null) {
        try {
            if (!LS) return 'auto';
            const text = Array.isArray(scenes) ? scenes.map(s => (s && (s.narration || s.text)) || '').join('\n') : '';
            const info = LS.resolveLanguage(option, text);
            if (!info || info.latin) return 'auto';
            return LS.whisperLang(info.lang);
        } catch (e) {
            return 'auto';
        }
    }

    /**
     * Groq is main-process only. The key store is lazy-required so renderer
     * contexts and tests (where it is absent) keep the existing whisper path.
     * @returns {string|null} raw API key; never logged, stored in a payload or sent over IPC
     */
    static groqApiKey() {
        try {
            if (typeof window !== 'undefined') return null;
            if (process && process.type === 'renderer') return null;
            const store = require('./groqKeyStore');
            const key = store && typeof store.getKey === 'function' ? store.getKey() : null;
            return typeof key === 'string' && key.trim() ? key.trim() : null;
        } catch (e) {
            return null;
        }
    }

    /** Shared Groq cooldown: one 429 must not become a request for every scene. */
    static groqCooldownRemainingMs() {
        try {
            const engine = require('./groqCaptionEngine');
            return typeof engine.rateLimitRemainingMs === 'function' ? engine.rateLimitRemainingMs() : 0;
        } catch (e) {
            return 0;
        }
    }

    /**
     * Try Groq word-level STT first. Returns [{word,start,end}] seconds, or
     * null on ANY failure (network, auth, timeout, empty words, missing module,
     * active rate-limit cooldown) so callers fall through to local timing.
     */
    static async groqWords(audioPath, lang, onProgress = null, shouldAbort = null) {
        const apiKey = SttAligner.groqApiKey();
        if (!apiKey) return null;
        let engine;
        try {
            engine = require('./groqCaptionEngine');
        } catch (e) {
            return null;
        }
        if (SttAligner.groqCooldownRemainingMs() > 0) {
            if (typeof onProgress === 'function') onProgress(0, 'Groq is cooling down; using local captions…');
            return null;
        }
        try {
            if (typeof engine.isAuthDisabled === 'function' && engine.isAuthDisabled()) return null;
        } catch (e) {}
        try {
            if (typeof onProgress === 'function') onProgress(0, 'Transcribing with Groq…');
            const words = await engine.transcribeWords(audioPath, {
                apiKey,
                lang: (lang && lang !== 'auto' ? lang : null),
                onProgress,
                shouldAbort
            });
            return Array.isArray(words) && words.length ? words : null;
        } catch (err) {
            if (err && (err.code === 'STOPPED' || err.code === 'HALTED')) throw err;
            // Expected down states are silent: the shared state already stops
            // later calls, and the fallback is logged once by the caller.
            const quiet = err && (
                err.code === 'GROQ_RATE_LIMITED' || err.code === 'GROQ_AUTH'
                || err.code === 'GROQ_UNAVAILABLE' || err.code === 'GROQ_TIMEOUT'
            );
            if (!quiet) {
                console.warn('[SttAligner] Groq transcription failed, using local timing:', err && err.message ? err.message : 'error');
            }
            return null;
        }
    }

    /** Small CPUs use every thread (whisper runs in its own process); bigger ones keep one free */
    static defaultThreads() {
        const n = os.cpus().length || 2;
        return Math.max(1, Math.min(8, n <= 4 ? n : n - 1));
    }

    static async alignOne(scene, projectDir, threads, lang = null, shouldAbort = null) {
        // Fast path: Groq first; any failure falls through to whisper below.
        try {
            const groqWords = await SttAligner.groqWords(scene.localAudioPath, lang, null, shouldAbort);
            if (groqWords && groqWords.length) {
                scene.wordTimestamps = groqWords.map(w => ({
                    word: w.word,
                    offsetMs: Math.max(0, Math.round(w.start * 1000)),
                    durationMs: Math.max(50, Math.round((w.end - w.start) * 1000))
                }));
                scene.wordTimesSource = 'whisper';
                return;
            }
        } catch (err) {
            if (err && (err.code === 'STOPPED' || err.code === 'HALTED')) throw err;
            // fall through to bundled whisper
        }
        try {
            const words = await SttAligner.transcribeWords(scene.localAudioPath, projectDir, null, { threads, lang });
            scene.wordTimestamps = words.map(w => ({
                word: w.word,
                offsetMs: Math.max(0, Math.round(w.start * 1000)),
                durationMs: Math.max(50, Math.round((w.end - w.start) * 1000))
            }));
            scene.wordTimesSource = words.length ? 'whisper' : null;
        } catch (err) {
            console.warn('[SttAligner] Word timing failed for a scene:', err.message);
        }
    }

    static probeDuration(audioPath) {
        try {
            const out = execFileSync(binaries.ffprobePath, [
                '-v', 'error', '-show_entries', 'format=duration',
                '-of', 'default=noprint_wrappers=1:nokey=1', audioPath
            ], { encoding: 'utf8', windowsHide: true, timeout: 120000 }).trim();
            return parseFloat(out) || 0;
        } catch (e) {
            console.warn('[SttAligner] ffprobe duration probe warning:', e.message);
            return 0;
        }
    }

    /**
     * Run whisper.cpp and return [{ word, start, end }] in seconds
     */
    static async transcribeWords(audioPath, projectDir, onProgress = null, { threads = null, lang = null, language = null, text = null, safe = false } = {}) {
        // Unique names: several scenes may be aligned at the same time
        const tag = `${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const wavPath = path.join(projectDir, `whisper_in_${tag}.wav`);
        const outBase = path.join(projectDir, `whisper_out_${tag}`);
        // whisper.cpp wants 16 kHz mono PCM
        execFileSync(binaries.ffmpegPath, [
            '-y', '-v', 'error', '-i', audioPath, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath
        ], { stdio: 'ignore', windowsHide: true, timeout: 120000 });

        // Language: explicit option, else detected from the given text, else auto (as before)
        let whisperLang = 'auto';
        try {
            const opt = lang || language;
            if (opt && LS && /^[a-z]{2,3}$/.test(String(opt))) whisperLang = LS.whisperLang(opt);
            else if (opt || text) whisperLang = SttAligner.langFor(opt, text ? [{ text }] : null);
        } catch (e) { whisperLang = 'auto'; }
        if (whisperLang !== 'auto' && !/^[a-z]{2,3}$/.test(whisperLang)) whisperLang = 'auto';
        // whisper runs inside the job folder with relative paths: non-ASCII Windows user names in
        // absolute paths break whisper.cpp's file opening
        const jobDir = path.resolve(projectDir);
        const rel = (p) => {
            const r = path.relative(jobDir, path.resolve(p));
            return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : path.resolve(p);
        };
        // Model path relative to the job folder too (drops a shared non-ASCII user folder prefix)
        let modelArg = binaries.whisperModelPath;
        try {
            const r = path.relative(jobDir, path.resolve(binaries.whisperModelPath));
            if (r && !path.isAbsolute(r) && /^[ -~]+$/.test(r)) modelArg = r;
        } catch (_) {}
        const totalSec = SttAligner.probeDuration(wavPath) || 0;
        const timeoutMs = Math.max(120000, totalSec * 3000);
        // Low-end PCs (4 threads or fewer) with a long voiceover (over 8 min): skip the DTW timing
        // pass, which costs ~40% more time; whisper's own word times are used instead
        if (!safe && totalSec > 480 && (os.cpus().length || 2) <= 4) safe = true;

        const args = [
            '-m', modelArg,
            '-f', rel(wavPath),
            '-l', whisperLang,
            '-t', String(threads || SttAligner.defaultThreads()),
            // Greedy decoding without carried-over context: ~30% faster on laptops, same words
            '-bs', '1', '-bo', '1', '-mc', '0',
            // DTW token timestamps are far more precise than whisper's default word times;
            // they require flash attention off (left out on the "safe" retry)
            ...(safe ? [] : ['-dtw', 'base', '-nfa']),
            '-ojf',
            '-of', rel(outBase),
            '-pp'
        ];

        try {
            await new Promise((resolve, reject) => {
                // DLLs are found next to the exe (PATH); the audio/output files relative to the job folder
                const exeDir = path.dirname(binaries.whisperCliPath);
                const env = { ...process.env, PATH: `${exeDir}${path.delimiter}${process.env.PATH || ''}` };
                const proc = spawn(binaries.whisperCliPath, args, { windowsHide: true, cwd: jobDir, env });
                let stderr = '';
                let settled = false;
                let timer = null;
                const finish = (err) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    if (err) {
                        try { proc.kill(); } catch (_) {}
                        reject(err);
                    } else resolve();
                };
                timer = setTimeout(() => finish(new Error(`whisper-cli timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
                proc.stderr.on('data', (d) => {
                    if (settled) return;
                    const chunk = d.toString();
                    stderr = (stderr + chunk).slice(-4000);
                    const m = chunk.match(/progress\s*=\s*(\d+)%/g);
                    if (m && onProgress) {
                        const pct = parseInt(m[m.length - 1].replace(/\D/g, ''), 10);
                        // A pause / cancel throws from the callback: stop whisper and fail cleanly
                        try { onProgress(pct, `Transcribing voiceover locally... ${pct}%`); } catch (err) { finish(err); }
                    }
                });
                proc.stdout.on('data', () => {});
                proc.on('error', (err) => finish(err));
                proc.on('close', (code) => {
                    if (code === 0) finish();
                    else finish(new Error(`whisper-cli exited with code ${code}: ${stderr.trim().split('\n').pop()}`));
                });
            });
            const data = JSON.parse(fs.readFileSync(`${outBase}.json`, 'utf8'));
            return SttAligner.wordsFromTokens(data);
        } finally {
            for (const f of [wavPath, `${outBase}.json`]) {
                try { fs.unlinkSync(f); } catch (e) {}
            }
        }
    }

    /**
     * Whisper tokens -> words. A token starting with a space begins a new word; punctuation and
     * word pieces ("Cla" + "ude") join the previous one. A token's DTW time (t_dtw) marks where
     * it ENDS, so a word starts where the previous token ended and ends at its last token's time.
     */
    static wordsFromTokens(data) {
        const words = [];
        // Letters, vowel signs/diacritics (Devanagari, Arabic), digits, and U+FFFD: whisper splits one
        // multibyte letter (Urdu, Hindi, Chinese...) over several tokens, each decoded as U+FFFD
        const SPOKEN = /[\p{L}\p{M}\p{N}\uFFFD]/u;
        for (const seg of data.transcription || []) {
            let prevEnd = (seg.offsets?.from || 0) / 1000;
            let current = null;
            const segWords = [];
            let broken = false;
            for (const token of seg.tokens || []) {
                const text = String(token.text || '');
                if (!text.trim() || /^\s*\[_?[A-Z]/.test(text) || /^<\|/.test(text)) continue; // special tokens
                if (text.includes('\uFFFD')) broken = true;
                const tokenEnd = token.t_dtw >= 0 ? token.t_dtw / 100 : (token.offsets?.to || 0) / 1000;
                // Chinese/Japanese have no spaces: every token that starts with a full ideograph/kana is a word
                const cjkStart = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text.trim());
                if ((/^\s/.test(text) || !current || cjkStart) && SPOKEN.test(text)) {
                    current = { word: text.trim(), start: prevEnd, end: tokenEnd };
                    segWords.push(current);
                } else if (current) {
                    current.word += text.trim();
                    // Trailing punctuation is not spoken: keep the word's end at its last letter
                    if (SPOKEN.test(text)) current.end = tokenEnd;
                }
                prevEnd = tokenEnd;
            }
            // Split letters: the segment text holds the correctly decoded words; use them when they line up
            if (broken) {
                const real = String(seg.text || '').trim().split(/\s+/).filter(Boolean);
                if (real.length === segWords.length) segWords.forEach((w, i) => { w.word = real[i]; });
                else segWords.forEach(w => { w.word = w.word.replace(/\uFFFD+/g, '') || w.word; });
            }
            words.push(...segWords);
        }
        return words.filter(w => w.word && !NON_SPEECH.test(w.word)).map(w => ({ ...w, end: Math.max(w.end, w.start + 0.05) }));
    }

    static normalize(word) {
        return String(word || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}']/gu, '');
    }

    /**
     * Map each script word onto the transcript (monotonic, small lookahead) and
     * return scene boundary times: [0, cut1, ..., totalDuration]
     */
    static cutPointsFromWords(scenes, words, totalDuration) {
        const endTime = totalDuration > 0 ? totalDuration : words[words.length - 1].end;
        const transcript = words.map(w => SttAligner.normalize(w.word));
        const LOOKAHEAD = 8;

        const sceneWordCounts = scenes.map(s =>
            (s.narration || s.text || '').trim().split(/\s+/).filter(Boolean)
        );
        const totalScriptWords = sceneWordCounts.reduce((n, w) => n + w.length, 0) || 1;

        let j = 0;          // next unmatched transcript word
        let scriptIdx = 0;  // running script word index
        const cuts = [0];

        for (let s = 0; s < scenes.length - 1; s++) {
            let lastMatched = -1;
            for (const raw of sceneWordCounts[s]) {
                const target = SttAligner.normalize(raw);
                scriptIdx++;
                if (!target) continue;
                for (let k = j; k < Math.min(transcript.length, j + LOOKAHEAD); k++) {
                    if (transcript[k] === target) {
                        lastMatched = k;
                        j = k + 1;
                        break;
                    }
                }
            }

            // No confident match: estimate the transcript position from script progress
            let boundaryWord = lastMatched;
            if (boundaryWord < 0) {
                boundaryWord = Math.max(0, Math.min(words.length - 1, Math.round((scriptIdx / totalScriptWords) * words.length) - 1));
                j = Math.max(j, boundaryWord + 1);
            }

            // Cut in the silence between this scene's last word and the next word
            const prevCut = cuts[cuts.length - 1];
            const wordEnd = words[boundaryWord].end;
            const nextStart = words[boundaryWord + 1] ? words[boundaryWord + 1].start : wordEnd;
            let cut = (wordEnd + Math.max(wordEnd, nextStart)) / 2;
            cut = Math.min(Math.max(cut, prevCut + 0.5), endTime - 0.5 * (scenes.length - 1 - s));
            cuts.push(cut);
        }

        cuts.push(endTime);
        return cuts;
    }

    static cutPointsProportional(scenes, totalDuration) {
        const counts = scenes.map(s => Math.max(1, (s.narration || s.text || '').trim().split(/\s+/).filter(Boolean).length));
        const totalWords = counts.reduce((a, b) => a + b, 0);
        const cuts = [0];
        let cursor = 0;
        for (const c of counts) {
            const dur = totalDuration > 0 ? (c / totalWords) * totalDuration : Math.max(1.0, c * 0.4);
            cursor += dur;
            cuts.push(cursor);
        }
        return cuts;
    }

    /**
     * Audio-only mode: group transcript words into sentence-sized scenes
     */
    static buildScenesFromWords(words) {
        const scenes = [];
        let current = [];
        const flush = () => {
            if (current.length === 0) return;
            const text = current.join(' ');
            scenes.push({
                narration: text,
                text,
                scene_number: scenes.length + 1,
                visual_description: text
            });
            current = [];
        };
        for (const w of words) {
            current.push(w.word);
            if ((/[.?!]$/.test(w.word) || /[\u06D4\u061F\u0964\u0965\u3002\uFF01\uFF1F]$/.test(w.word)) && current.length >= 6) flush();
            else if (current.length >= 14) flush();
        }
        flush();
        return scenes;
    }
}

module.exports = SttAligner;
