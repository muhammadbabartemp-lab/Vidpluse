/**
 * VidPulse AI Desktop - Speechma AI Voice Generator Engine
 * 100% Free, Unlimited Neural Voices, Automated Zero-Dependency Captcha Solver.
 * Backed by Speechma AI Voice Generator (https://github.com/badarbukharidev-alt/speechma-ai-voice-generator)
 */

const https = require('https');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const execFileAsync = require('util').promisify(execFile);   // never blocks the app window
const { ffmpegPath, ffprobePath } = require('../utils/binaries');

// Speechma Captcha 11x9 bitmasks of digits 0-9
const DIGIT_BITMASKS = {
    '0': [48, 120, 204, 390, 390, 390, 390, 204, 120, 48, 0],
    '1': [48, 112, 240, 48, 48, 48, 48, 48, 48, 252, 0],
    '2': [120, 204, 390, 6, 12, 24, 48, 96, 192, 510, 0],
    '3': [248, 396, 6, 12, 56, 12, 6, 6, 396, 248, 0],
    '4': [12, 28, 60, 108, 204, 396, 510, 12, 12, 12, 0],
    '5': [508, 384, 384, 440, 460, 6, 6, 390, 204, 120, 0],
    '6': [120, 204, 388, 384, 440, 460, 390, 390, 204, 120, 0],
    '7': [510, 6, 6, 12, 24, 48, 96, 192, 384, 384, 0],
    '8': [120, 204, 390, 204, 120, 204, 390, 390, 204, 120, 0],
    '9': [120, 204, 390, 390, 206, 118, 6, 134, 204, 120, 0]
};
const DIGIT_X_OFFSETS = [15, 35, 55, 75, 95];

// Glyphs of the current captcha font (rows joined by '/', '#' = black pixel)
const CAPTCHA_GLYPHS = {
    '0': '...##.../..####../.##..##./##....##/##....##/##....##/##....##/.##..##./..####../...##...',
    '1': '..##../.###../####../..##../..##../..##../..##../..##../..##../######',
    '2': '..####../.##..##./##....##/......##/.....##./....##../...##.../..##..../.##...../########',
    '3': '.#####../##...##./......##/.....##./...###../.....##./......##/......##/##...##./.#####..',
    '4': '.....##./....###./...####./..##.##./.##..##./##...##./########/.....##./.....##./.....##.',
    '5': '#######./##....../##....../##.###../###..##./......##/......##/##....##/.##..##./..####..',
    '6': '..####../.##..##./##....#./##....../##.###../###..##./##....##/##....##/.##..##./..####..',
    '7': '########/......##/......##/.....##./....##../...##.../..##..../.##...../##....../##......',
    '8': '..####../.##..##./##....##/.##..##./..####../.##..##./##....##/##....##/.##..##./..####..',
    '9': '..####../.##..##./##....##/##....##/.##..###/..###.##/......##/.#....##/.##..##./..####..',
};

class SpeechmaTtsEngine {
    /**
     * Resolve and normalize voice identifier
     */
    static resolveVoice(voice) {
        if (!voice) return 'voice-107';
        voice = String(voice).trim();
        if (/^\d+$/.test(voice)) return `voice-${voice}`;
        if (/^voice-\d+$/i.test(voice)) return voice.toLowerCase();
        // Fallback for legacy voice IDs
        return 'voice-107';
    }

