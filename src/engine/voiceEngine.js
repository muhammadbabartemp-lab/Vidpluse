/**
 * VidPulse AI Desktop - Voiceover Engine
 * Generates one voiceover clip per scene with per-scene retries and an automatic fallback,
 * then removes long silences so scenes flow without gaps.
 *
 * Engines:
 *  - Microsoft Edge TTS (msedge-tts, Node): voices named like "en-US-AndrewMultilingualNeural".
 *    Runs several scenes in parallel. Also the fallback for every other engine.
 *  - Speechma (speechmaTts.js): voices named "voice-107". Called one scene at a time, as before.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const SpeechmaTtsEngine = require('./speechmaTts');
// TikTok Symphony / Google Vids: session-based engines (lazy, optional at startup)
let TiktokTtsEngine = null;
let GvidsTtsEngine = null;
try { TiktokTtsEngine = require('./tiktokTtsEngine'); } catch (_) {}
try { GvidsTtsEngine = require('./gvidsTtsEngine'); } catch (_) {}
const apiClient = require('./apiClient');
const { ffmpegPath, ffprobePath } = require('../utils/binaries');
// Multilingual scripts (Urdu, Arabic, Hindi, Chinese...): voice choice, sentence ends, slicing
let LS = null;
try { LS = require('./languageSupport'); } catch (e) { LS = null; }

const EDGE_VOICE_PATTERN = /^[a-z]{2,3}-[A-Z]{2,4}(-[A-Za-z]+)?-[A-Za-z]+Neural$/;
const DEFAULT_EDGE_VOICE = 'en-US-AndrewMultilingualNeural';
const EDGE_TIMEOUT_MS = 45000;
const ATTEMPTS_PER_ENGINE = 2;
// BUG-029/BUG-028: TikTok/Gvids run 50 scenes in parallel and retry the same provider.
const SESSION_RETRY_DEFAULT = 20;

/** Read a positive int from env with a clamp (invalid values fall back to the default). */
function readEnvInt(name, fallback, min, max) {
    const n = parseInt(process.env[name], 10);
    return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

// Silence handling (seconds)
const SILENCE_THRESHOLD_DB = -42;
const SILENCE_MIN = 0.2;
const KEEP_LEADING = 0.05;
const KEEP_BETWEEN = 0.22;
const KEEP_TRAILING = 0.12;

let edgeVoiceCache = null;
let speechmaCatalog = null;

class VoiceEngine {
    static isEdgeVoice(voiceId) {
        return EDGE_VOICE_PATTERN.test(String(voiceId || ''));
    }

    /** HeyGen voices ("hg-...") are voiced by the VidPulse server */
    static isHeyGenVoice(voiceId) {
        return String(voiceId || '').startsWith('hg-');
    }

    /** TikTok Symphony voices ("tiktok-<assetId>") via the account's profile browser */
    static isTiktokVoice(voiceId) {
        return String(voiceId || '').startsWith('tiktok-');
    }

    /** Google Vids Gemini voices ("gvids-<VoiceName>") via the account's profile browser */
    static isGvidsVoice(voiceId) {
        return String(voiceId || '').startsWith('gvids-');
    }

    static engineOf(voiceId) {
        if (VoiceEngine.isHeyGenVoice(voiceId)) return 'heygen';
        if (VoiceEngine.isTiktokVoice(voiceId)) return 'tiktok';
        if (VoiceEngine.isGvidsVoice(voiceId)) return 'gvids';
        return VoiceEngine.isEdgeVoice(voiceId) ? 'edge' : 'speechma';
    }

    /**
     * Parallel scenes: Edge handles several connections well; Speechma stays sequential
     */
    static concurrencyFor(voiceId) {
        // HeyGen: the website (shared hosting) takes a few requests at once
        if (VoiceEngine.isHeyGenVoice(voiceId)) return 2;
        // BUG-029: TikTok/Gvids share one profile browser but run 50 scenes in parallel;
        // the session hold (BUG-028) keeps that browser alive for the whole batch.
        if (VoiceEngine.isTiktokVoice(voiceId) || VoiceEngine.isGvidsVoice(voiceId)) {
            return readEnvInt('VIDPULSE_VOICE_CONCURRENCY', 50, 1, 100);
        }
        if (!VoiceEngine.isEdgeVoice(voiceId)) return 1;
        // Keep concurrency at 2 with small pace to prevent Microsoft 429 throttling
        return 2;
    }

    static async edgeVoices() {
        if (edgeVoiceCache) return edgeVoiceCache;
        const tts = new MsEdgeTTS();
        try {
            edgeVoiceCache = await tts.getVoices();
        } finally {
            tts.close();
        }
        return edgeVoiceCache;
    }

    /**
     * Edge voice for any voice id: Edge names pass through; catalog ids ("voice-107") are
     * matched by speaker name and country ("Andrew Multilingual", "United States").
     */
    static async edgeVoiceFor(voiceId) {
        if (VoiceEngine.isEdgeVoice(voiceId)) return voiceId;
        try {
            if (!speechmaCatalog) {
                speechmaCatalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'speechma_voices.json'), 'utf8'));
            }
            const entry = speechmaCatalog.find(v => v.id === voiceId);
            if (!entry) return DEFAULT_EDGE_VOICE;
            const voices = await VoiceEngine.edgeVoices();
            // Microsoft writes multi-word speakers without spaces ("Microsoft AndrewMultilingual Online")
            const squash = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
            const speaker = squash(entry.name);
            const country = String(entry.country || '').toLowerCase();
            const byName = voices.filter(v => squash(v.FriendlyName).includes(`microsoft${speaker}online`));
            const match = byName.find(v => String(v.LocaleName || '').toLowerCase().includes(country)) || byName[0];
            if (match) return match.ShortName;
            // No same-named voice: same language + country + gender, then same country + gender
            const gender = String(entry.gender || '').toLowerCase();
            const language = String(entry.language || '').toLowerCase();
            const sameGender = voices.filter(v => String(v.Gender || '').toLowerCase() === gender);
            const locale = (v) => String(v.LocaleName || '').toLowerCase();
            const similar = (language && language !== 'multilingual' && sameGender.find(v => locale(v) === `${language} (${country})`))
                || (language && language !== 'multilingual' && sameGender.find(v => locale(v).startsWith(language)))
                || sameGender.find(v => locale(v).includes(country));
            return similar ? similar.ShortName : DEFAULT_EDGE_VOICE;
        } catch (e) {
            return DEFAULT_EDGE_VOICE;
        }
    }

    /**
     * Speechma voice closest to an Edge voice: same language & gender, same country when possible
     */
    static async speechmaVoiceFor(edgeVoice) {
        try {
            if (!speechmaCatalog) {
                speechmaCatalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'speechma_voices.json'), 'utf8'));
            }
            const info = (await VoiceEngine.edgeVoices()).find(v => v.ShortName === edgeVoice);
            if (!info) return null;
            // FriendlyName: "Microsoft Andrew Online (Natural) - English (United States)"
            const [, language = '', country = ''] = String(info.FriendlyName || '').match(/-\s*([^(]+?)\s*\(([^)]+)\)\s*$/) || [];
            const gender = String(info.Gender || '').toLowerCase();
            const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
            const byGender = speechmaCatalog.filter(v => same(v.gender, gender));
            const match = byGender.find(v => same(v.language, language) && same(v.country, country))
                || byGender.find(v => same(v.language, language))
                || byGender.find(v => same(v.language, 'Multilingual'))
                || byGender[0];
            return match ? match.id : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * msedge-tts puts the text into SSML as is: escape XML specials (&, <, >) so a script with
     * "R&D" or "<3" is not rejected. Existing entities (&amp; &#39; ...) are not escaped twice.
     */
    static escapeSsml(text) {
        return String(text || '')
            .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    static unescapeSsml(text) {
        return String(text || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    }

    /**
     * @returns {Promise<Array<{ word, start, end }>>} exact word timings (seconds) from the synthesizer
     */
    static async synthesizeEdge(text, voice, outputPath, speed = 1) {
        const tts = new MsEdgeTTS();
        const timer = setTimeout(() => {
            try { tts.close(); } catch (_) {}
        }, EDGE_TIMEOUT_MS);
        const words = [];
        let outStream = null;
        try {
            await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
            // SSML prosody rate: a plain number is a speed multiplier (1.2 = 20% faster)
            const { audioStream, metadataStream } = tts.toStream(VoiceEngine.escapeSsml(text), speed !== 1 ? { rate: speed } : undefined);
            if (metadataStream) {
                metadataStream.on('data', (chunk) => {
                    try {
                        for (const m of JSON.parse(chunk.toString()).Metadata || []) {
                            if (m.Type !== 'WordBoundary') continue;
                            // Offsets are in 100-nanosecond units
                            const start = m.Data.Offset / 1e7;
                            words.push({ word: VoiceEngine.unescapeSsml(m.Data.text.Text), start, end: start + m.Data.Duration / 1e7 });
                        }
                    } catch (e) {}
                });
            }
            await new Promise((resolve, reject) => {
                outStream = fs.createWriteStream(outputPath);
                let settled = false;
                const fail = (err) => {
                    if (settled) return;
                    settled = true;
                    try { outStream.destroy(); } catch (_) {}
                    reject(err);
                };
                audioStream.on('error', fail);
                outStream.on('error', fail);
                outStream.on('finish', () => {
                    if (settled) return;
                    settled = true;
                    outStream.close((err) => {
                        if (err) reject(err);
                        else resolve();
                    });
                });
                audioStream.pipe(outStream);
            });
            if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 1000) {
                throw new Error('Edge TTS returned no audio');
            }
            return words;
        } catch (err) {
            if (outStream) {
                try { outStream.destroy(); } catch (_) {}
            }
            try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
            throw err;
        } finally {
            clearTimeout(timer);
            try { tts.close(); } catch (_) {}
        }
    }

    /**
     * Synthesize using Hosted FreeAPI Edge TTS service (https://freeapi.pro/api/tts).
     * Used as an instant automatic failover whenever local WebSocket throws 429 or drops stream.
     */
    static async synthesizeHostedEdge(text, voice, outputPath, speed = 1) {
        try {
            if (!speechmaCatalog) {
                speechmaCatalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'speechma_voices.json'), 'utf8'));
            }
            const cleanVoice = String(voice || '').toLowerCase();
            const nameMatch = cleanVoice.match(/([a-z]+)neural$/i) || cleanVoice.match(/-([a-z]+)$/i) || [null, cleanVoice];
            const speakerName = (nameMatch[1] || '').toLowerCase();
            const isFemale = /ava|emma|ana|aria|jenny|michelle|sonia|vivienne|seraphina|stephanie|olivia|chloe|shannon|amanda|ashley|elizabeth/i.test(cleanVoice);

            let matchedIndex = -1;
            // Non-English voices (ur-PK-UzmaNeural...): same speaker AND same language first
            try {
                const localeLang = cleanVoice.split('-')[0];
                if (LS && speakerName && localeLang && localeLang !== 'en') {
                    const langName = LS.languageName(localeLang).toLowerCase();
                    const squash = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
                    matchedIndex = speechmaCatalog.findIndex(v => squash(v.name) === speakerName && String(v.language || '').toLowerCase() === langName);
                    if (matchedIndex === -1) {
                        matchedIndex = speechmaCatalog.findIndex(v => String(v.language || '').toLowerCase() === langName
                            && String(v.gender || '').toLowerCase() === (isFemale || VoiceEngine.isFemaleVoiceName(voice) ? 'female' : 'male'));
                    }
                }
            } catch (_) { matchedIndex = -1; }
            if (matchedIndex === -1 && speakerName) {
                matchedIndex = speechmaCatalog.findIndex(v => {
                    const n = (v.name || '').toLowerCase();
                    return n.includes(speakerName) || speakerName.includes(n.split(' ')[0]);
                });
            }
            if (matchedIndex === -1) {
                matchedIndex = speechmaCatalog.findIndex(v => {
                    const g = (v.gender || '').toLowerCase();
                    return isFemale ? g === 'female' : g === 'male';
                });
            }
            if (matchedIndex === -1) {
                matchedIndex = isFemale ? 1 : 0;
            }

            const voiceIndex = matchedIndex + 1;

            const res = await fetch('https://freeapi.pro/api/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    voiceIndex: voiceIndex,
                    text: text
                }),
                signal: AbortSignal.timeout(25000)
            });

            if (!res.ok) throw new Error(`Hosted Edge TTS HTTP ${res.status}`);
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length < 500) throw new Error('Hosted Edge TTS returned empty audio');

            fs.writeFileSync(outputPath, buf);
            if (speed !== 1) VoiceEngine.changeTempo(outputPath, speed);

            // Evenly spread word times: only an estimate (marked so speech recognition replaces them)
            const words = text.split(/\s+/).filter(Boolean);
            const { duration } = VoiceEngine.tightenSilences(outputPath);
            const timePerWord = words.length > 0 ? duration / words.length : 0.3;
            const wordTimings = words.map((w, idx) => ({
                word: w,
                start: idx * timePerWord,
                end: (idx + 1) * timePerWord
            }));
            wordTimings.estimated = true;
            return wordTimings;
        } catch (err) {
            try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
            throw err;
        }
    }

    /** Female Edge voice by name (from the per-locale table or well-known speaker names) */
    static isFemaleVoiceName(voice) {
        const v = String(voice || '');
        try {
            if (LS) for (const pair of Object.values(LS.EDGE_VOICES)) if (pair[1] === v) return true;
        } catch (_) {}
        return /(ava|emma|aria|jenny|michelle|sonia|vivienne|seraphina|stephanie|olivia|chloe|shannon|amanda|ashley|elizabeth|thalita|denise|katja|elvira|dalia|francisca|elsa|emel|gadis|uzma|gul|zariyah|salma|fatima|dilara|swara|nabanita|xiaoxiao|nanami|sunhi|premwadee|hila|svetlana|polina|athina|hoaimy|zofia|colette|yasmin)/i.test(v.replace(/^[a-z]{2,3}-[A-Z]{2,4}-/, ''));
    }

    /**
     * Language and gender of a configured voice: { lang: 'ur'|'en'|...|'multi'|null, gender: 'male'|'female'|null }
     */
    static voiceProfile(voiceId) {
        try {
            const id = String(voiceId || '');
            if (VoiceEngine.isHeyGenVoice(id)) return { lang: null, gender: null };
            if (VoiceEngine.isTiktokVoice(id)) return { lang: null, gender: null };
            if (VoiceEngine.isGvidsVoice(id)) return { lang: null, gender: null };
            if (VoiceEngine.isEdgeVoice(id)) {
                return { lang: /Multilingual/i.test(id) ? 'multi' : id.split('-')[0].toLowerCase(), gender: VoiceEngine.isFemaleVoiceName(id) ? 'female' : 'male' };
            }
            if (!speechmaCatalog) {
                speechmaCatalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'speechma_voices.json'), 'utf8'));
            }
            const entry = speechmaCatalog.find(v => v.id === id);
            if (!entry) return { lang: null, gender: null };
            const language = String(entry.language || '').toLowerCase();
            let lang = language === 'multilingual' ? 'multi' : null;
            if (!lang && LS) {
                const norm = LS.normalizeLanguage(language);
                lang = norm && (norm.lang !== 'en' || language === 'english') ? norm.lang : language;
            }
            return { lang, gender: String(entry.gender || '').toLowerCase() || null };
        } catch (e) {
            return { lang: null, gender: null };
        }
    }

    /**
     * Non-Latin scripts (Urdu, Arabic, Hindi, Chinese...): an English or multilingual voice reads them
     * badly or not at all, so the matching native Edge neural voice is used (same gender).
     * A voice the user picked in the script's own language is kept. Latin scripts never change.
     * @param {string} voiceId
     * @param {object} langInfo - languageSupport.detectScript() result
     * @returns {string} the voice id to use
     */
    static voiceForLanguage(voiceId, langInfo, log = () => {}) {
        try {
            if (!LS || !langInfo || langInfo.latin || !langInfo.lang) return voiceId;
            const profile = VoiceEngine.voiceProfile(voiceId);
            const name = `${LS.languageName(langInfo.lang)} (${langInfo.locale})`;
            if (VoiceEngine.isHeyGenVoice(voiceId)) {
                log(`Script detected as ${name}; keeping the selected HeyGen voice`);
                return voiceId;
            }
            // TikTok/Gvids voices natively cover many languages (TikTok nation tags;
            // Gvids voices are multilingual and take the language per request)
            if (VoiceEngine.isTiktokVoice(voiceId) || VoiceEngine.isGvidsVoice(voiceId)) {
                log(`Script detected as ${name}; keeping the selected ${VoiceEngine.isTiktokVoice(voiceId) ? 'TikTok' : 'Google Vids'} voice`);
                return voiceId;
            }
            if (profile.lang && profile.lang === langInfo.lang) return voiceId;
            const native = LS.defaultEdgeVoice(langInfo.locale, profile.gender);
            if (!native) {
                log(`Script detected as ${name}; no native voice known, keeping ${voiceId}`);
                return voiceId;
            }
            log(`Script detected as ${name} — using ${native}`);
            return native;
        } catch (e) {
            return voiceId;
        }
    }

    /**
     * One scene: primary engine (with retry), then Edge TTS fallback (with retry)
     */
    static async synthesizeScene(text, voiceId, outputPath, log = () => {}, speed = 1, secondary = 'edge', videoId = null, langCode = null, shouldAbort = null) {
        // BUG-031: honour a job's STOPPED signal instead of sleeping through the whole retry ladder.
        const abortIfRequested = () => {
            if (shouldAbort && shouldAbort()) {
                const err = new Error('Voiceover stopped by user');
                err.code = 'STOPPED';
                throw err;
            }
        };
        // The voice's own engine, then the admin's secondary provider with a matching voice
        const own = VoiceEngine.engineOf(voiceId);
        const engines = [[own, voiceId]];
        if (secondary === 'edge' && own !== 'edge') engines.push(['edge', null]);
        if (secondary === 'speechma' && own !== 'speechma') engines.push(['speechma', null]);
        // Edge is always the last resort: a matching Edge voice beats a silent scene
        if (!engines.some(([e]) => e === 'edge')) engines.push(['edge', null]);

        let lastError = null;
        for (const [engine, configuredVoice] of engines) {
            // BUG-029: session engines stay on the SAME provider for all their attempts;
            // every other engine keeps the original 2 attempts and early-failover rules.
            const isSession = engine === 'tiktok' || engine === 'gvids';
            const attemptLimit = isSession ? readEnvInt('VIDPULSE_VOICE_RETRIES', SESSION_RETRY_DEFAULT, 1, 100) : ATTEMPTS_PER_ENGINE;
            const voice = configuredVoice || (engine === 'edge' ? await VoiceEngine.edgeVoiceFor(voiceId) : await VoiceEngine.speechmaVoiceFor(voiceId));
            if (!voice) continue;
            for (let attempt = 1; attempt <= attemptLimit; attempt++) {
                // BUG-031: outside the try so STOPPED escapes this engine entirely (no Edge fallback).
                abortIfRequested();
                try {
                    try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
                    let words = [];
                    if (engine === 'heygen') {
                        if (!videoId) throw new Error('HeyGen voices need an active video job');
                        const res = await apiClient.synthesizeHeyGen(videoId, voice, text, speed);
                        const audio = Buffer.from(String(res.audio || ''), 'base64');
                        if (audio.length < 500) throw new Error('HeyGen returned no audio');
                        fs.writeFileSync(outputPath, audio);
                        words = (Array.isArray(res.words) ? res.words : []).map(w => ({ word: w.word, start: Number(w.start) || 0, end: Number(w.end) || Number(w.start) || 0 }));
                    } else if (engine === 'edge') {
                        let localSuccess = false;
                        let lastLocalErr = null;
                        for (let localTry = 1; localTry <= 3; localTry++) {
                            try {
                                words = await VoiceEngine.synthesizeEdge(text, voice, outputPath, speed);
                                localSuccess = true;
                                break;
                            } catch (localEdgeErr) {
                                lastLocalErr = localEdgeErr;
                                log(`Local edge voice attempt ${localTry}/3 failed: ${localEdgeErr.message}`);
                                if (localTry < 3) {
                                    await new Promise(r => setTimeout(r, 1500 * localTry));
                                }
                            }
                        }
                        if (!localSuccess) {
                            // Only if all 3 local attempts fail, switch to hosted Edge TTS API
                            log(`Local edge voice failed after 3 attempts (${lastLocalErr ? lastLocalErr.message : 'timeout'}); switching to hosted Edge TTS API...`);
                            words = await VoiceEngine.synthesizeHostedEdge(text, voice, outputPath, speed);
                        }
                    } else if (engine === 'tiktok') {
                        if (!TiktokTtsEngine) throw new Error('TikTok voice engine unavailable');
                        const res = await TiktokTtsEngine.synthesize({ voiceId, text, outputPath, speed });
                        if (!res || !res.ok) {
                            const err = new Error(res && res.error ? res.error : 'TikTok TTS failed');
                            if (res && res.code) err.code = res.code;
                            throw err;
                        }
                    } else if (engine === 'gvids') {
                        if (!GvidsTtsEngine) throw new Error('Google Vids voice engine unavailable');
                        const res = await GvidsTtsEngine.synthesize({ voiceId, text, outputPath, speed, language: langCode || 'en' });
                        if (!res || !res.ok) {
                            const err = new Error(res && res.error ? res.error : 'Google Vids TTS failed');
                            if (res && res.code) err.code = res.code;
                            throw err;
                        }
                    } else {
                        // Speechma's own word times are estimates; real ones come from speech recognition
                        await SpeechmaTtsEngine.synthesize(text, voice, outputPath);
                        if (speed !== 1) VoiceEngine.changeTempo(outputPath, speed);
                    }
                    // 'tts' = exact synthesizer timings; 'estimated' = evenly spread guesses (hosted fallback)
                    const wordsSource = words && words.length ? (words.estimated ? 'estimated' : 'tts') : null;
                    return { engine, voice, words, wordsSource };
                } catch (err) {
                    lastError = err;
                    try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
                    if (isSession) {
                        // Only a missing account cannot be fixed by retrying the same provider.
                        if (err.code === 'no-account') {
                            log(`${engine} voice: no account available; trying the fallback provider`);
                            break;
                        }
                        log(`${engine} voice attempt ${attempt}/${attemptLimit} failed: ${err.message}; retrying the same provider`);
                        if (attempt < attemptLimit) {
                            // BUG-031: cancel before sleeping; the ladder may otherwise wait ~60s.
                            abortIfRequested();
                            // BUG-035: capped exponential backoff (400/800/1600/3200/4000ms) + jitter.
                            const waitMs = Math.min(4000, 400 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 150);
                            // BUG-032: sleep in <=100ms slices, checking the STOPPED flag on every
                            // slice so a stop mid-backoff escapes immediately (no Edge fallback).
                            let remaining = waitMs;
                            while (remaining > 0) {
                                const slice = Math.min(100, remaining);
                                await new Promise(r => setTimeout(r, slice));
                                remaining -= slice;
                                abortIfRequested();
                            }
                        }
                    } else {
                        log(`${engine} voice attempt ${attempt} failed: ${err.message}`);
                        // Unreachable service, 429 rate limit, or HeyGen refused: switch immediately to secondary engine
                        if (err.code === 'no-account' || err.code === 'cookie-expired' || err.code === 'session-lost'
                            || /unreachable|not answering|failed after \d+ attempts|allowance|not available|No active desktop job|token|429|too many requests|stream closed/i.test(err.message)) break;
                        abortIfRequested();
                        await new Promise(r => setTimeout(r, 1200 * attempt));
                    }
                }
            }
        }
        throw lastError || new Error('Voiceover failed');
    }

    /**
     * Voice every scene. Scenes whose audio already exists (resumed job) are skipped.
     * When fast/dynamic pacing splits a sentence across multiple scenes, adjacent sub-scenes
     * are synthesized together as a continuous phrase and sliced to eliminate audio fragmentation
     * ("toot toot kar aana") and speed up synthesis dramatically.
     * @returns {Promise<void>} scenes are updated in place
     */
    static async synthesizeAll(scenes, { voiceId, workDir, speed = 1, providers = null, videoId = null, onScene = () => {}, log = () => {}, language = null, lang = null }) {
        // Admin setting; older app payloads without it keep Edge as the backup
        const secondary = providers ? String(providers.secondary || '') : 'edge';
        // Script language: given by the pipeline, or detected from the narration
        let langInfo = null;
        try {
            if (LS) langInfo = LS.resolveLanguage(language || lang, scenes.map(s => s.narration || s.text || '').join('\n'));
        } catch (e) { langInfo = null; }
        const latin = !langInfo || langInfo.latin;
        if (!latin) voiceId = VoiceEngine.voiceForLanguage(voiceId, langInfo, log);
        const concurrency = VoiceEngine.concurrencyFor(voiceId);
        // Sentences are voiced across scenes only when the engine reports word timings (Edge);
        // without them the audio cannot be cut between scenes
        const canGroup = VoiceEngine.engineOf(voiceId) === 'edge';
        const endsSentence = (t) => (latin ? /[.?!]["']?\s*$/.test(t) : (LS ? LS.endsSentence(t) : /[.?!]["']?\s*$/.test(t)));
        // CJK/Thai have no spaces between words: count about two characters per word
        const wordCount = (t) => {
            const n = t.split(/\s+/).length;
            if (latin || !LS || !/^(cjk|thai|lao|khmer|myanmar)$/.test(langInfo.script)) return n;
            return Math.max(n, Math.ceil(LS.countGraphemes(t) / 2));
        };
        speed = Math.min(2, Math.max(0.5, Number(speed) || 1));
        let done = 0;
        const fallbackUsed = new Set();

        // 1. Group adjacent scenes belonging to the same sentence for fluid, natural speech synthesis
        const groups = [];
        let cur = [];
        let curWordCount = 0;

        for (let idx = 0; idx < scenes.length; idx++) {
            const sc = scenes[idx];
            const text = (sc.narration || sc.text || '').trim();
            if (!text || (sc.voiceDone && sc.localAudioPath && fs.existsSync(sc.localAudioPath))) {
                if (cur.length) {
                    groups.push(cur);
                    cur = [];
                    curWordCount = 0;
                }
                groups.push([{ scene: sc, index: idx }]);
                continue;
            }

            cur.push({ scene: sc, index: idx });
            curWordCount += wordCount(text);

            if (!canGroup || endsSentence(text) || curWordCount >= 22 || idx === scenes.length - 1) {
                groups.push(cur);
                cur = [];
                curWordCount = 0;
            }
        }
        if (cur.length) groups.push(cur);

        let nextGroup = 0;
        // BUG-028: a STOPPED thrown by onScene must drain every worker before the session closes.
        let aborted = false;
        const worker = async () => {
            while (nextGroup < groups.length) {
                if (aborted) return;
                const gIdx = nextGroup++;
                const group = groups[gIdx];
                if (!group || !group.length) continue;

                // Handle single scene group (standard whole-sentence or already done/empty)
                if (group.length === 1) {
                    const { scene, index: i } = group[0];
                    const text = (scene.narration || scene.text || '').trim();
                    const outputPath = path.join(workDir, `audio_${i + 1}.mp3`);

                    if (scene.voiceDone && scene.localAudioPath && fs.existsSync(scene.localAudioPath)) {
                        onScene(++done, scenes.length, scene);
                        continue;
                    }
                    if (!text) {
                        Object.assign(scene, { localAudioPath: null, duration: 1.5, audio_duration: 1.5, speechDuration: 0, voiceDone: true });
                        onScene(++done, scenes.length, scene);
                        continue;
                    }

                    try {
                        const { engine, words, wordsSource } = await VoiceEngine.synthesizeScene(text, voiceId, outputPath, (m) => log(`Scene ${i + 1}: ${m}`), speed, secondary, videoId, langInfo && langInfo.lang, () => aborted);
                        if (engine !== VoiceEngine.engineOf(voiceId)) fallbackUsed.add(i + 1);
                        const { duration, mapTime } = VoiceEngine.tightenSilences(outputPath);
                        const wordTimestamps = words.map(w => {
                            const start = mapTime(w.start);
                            return { word: w.word, offsetMs: Math.round(start * 1000), durationMs: Math.max(50, Math.round((mapTime(w.end) - start) * 1000)) };
                        });
                        Object.assign(scene, {
                            localAudioPath: outputPath, duration, audio_duration: duration,
                            speechDuration: Math.max(0.3, duration - KEEP_TRAILING),
                            wordTimestamps, wordTimesSource: wordTimestamps.length ? (wordsSource || 'tts') : null, voiceDone: true, voiceEngine: engine
                        });
                    } catch (err) {
                        const words = text.split(/\s+/).length;
                        const duration = Math.max(1.5, words * 0.38);
                        Object.assign(scene, { localAudioPath: null, duration, audio_duration: duration, speechDuration: duration, voiceDone: false, voiceError: err.message });
                        log(`Scene ${i + 1}: voiceover failed on every engine (${err.message}); scene will be silent`);
                    }
                    onScene(++done, scenes.length, scene);
                    await new Promise(r => setTimeout(r, 120));
                    continue;
                }

                // Handle multi-scene sentence (Fast/Dynamic pacing): synthesize full sentence continuously!
                const fullText = group.map(g => (g.scene.narration || g.scene.text || '').trim()).join(' ');
                const groupAudioPath = path.join(workDir, `group_audio_${group[0].index + 1}.mp3`);
                try {
                    const { engine, words, wordsSource } = await VoiceEngine.synthesizeScene(
                        fullText, voiceId, groupAudioPath,
                        (m) => log(`Sentence ${group[0].index + 1}-${group[group.length - 1].index + 1}: ${m}`),
                        speed, secondary, videoId, langInfo && langInfo.lang, () => aborted
                    );
                    // Without exact word timings the cut points between scenes are unknown (each slice would
                    // repeat the whole sentence): voice every scene of this sentence on its own instead
                    if (wordsSource !== 'tts' || !words || !words.length) {
                        throw new Error(`no exact word timings from ${engine}`);
                    }
                    if (engine !== VoiceEngine.engineOf(voiceId)) {
                        group.forEach(g => fallbackUsed.add(g.index + 1));
                    }
                    const { duration: totalDur, mapTime } = VoiceEngine.tightenSilences(groupAudioPath);
                    const mappedWords = (words || []).map(w => ({
                        word: w.word,
                        start: mapTime(w.start),
                        end: mapTime(w.end)
                    }));

                    const wordRanges = VoiceEngine.sliceWordRanges(group.map(g => (g.scene.narration || g.scene.text || '').trim()), mappedWords);
                    let wordCursor = 0;
                    for (let k = 0; k < group.length; k++) {
                        const { scene, index: i } = group[k];
                        const [rangeStart, rangeEnd] = wordRanges[k];
                        const scWords = mappedWords.slice(rangeStart, rangeEnd);
                        wordCursor = rangeEnd;

                        const firstWord = scWords[0];
                        const lastWord = scWords[scWords.length - 1];
                        const nextFirstWord = mappedWords[wordCursor];

                        // Clean, non-overlapping start and end boundaries
                        // startSec starts cleanly at the start of this scene's first word (with 20ms lead-in)
                        let startSec = (k === 0 || !firstWord) ? 0 : Math.max(0, firstWord.start - 0.02);

                        // endSec ends after this scene's last word, but strictly BEFORE the next scene's first word begins!
                        let endSec = totalDur;
                        if (k < group.length - 1 && nextFirstWord) {
                            if (lastWord && lastWord.end < nextFirstWord.start) {
                                // Cut after the last word's decay (40ms), but stop before the next word starts (10ms before)
                                endSec = Math.min(lastWord.end + 0.04, nextFirstWord.start - 0.01);
                            } else {
                                endSec = Math.max(startSec + 0.3, nextFirstWord.start - 0.01);
                            }
                        }

                        if (endSec <= startSec) endSec = Math.min(totalDur, startSec + 0.4);
                        const sliceDur = Math.max(0.3, endSec - startSec);
                        const sliceOut = path.join(workDir, `audio_${i + 1}.mp3`);

                        try {
                            execFileSync(ffmpegPath, [
                                '-y', '-v', 'error',
                                '-i', groupAudioPath,
                                '-ss', startSec.toFixed(3),
                                '-t', sliceDur.toFixed(3),
                                '-c:a', 'libmp3lame', '-q:a', '2',
                                sliceOut
                            ], { windowsHide: true, timeout: 60000 });

                            const shiftedTimestamps = scWords.map(w => {
                                const start = Math.max(0, w.start - startSec);
                                const end = Math.max(start + 0.05, w.end - startSec);
                                return {
                                    word: w.word,
                                    offsetMs: Math.round(start * 1000),
                                    durationMs: Math.max(50, Math.round((end - start) * 1000))
                                };
                            });

                            Object.assign(scene, {
                                localAudioPath: sliceOut,
                                duration: sliceDur,
                                audio_duration: sliceDur,
                                speechDuration: Math.max(0.3, sliceDur - KEEP_TRAILING),
                                wordTimestamps: shiftedTimestamps,
                                wordTimesSource: shiftedTimestamps.length ? 'tts' : null,
                                voiceDone: true,
                                voiceEngine: engine
                            });
                        } catch (cutErr) {
                            log(`Scene ${i + 1} audio cut warning: ${cutErr.message}; using estimated silence`);
                            Object.assign(scene, { localAudioPath: null, duration: 1.5, audio_duration: 1.5, speechDuration: 1.5, voiceDone: true });
                        }

                        onScene(++done, scenes.length, scene);
                    }

                    try { if (fs.existsSync(groupAudioPath)) fs.unlinkSync(groupAudioPath); } catch (_) {}
                } catch (groupErr) {
                    try { if (fs.existsSync(groupAudioPath)) fs.unlinkSync(groupAudioPath); } catch (_) {}
                    log(`Sentence group synthesis failed (${groupErr.message}); falling back to per-scene synthesis`);
                    // Fallback to individual synthesis for each scene in this group
                    for (const { scene, index: i } of group) {
                        const text = (scene.narration || scene.text || '').trim();
                        const outputPath = path.join(workDir, `audio_${i + 1}.mp3`);
                        try {
                            const { engine, words, wordsSource } = await VoiceEngine.synthesizeScene(text, voiceId, outputPath, (m) => log(`Scene ${i + 1}: ${m}`), speed, secondary, videoId, langInfo && langInfo.lang, () => aborted);
                            const { duration, mapTime } = VoiceEngine.tightenSilences(outputPath);
                            const wordTimestamps = words.map(w => {
                                const start = mapTime(w.start);
                                return { word: w.word, offsetMs: Math.round(start * 1000), durationMs: Math.max(50, Math.round((mapTime(w.end) - start) * 1000)) };
                            });
                            Object.assign(scene, {
                                localAudioPath: outputPath, duration, audio_duration: duration,
                                speechDuration: Math.max(0.3, duration - KEEP_TRAILING),
                                wordTimestamps, wordTimesSource: wordTimestamps.length ? (wordsSource || 'tts') : null, voiceDone: true, voiceEngine: engine
                            });
                        } catch (err) {
                            Object.assign(scene, { localAudioPath: null, duration: 1.5, audio_duration: 1.5, speechDuration: 1.5, voiceDone: false, voiceError: err.message });
                        }
                        onScene(++done, scenes.length, scene);
                    }
                }
                await new Promise(r => setTimeout(r, 120));
            }
        };

        // BUG-027: TikTok/Gvids share one hidden profile browser. Hold a session for the whole
        // batch so it isn't closed and respawned between scenes across the 120ms worker gaps.
        // BUG-028: allSettled lets every worker drain before the hold is released.
        const guardedWorker = async () => {
            try {
                await worker();
            } catch (err) {
                aborted = true;
                throw err;
            }
        };
        let sessionEngine = null;
        let results = null;
        try {
            const Candidate = VoiceEngine.isTiktokVoice(voiceId) ? TiktokTtsEngine
                : (VoiceEngine.isGvidsVoice(voiceId) ? GvidsTtsEngine : null);
            if (Candidate && typeof Candidate.beginSession === 'function' && typeof Candidate.endSession === 'function') {
                sessionEngine = Candidate;
                sessionEngine.beginSession();
            }
            results = await Promise.allSettled(Array.from({ length: Math.min(concurrency, groups.length) }, guardedWorker));
        } finally {
            if (sessionEngine && typeof sessionEngine.endSession === 'function') sessionEngine.endSession();
        }
        const failed = results && results.find(r => r.status === 'rejected');
        if (failed) throw failed.reason;
        if (fallbackUsed.size) {
            log(`Voice fallback: the secondary provider (${secondary}) voiced scene(s) ${[...fallbackUsed].join(', ')} because the selected engine failed`);
        }

        // Build the pristine, gapless master combined_audio.mp3
        try {
            const validScenes = scenes.filter(s => s.localAudioPath && fs.existsSync(s.localAudioPath));
            if (validScenes.length) {
                const listFile = path.join(workDir, '_audio_concat.txt');
                const listContent = validScenes.map(s => `file '${s.localAudioPath.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n');
                fs.writeFileSync(listFile, listContent, 'utf8');
                const combinedPath = path.join(workDir, 'combined_audio.mp3');
                execFileSync(ffmpegPath, [
                    '-y', '-v', 'error',
                    '-f', 'concat', '-safe', '0',
                    '-i', listFile,
                    '-c:a', 'libmp3lame', '-q:a', '2',
                    combinedPath
                ], { windowsHide: true, timeout: 120000 });
                try { if (fs.existsSync(listFile)) fs.unlinkSync(listFile); } catch (_) {}
            }
        } catch (combErr) {
            log(`Combined audio build note: ${combErr.message}`);
        }
    }

    /**
     * Which synthesizer words belong to which scene of a sentence: [start, end) per scene.
     * When the synthesizer reports one word per whitespace word (English) this is the plain running
     * count, as before. Otherwise (CJK has no spaces, Urdu/Hindi boundaries can split or merge words)
     * words are assigned by cumulative letter position so every scene still gets its own part.
     */
    static sliceWordRanges(sceneTexts, words) {
        const counts = sceneTexts.map(t => (t ? t.split(/\s+/).length : 1));
        const total = counts.reduce((a, b) => a + b, 0);
        const plain = () => {
            let cursor = 0;
            return counts.map(c => { const r = [cursor, Math.min(words.length, cursor + c)]; cursor += c; return [Math.min(r[0], words.length), r[1]]; });
        };
        if (total === words.length || !LS) return plain();
        try {
            const size = (t) => LS.countGraphemes(LS.normalizeWord(t));
            const sceneChars = sceneTexts.map(t => (t ? t.split(/\s+/).reduce((n, w) => n + size(w), 0) : 0));
            const sceneTotal = sceneChars.reduce((a, b) => a + b, 0);
            const wordChars = words.map(w => size(w.word));
            const wordTotal = wordChars.reduce((a, b) => a + b, 0);
            if (!sceneTotal || !wordTotal) return plain();
            const scale = wordTotal / sceneTotal;
            const ranges = [];
            let i = 0, cumWord = 0, cumScene = 0;
            for (let k = 0; k < sceneTexts.length; k++) {
                cumScene += sceneChars[k];
                const target = cumScene * scale;
                const start = i;
                if (k === sceneTexts.length - 1) i = words.length;
                else {
                    // a word belongs to this scene when at least half of it lies before the boundary
                    while (i < words.length && cumWord + wordChars[i] / 2 <= target) { cumWord += wordChars[i]; i++; }
                }
                ranges.push([start, i]);
            }
            return ranges;
        } catch (e) {
            return plain();
        }
    }

    /**
     * Speed a clip up or down without changing pitch (engines without a rate option)
     */
    static changeTempo(filePath, speed) {
        const tmp = filePath.replace(/\.mp3$/i, '') + '.tempo.mp3';
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
        execFileSync(ffmpegPath, ['-y', '-v', 'error', '-i', filePath, '-af', `atempo=${speed.toFixed(3)}`, '-c:a', 'libmp3lame', '-q:a', '2', tmp], { windowsHide: true, timeout: 120000 });
        if (fs.existsSync(tmp) && fs.statSync(tmp).size > 500) {
            try { fs.unlinkSync(filePath); } catch (_) {}
            fs.renameSync(tmp, filePath);
        }
    }

    /**
     * Shorten silences in place: 0.05s at the start, 0.22s between phrases, 0.12s at the end.
     * @returns {{ duration: number, mapTime: (t: number) => number }} new length and a map from
     *          original to new time (for word timings)
     */
    static tightenSilences(filePath) {
        const identity = (t) => t;
        const total = VoiceEngine.probeDuration(filePath);
        if (!total) return { duration: 0, mapTime: identity };

        // silencedetect reports on stderr
        const log = spawnSync(ffmpegPath, ['-hide_banner', '-i', filePath, '-af', `silencedetect=noise=${SILENCE_THRESHOLD_DB}dB:d=${SILENCE_MIN}`, '-f', 'null', '-'],
            { windowsHide: true, timeout: 120000, encoding: 'utf8' }).stderr || '';

        const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map(m => parseFloat(m[1]));
        const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map(m => parseFloat(m[1]));
        const silences = starts.map((s, i) => [s, ends[i] !== undefined ? ends[i] : total]);
        if (!silences.length) return { duration: total, mapTime: identity };

        // Speech kept between shortened silences
        const keep = [];
        let cursor = 0;
        for (const [s, e] of silences) {
            const leading = s <= 0.02;
            const trailing = e >= total - 0.02;
            if (leading) {
                cursor = Math.max(0, e - KEEP_LEADING);
                continue;
            }
            const keepLen = trailing ? KEEP_TRAILING : KEEP_BETWEEN;
            if (e - s <= keepLen + 0.02) continue; // already short enough
            keep.push([cursor, s + (trailing ? keepLen : keepLen / 2)]);
            cursor = trailing ? total : e - keepLen / 2;
        }
        if (cursor < total) keep.push([cursor, total]);
        const kept = keep.reduce((sum, [a, b]) => sum + (b - a), 0);
        if (!keep.length || total - kept < 0.08) return { duration: total, mapTime: identity };

        // Original time -> new time: inside a kept piece shift by the silence removed before it;
        // inside a removed gap snap to where the next piece starts
        const mapTime = (t) => {
            let shifted = 0;
            for (const [a, b] of keep) {
                if (t < a) return shifted;
                if (t <= b) return shifted + (t - a);
                shifted += b - a;
            }
            return shifted;
        };

        const tmp = filePath.replace(/\.mp3$/i, '_tight.mp3');
        const parts = keep.map(([a, b], i) => `[0:a]atrim=start=${a.toFixed(3)}:end=${b.toFixed(3)},asetpts=PTS-STARTPTS[p${i}]`);
        const filter = `${parts.join(';')};${keep.map((_, i) => `[p${i}]`).join('')}concat=n=${keep.length}:v=0:a=1[out]`;
        try {
            execFileSync(ffmpegPath, ['-y', '-v', 'error', '-i', filePath, '-filter_complex', filter, '-map', '[out]', '-c:a', 'libmp3lame', '-q:a', '2', tmp], { windowsHide: true, timeout: 120000 });
            fs.renameSync(tmp, filePath);
        } catch (e) {
            try { fs.unlinkSync(tmp); } catch (_) {}
            return { duration: total, mapTime: identity };
        }
        return { duration: VoiceEngine.probeDuration(filePath) || kept, mapTime };
    }

    static probeDuration(filePath) {
        try {
            return parseFloat(execFileSync(ffprobePath, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
                { encoding: 'utf8', windowsHide: true, timeout: 120000 }).trim()) || 0;
        } catch (e) {
            return 0;
        }
    }
}

module.exports = VoiceEngine;