    /**
     * Pure Node.js PNG decoder for Speechma 130x36 captcha images
     */
    static decodePng(buffer) {
        let offset = 8;
        let width = 0, height = 0, colorType = 0;
        const idatBuffers = [];

        while (offset < buffer.length) {
            const length = buffer.readUInt32BE(offset);
            const type = buffer.toString('ascii', offset + 4, offset + 8);
            if (type === 'IHDR') {
                width = buffer.readUInt32BE(offset + 8);
                height = buffer.readUInt32BE(offset + 12);
                colorType = buffer[offset + 17];
            } else if (type === 'IDAT') {
                idatBuffers.push(buffer.subarray(offset + 8, offset + 8 + length));
            } else if (type === 'IEND') {
                break;
            }
            offset += 12 + length;
        }

        const compressed = Buffer.concat(idatBuffers);
        const uncompressed = zlib.inflateSync(compressed);
        const bytesPerPixel = colorType === 6 ? 4 : (colorType === 2 ? 3 : 1);
        const stride = 1 + width * bytesPerPixel;
        const pixels = new Uint8Array(width * height);

        let prevLine = new Uint8Array(width * bytesPerPixel);
        for (let y = 0; y < height; y++) {
            const lineOffset = y * stride;
            const filter = uncompressed[lineOffset];
            const lineData = uncompressed.subarray(lineOffset + 1, lineOffset + stride);
            const currentLine = new Uint8Array(width * bytesPerPixel);

            for (let i = 0; i < lineData.length; i++) {
                const raw = lineData[i];
                const a = i >= bytesPerPixel ? currentLine[i - bytesPerPixel] : 0;
                const b = prevLine[i];
                const c = i >= bytesPerPixel ? prevLine[i - bytesPerPixel] : 0;

                if (filter === 0) currentLine[i] = raw;
                else if (filter === 1) currentLine[i] = (raw + a) & 0xFF;
                else if (filter === 2) currentLine[i] = (raw + b) & 0xFF;
                else if (filter === 3) currentLine[i] = (raw + Math.floor((a + b) / 2)) & 0xFF;
                else if (filter === 4) {
                    const p = a + b - c;
                    const pa = Math.abs(p - a);
                    const pb = Math.abs(p - b);
                    const pc = Math.abs(p - c);
                    const pr = (pa <= pb && pa <= pc) ? a : ((pb <= pc) ? b : c);
                    currentLine[i] = (raw + pr) & 0xFF;
                }
            }
            prevLine = currentLine;

            for (let x = 0; x < width; x++) {
                let luma = 255;
                if (bytesPerPixel >= 3) {
                    const r = currentLine[x * bytesPerPixel];
                    const g = currentLine[x * bytesPerPixel + 1];
                    const b = currentLine[x * bytesPerPixel + 2];
                    luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
                } else {
                    luma = currentLine[x];
                }
                pixels[y * width + x] = luma;
            }
        }

        return { width, height, pixels };
    }

    /**
     * Solves Speechma 5-digit numeric captcha in <1ms.
     * Current style (since October 2026): black pixel-font digits at varying heights over a light grid with
     * gray strike lines. Only black pixels are kept, the 5 digits are found as column runs and matched against
     * the font's exact glyphs. The older fixed-position style is still read below as a fallback.
     */
    static solveCaptcha(pngBuffer) {
        const decoded = SpeechmaTtsEngine.decodePng(pngBuffer);
        const glyphCode = SpeechmaTtsEngine.solveGlyphCaptcha(decoded);
        if (glyphCode) return glyphCode;
        const { width, height, pixels } = decoded;
        const code = [];

        for (const x of DIGIT_X_OFFSETS) {
            const boxRows = [];
            for (let y = 13; y < 24; y++) {
                let val = 0;
                if (y < height) {
                    for (let dx = 0; dx < 9; dx++) {
                        const px = x + dx;
                        const isDark = (px < width && pixels[y * width + px] < 140) ? 1 : 0;
                        val = (val << 1) | isDark;
                    }
                }
                boxRows.push(val);
            }

            let bestDigit = null;
            let bestDist = 999;
            for (const [digit, targetRows] of Object.entries(DIGIT_BITMASKS)) {
                let dist = 0;
                for (let r = 0; r < 11; r++) {
                    const xor = boxRows[r] ^ targetRows[r];
                    dist += xor.toString(2).split('1').length - 1;
                }
                if (dist < bestDist) {
                    bestDist = dist;
                    bestDigit = digit;
                    if (dist === 0) break;
                }
            }
            if (bestDigit !== null) code.push(bestDigit);
        }

        return code.join('');
    }

    /** The current captcha style: 5 black glyphs; null if it does not look like one */
    static solveGlyphCaptcha({ width, height, pixels }) {
        const dark = (x, y) => pixels[y * width + x] < 90;
        const runs = [];
        let start = -1;
        for (let x = 0; x <= width; x++) {
            let on = false;
            if (x < width) for (let y = 0; y < height && !on; y++) on = dark(x, y);
            if (on && start < 0) start = x;
            if (!on && start >= 0) { runs.push([start, x - 1]); start = -1; }
        }
        if (runs.length !== 5) return null;
        let code = '';
        for (const [x0, x1] of runs) {
            let y0 = height, y1 = -1;
            for (let x = x0; x <= x1; x++) for (let y = 0; y < height; y++) if (dark(x, y)) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
            const rows = [];
            for (let y = y0; y <= y1; y++) { let r = ''; for (let x = x0; x <= x1; x++) r += dark(x, y) ? '#' : '.'; rows.push(r); }
            const key = rows.join('/');
            let best = null, bestDist = Infinity;
            for (const [digit, glyph] of Object.entries(CAPTCHA_GLYPHS)) {
                if (glyph === key) { best = digit; bestDist = 0; break; }
                // Same-size glyphs differ only where a pixel was hidden: count the differences
                if (glyph.length !== key.length) continue;
                let dist = 0;
                for (let i = 0; i < key.length; i++) if (glyph[i] !== key[i]) dist++;
                if (dist < bestDist) { bestDist = dist; best = digit; }
            }
            if (best === null || bestDist > 6) return null;
            code += best;
        }
        return code;
    }

    static httpRequest(url, options = {}, postData = null) {
        return new Promise((resolve, reject) => {
            const u = new URL(url);
            const reqOpts = {
                hostname: u.hostname,
                path: u.pathname + u.search,
                method: options.method || 'GET',
                headers: options.headers || {},
                timeout: 30000
            };
            const req = https.request(reqOpts, (res) => {
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => {
                    const body = Buffer.concat(chunks);
                    const cookies = (res.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ');
                    resolve({ statusCode: res.statusCode, headers: res.headers, cookies, body });
                });
            });
            req.on('timeout', () => {
                req.destroy(new Error('Speechma request timeout'));
            });
            req.on('error', reject);
            if (postData) req.write(postData);
            req.end();
        });
    }

    /**
     * Synthesize speech text to MP3 file
     * @param {string} text
     * @param {string} voice - e.g. "voice-107", "voice-110"
     * @param {string} outputPath - destination .mp3 file path
     * @param {object} options - { pitch: 0, rate: 0 }
     * @returns {Promise<{ filePath: string, duration: number, wordTimestamps: Array }>}
     */
    static async synthesize(text, voice = 'voice-107', outputPath, options = {}) {
        if (!text || !text.trim()) {
            throw new Error('Empty text passed to Speechma TTS engine');
        }

        const cleanText = text.trim();
        const resolvedVoice = SpeechmaTtsEngine.resolveVoice(voice);
        const dir = path.dirname(outputPath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

        // speechma.com could not be reached a moment ago: fail at once so the caller moves to its fallback
        if (Date.now() < SpeechmaTtsEngine.unreachableUntil) {
            throw new Error('Speechma is not answering right now; using the next voice engine');
        }

        const maxRetries = 5;
        let lastError = null;

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            try {
                const ts = Date.now();
                const rand = Math.random().toString(36).substring(2, 11);
                const rid = `${ts}_${rand}`;

                const headers = {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                    'Origin': 'https://speechma.com',
                    'Referer': 'https://speechma.com/english',
                    'Accept': '*/*'
                };

                // 1. Fetch Captcha Challenge
                const capRes = await SpeechmaTtsEngine.httpRequest(`https://speechma.com/com.api/captcha/captcha.php?t=${ts}&r=${rand}`, { headers });
                if (!capRes.body || capRes.body.length < 100) {
                    throw new Error('Empty captcha challenge received');
                }
                const cookies = capRes.cookies;
                // Since October 2026 the challenge is JSON: { img: "data:image/png;base64,...", token }
                let captchaPng = capRes.body;
                let captchaToken = null;
                if (capRes.body[0] === 0x7B) {
                    const challenge = JSON.parse(capRes.body.toString('utf8'));
                    if (!challenge.img || !challenge.token) throw new Error('Captcha challenge without an image');
                    captchaPng = Buffer.from(String(challenge.img).split(',').pop(), 'base64');
                    captchaToken = challenge.token;
                }

                // 2. Solve Captcha Challenge
                const code = SpeechmaTtsEngine.solveCaptcha(captchaPng);
                if (code.length !== 5) {
                    throw new Error(`Captcha solver returned invalid length: ${code}`);
                }

                // 3. Verify Captcha
                const verifyPayload = JSON.stringify(captchaToken ? { code, token: captchaToken } : { code, requestId: rid });
                const verifyRes = await SpeechmaTtsEngine.httpRequest('https://speechma.com/com.api/captcha/captcha.php', {
                    method: 'POST',
                    headers: {
                        ...headers,
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(verifyPayload),
                        'Cookie': cookies
                    }
                }, verifyPayload);

                const verifyJson = JSON.parse(verifyRes.body.toString('utf8'));
                if (!verifyJson.success) {
                    throw new Error(`Captcha verification rejected: ${verifyRes.body.toString()}`);
                }

                // 4. Request TTS Audio
                const pitch = parseInt(options.pitch || 0, 10);
                const rate = parseInt(options.rate || 0, 10);
                const ttsPayload = JSON.stringify({
                    text: cleanText,
                    voice: resolvedVoice,
                    pitch: Math.min(10, Math.max(-10, pitch)),
                    rate: Math.min(10, Math.max(-10, rate)),
                    // The verified captcha's one-time pass (new flow)
                    ...(verifyJson.pass ? { captcha_pass: verifyJson.pass } : {})
                });

                const postTts = (body) => SpeechmaTtsEngine.httpRequest('https://speechma.com/com.api/tts-api.php', {
                    method: 'POST',
                    headers: {
                        ...headers,
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(body),
                        'Cookie': cookies
                    }
                }, body);
                let ttsRes = await postTts(ttsPayload);
                // Since October 2026 the voice is made as a job: { status: "processing", job_token, poll_interval },
                // polled until the audio comes back (the website gives up after about 3 minutes)
                const pollStart = Date.now();
                for (let polls = 0; ttsRes.body.length && ttsRes.body[0] === 0x7B; polls++) {
                    let job;
                    try { job = JSON.parse(ttsRes.body.toString('utf8')); } catch (e) { break; }
                    if (job.retry_after) {
                        await new Promise(r => setTimeout(r, Math.min(30, Number(job.retry_after) || 5) * 1000));
                        ttsRes = await postTts(ttsPayload);
                        continue;
                    }
                    if (job.status !== 'processing' || !job.job_token) break;
                    if (Date.now() - pollStart > 170000 || polls > 200) throw new Error('Speechma took too long to make the voice');
                    await new Promise(r => setTimeout(r, Math.max(800, (Number(job.poll_interval) || 1.5) * 1000)));
                    ttsRes = await postTts(JSON.stringify({ action: 'poll', job_token: job.job_token }));
                }

                const contentType = ttsRes.headers['content-type'] || '';
                const isAudio = contentType.includes('audio/') || contentType.includes('mpeg') ||
                    (ttsRes.body.length > 2 && ttsRes.body[0] === 0xFF && (ttsRes.body[1] & 0xE0) === 0xE0) ||
                    ttsRes.body.toString('ascii', 0, 3) === 'ID3';

                if (!isAudio || ttsRes.body.length < 500) {
                    throw new Error(`TTS API returned non-audio response: ${ttsRes.body.toString('utf8').slice(0, 150)}`);
                }

                try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
                fs.writeFileSync(outputPath, ttsRes.body);

                // Optional Studio Tail Padding
                const tempPadPath = outputPath.replace(/\.mp3$/i, '_padded.mp3');
                try {
                    try { if (fs.existsSync(tempPadPath)) fs.unlinkSync(tempPadPath); } catch (_) {}
                    await execFileAsync(ffmpegPath, ['-y', '-v', 'error', '-i', outputPath, '-af', 'apad=pad_dur=0.35', tempPadPath], { windowsHide: true, timeout: 120000 });
                    if (fs.existsSync(tempPadPath) && fs.statSync(tempPadPath).size > 500) {
                        try { fs.unlinkSync(outputPath); } catch (_) {}
                        fs.renameSync(tempPadPath, outputPath);
                    }
                } catch(e) {
                    // Ignore padding failure, original audio is fine
                } finally {
                    try { if (fs.existsSync(tempPadPath)) fs.unlinkSync(tempPadPath); } catch (_) {}
                }

                // Probe accurate duration via ffprobe
                let duration = 0;
                try {
                    const probe = String((await execFileAsync(ffprobePath, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outputPath], { encoding: 'utf8', windowsHide: true, timeout: 120000 })).stdout || '').trim();
                    duration = parseFloat(probe) || 0;
                } catch(e) {
                    duration = Math.max(1.0, (cleanText.split(/\s+/).length * 0.35) + 0.35);
                }

                // Calculate word timestamps proportionally
                const words = cleanText.split(/\s+/).filter(Boolean);
                const wordTimestamps = [];
                if (words.length > 0 && duration > 0) {
                    const totalChars = words.reduce((acc, w) => acc + w.length + 1, 0);
                    let currentMs = 0;
                    const durationMs = Math.round(duration * 1000);

                    for (const word of words) {
                        const wordWeight = (word.length + 1) / totalChars;
                        const wordDurMs = Math.max(80, Math.round(durationMs * wordWeight));
                        wordTimestamps.push({
                            word,
                            offsetMs: currentMs,
                            durationMs: wordDurMs
                        });
                        currentMs += wordDurMs;
                    }
                }

                return {
                    filePath: outputPath,
                    duration: Math.max(0.5, duration),
                    wordTimestamps
                };

            } catch(err) {
                lastError = err;
                const reason = SpeechmaTtsEngine.describeError(err);
                console.warn(`[SpeechmaTTS] Attempt ${attempt}/${maxRetries} failed: ${reason}`);
                // The site itself is down or blocked: more attempts only cost ~20s each
                if (SpeechmaTtsEngine.isNetworkError(err)) {
                    SpeechmaTtsEngine.unreachableUntil = Date.now() + UNREACHABLE_PAUSE_MS;
                    throw new Error(`Speechma is unreachable (${reason})`);
                }
                await new Promise(r => setTimeout(r, 400 * attempt));
            }
        }

        // Every attempt failed (the site changed or is refusing us): later scenes go straight to the
        // next voice engine for a while instead of spending ~20 s each on the same failures
        SpeechmaTtsEngine.unreachableUntil = Date.now() + FAILING_PAUSE_MS;
        throw new Error(`Speechma TTS synthesis failed after ${maxRetries} attempts: ${lastError ? SpeechmaTtsEngine.describeError(lastError) : 'Unknown error'}`);
    }

    /**
     * Readable reason: Node's connection timeouts are AggregateErrors with an empty message
     */
    static describeError(err) {
        if (!err) return 'Unknown error';
        if (err.message) return err.message;
        const inner = Array.isArray(err.errors) ? err.errors.map(e => e.code || e.message).filter(Boolean) : [];
        return [err.code || err.name, inner.length ? `(${[...new Set(inner)].join(', ')})` : ''].filter(Boolean).join(' ') || 'Unknown error';
    }

    static isNetworkError(err) {
        const codes = [err && err.code, ...((err && Array.isArray(err.errors)) ? err.errors.map(e => e.code) : [])];
        return codes.some(c => NETWORK_ERROR_CODES.has(c)) || /Speechma request timeout/.test((err && err.message) || '');
    }
}

// Connection-level failures: speechma.com is down or blocked on this network
const NETWORK_ERROR_CODES = new Set(['ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH']);
// After a network failure, skip Speechma for this long before trying it again
const UNREACHABLE_PAUSE_MS = 5 * 60 * 1000;
const FAILING_PAUSE_MS = 3 * 60 * 1000;
SpeechmaTtsEngine.unreachableUntil = 0;

module.exports = SpeechmaTtsEngine;
