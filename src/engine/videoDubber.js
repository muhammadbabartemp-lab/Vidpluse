/**
 * VidPulse AI - Video Dubber
 * Any video (YouTube link via yt-dlp, or a file from the PC) -> transcript (local whisper) ->
 * translation (AI engine) -> new voice per sentence, fitted to the original timing -> MP4 with the
 * original picture, the original sound quietly underneath and the new voice on top.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const config = require('../../config');
const binaries = require('../utils/binaries');
const SttAligner = require('./sttAligner');
const VoiceEngine = require('./voiceEngine');

const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
const YTDLP_SUMS = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS';

// ROUND 56: yt-dlp is resolved once per process. Among PATH, bundled and
// app-managed copies the newest `--version` wins; a probe never runs twice.
let ytdlpResolvedPath = null;

/** "2026.11.23" -> [2026, 11, 23]; segments that are not integers are dropped. */
function parseVersion(text) {
    return String(text || '').trim().split('.').map((part) => parseInt(part, 10))
        .filter((n) => Number.isFinite(n));
}

/** Compare two integer version arrays; the shorter one is padded with zeros. */
function compareVersions(a, b) {
    const length = Math.max(a.length, b.length);
    for (let i = 0; i < length; i++) {
        const diff = (a[i] || 0) - (b[i] || 0);
        if (diff) return diff;
    }
    return 0;
}

/** One `--version` probe (4 s). Resolves the parsed version, or null on any failure. */
function probeYtDlpVersion(exe) {
    return new Promise((resolve) => {
        try {
            execFile(exe, ['--version'], { windowsHide: true, timeout: 4000 }, (err, out) => {
                const parsed = err ? [] : parseVersion(out);
                resolve(parsed.length ? parsed : null);
            });
        } catch (_) { resolve(null); }
    });
}

function stopIfAsked(check) { if (check) check(); }

function download(url, dest) {
    return new Promise((resolve, reject) => {
        const get = (u, hops) => https.get(u, { headers: { 'User-Agent': 'VidPulse-Desktop' } }, (res) => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 6) { res.resume(); return get(res.headers.location, hops + 1); }
            if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
            const out = fs.createWriteStream(dest);
            res.pipe(out);
            out.on('finish', () => out.close(resolve));
            out.on('error', reject);
        }).on('error', reject);
        get(url, 0);
    });
}

function run(exe, args, { onLine = null, cwd = undefined, timeoutMs = 0, check = null } = {}) {
    return new Promise((resolve, reject) => {
        const p = spawn(exe, args, { windowsHide: true, cwd });
        let err = '';
        let timer = timeoutMs ? setTimeout(() => { try { p.kill(); } catch (_) {} reject(new Error(`${path.basename(exe)} timed out`)); }, timeoutMs) : null;
        const feed = (d) => {
            const s = d.toString();
            err = (err + s).slice(-3000);
            if (onLine) s.split(/\r|\n/).forEach(l => { if (l.trim()) { try { onLine(l); } catch (e) { try { p.kill(); } catch (_) {} reject(e); } } });
        };
        p.stdout.on('data', feed);
        p.stderr.on('data', feed);
        p.on('error', (e) => { clearTimeout(timer); reject(e); });
        p.on('close', (code) => {
            clearTimeout(timer);
            try { stopIfAsked(check); } catch (e) { return reject(e); }
            code === 0 ? resolve(err) : reject(new Error(err.trim().split('\n').filter(Boolean).pop() || `${path.basename(exe)} exited with ${code}`));
        });
    });
}

function probe(file) {
    return new Promise((resolve) => {
        execFile(binaries.ffprobePath, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name', '-of', 'json', file], { windowsHide: true }, (e, out) => {
            try {
                const j = JSON.parse(out);
                resolve({ duration: parseFloat(j.format.duration) || 0, hasAudio: (j.streams || []).some(s => s.codec_type === 'audio'), vcodec: ((j.streams || []).find(s => s.codec_type === 'video') || {}).codec_name || '' });
            } catch (_) { resolve({ duration: 0, hasAudio: false }); }
        });
    });
}

class VideoDubber {
    /** yt-dlp: newest installed copy (PATH, bundled or app data), else one downloaded to the app's data folder (checksum-verified on first use) */
    static async ytDlp(onStatus = () => {}) {
        if (ytdlpResolvedPath && fs.existsSync(ytdlpResolvedPath)) return ytdlpResolvedPath;
        // ROUND 49: prefer an already installed yt-dlp. Autopilot transcript
        // research must not trigger a 23 MB download when the tool is present.
        // ROUND 56: collect every installed copy (PATH, bundled, app-managed)
        // and pick the newest by `--version`; when no probe answers, keep the
        // previous first-found order.
        const candidates = [];
        for (const dir of String(process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
            for (const name of ['yt-dlp.exe', 'yt-dlp.cmd', 'yt-dlp']) {
                const candidate = path.join(dir, name);
                try { if (fs.existsSync(candidate) && candidates.indexOf(candidate) < 0) candidates.push(candidate); } catch (_) {}
            }
        }
        const bundled = path.join(binaries.binRoot || '', 'ytdlp', 'yt-dlp.exe');
        if (fs.existsSync(bundled) && candidates.indexOf(bundled) < 0) candidates.push(bundled);
        const own = path.join(config.paths.userData, 'tools', 'yt-dlp.exe');
        if (fs.existsSync(own) && candidates.indexOf(own) < 0) candidates.push(own);
        if (candidates.length) {
            let best = 0;
            if (candidates.length > 1) {
                const versions = await Promise.all(candidates.map(probeYtDlpVersion));
                best = -1;
                versions.forEach((version, index) => {
                    if (version && (best < 0 || compareVersions(version, versions[best]) > 0)) best = index;
                });
                if (best < 0) best = 0;
            }
            ytdlpResolvedPath = candidates[best];
            return ytdlpResolvedPath;
        }
        onStatus('Getting the YouTube downloader (one time, about 23 MB)...');
        fs.mkdirSync(path.dirname(own), { recursive: true });
        const tmp = own + '.part', sums = own + '.sums';
        await download(YTDLP_URL, tmp);
        await download(YTDLP_SUMS, sums);
        const want = (fs.readFileSync(sums, 'utf8').split('\n').find(l => / yt-dlp\.exe$/.test(l.trim())) || '').split(/\s+/)[0];
        const got = crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex');
        fs.unlinkSync(sums);
        if (!want || want !== got) { try { fs.unlinkSync(tmp); } catch (_) {} throw new Error('The YouTube downloader could not be verified. Please upload the video file instead.'); }
        fs.renameSync(tmp, own);
        ytdlpResolvedPath = own;
        return own;
    }

    /** Title, channel, length and thumbnail of a YouTube link (no download) */
    static async info(url) {
        if (!/^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(String(url || '').trim())) throw new Error('Please paste a valid YouTube link.');
        const exe = await VideoDubber.ytDlp();
        const out = await new Promise((resolve, reject) => {
            execFile(exe, ['--no-playlist', '--skip-download', '--no-warnings', '--print', '%(title)s\t%(channel)s\t%(duration)s\t%(thumbnail)s', String(url).trim()],
                { windowsHide: true, timeout: 45000, maxBuffer: 1024 * 1024 }, (e, so, se) => e ? reject(new Error((String(se || e.message).trim().split('\n').pop() || 'Could not read this link').slice(0, 160))) : resolve(String(so)));
        });
        const [title, channel, duration, thumbnail] = out.trim().split('\n').pop().split('\t');
        return { title, channel: channel === 'NA' ? '' : channel, duration: parseFloat(duration) || 0, thumbnail: thumbnail === 'NA' ? '' : thumbnail };
    }

    /** Fast YouTube download (parallel fragments), best quality up to 1080p, merged to MP4 */
    static async fetchYoutube(url, workDir, onProgress, check) {
        if (!/^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(String(url || '').trim())) throw new Error('Please paste a valid YouTube link.');
        const exe = await VideoDubber.ytDlp((m) => onProgress(2, m));
        const out = path.join(workDir, 'source.%(ext)s');
        const args = [
            '--no-playlist', '--no-part', '--newline', '--no-mtime',
            '-N', '8',                                   // parallel fragment downloads (IDM-style)
            '--http-chunk-size', '10M',
            '-f', 'bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080][vcodec^=avc1]+ba/b[height<=1080][vcodec^=avc1]/bv*[height<=1080]+ba/b[height<=1080]/b',
            '--merge-output-format', 'mp4',
            '--ffmpeg-location', path.dirname(binaries.ffmpegPath),
            '-o', out, String(url).trim()
        ];
        await run(exe, args, {
            check, timeoutMs: 60 * 60 * 1000,
            onLine: (l) => {
                stopIfAsked(check);
                const m = l.match(/\[download\]\s+([\d.]+)%.*?(?:at\s+([^\s]+))?/);
                if (m) onProgress(3 + Math.round(parseFloat(m[1]) * 0.22), `Downloading video... ${Math.round(parseFloat(m[1]))}%${m[2] ? ` (${m[2]})` : ''}`);
            }
        }).catch((e) => { throw new Error(`YouTube download failed (${String(e.message).slice(0, 160)}). Download the video yourself and use "Upload a video" instead.`); });
        const file = fs.readdirSync(workDir).map(f => path.join(workDir, f)).find(f => /^source\.(mp4|mkv|webm|mov)$/i.test(path.basename(f)));
        if (!file) throw new Error('The YouTube video could not be saved. Use "Upload a video" instead.');
        return file;
    }

    /** Words -> sentence segments with start/end, split on sentence ends, long pauses or ~14 s */
    static segments(words) {
        const segs = [];
        let cur = null;
        for (let i = 0; i < words.length; i++) {
            const w = words[i];
            const gap = cur ? w.start - cur.end : 0;
            if (!cur || gap > 0.8 || cur.end - cur.start > 14) {
                if (cur) segs.push(cur);
                cur = { start: w.start, end: w.end, text: w.word };
            } else {
                cur.text += ' ' + w.word;
                cur.end = w.end;
            }
            if (/[.!?۔؟。！？]$/.test(w.word) && cur.end - cur.start > 2.5) { segs.push(cur); cur = null; }
        }
        if (cur) segs.push(cur);
        return segs.filter(s => s.text.trim());
    }

    static async translate(texts, lang, onProgress) {
        const LS = require('./languageSupport');
        const AntigravityManager = require('./antigravityManager');
        const name = LS.languageName ? LS.languageName(lang) : lang;
        const out = [];
        for (let i = 0; i < texts.length; i += 30) {
            const part = texts.slice(i, i + 30);
            onProgress(i, texts.length, name);
            // Numbered items (an object keyed by index) survive the model merging or splitting lines
            const ask = async (items) => {
                const input = {};
                items.forEach(([k, t]) => { input[k] = t; });
                const res = await AntigravityManager.chatCompletion({
                    temperature: 0.3, max_tokens: 8000,
                    messages: [
                        { role: 'system', content: `Translate every value into natural spoken ${name} for a dubbed voiceover. Keep the meaning, names and numbers; keep each line about as short as the original so it fits the same time. Reply with ONLY a JSON object with exactly the same keys.` },
                        { role: 'user', content: JSON.stringify(input) }
                    ]
                });
                const m = String(res.content || '').match(/\{[\s\S]*\}/);
                return m ? JSON.parse(m[0]) : {};
            };
            const result = {};
            let lastErr = null;
            for (let a = 0; a < 3; a++) {
                const missing = part.map((t, j) => [String(i + j), t]).filter(([k]) => typeof result[k] !== 'string' || !result[k].trim());
                if (!missing.length) break;
                try { Object.assign(result, await ask(a < 2 ? missing : missing.slice(0, 5))); }
                catch (e) { lastErr = e; }
            }
            const arr = part.map((t, j) => result[String(i + j)]);
            if (arr.some(t => typeof t !== 'string' || !t.trim())) {
                throw new Error(lastErr ? `Translation failed: ${lastErr.message}. Check that the AI engine is connected (Connect Accounts).` : 'Translation came back incomplete. Please try again.');
            }
            out.push(...arr);
        }
        return out;
    }

    /**
     * @param {object} opts { url | file, lang, voiceId, workDir, onProgress(percent, message), check() }
     * @returns {Promise<{videoPath, thumbnailPath, duration, title}>}
     */
    static async dub({ url = null, file = null, lang, voiceId, workDir, title = '', onProgress = () => {}, check = null }) {
        fs.mkdirSync(workDir, { recursive: true });
        const LS = require('./languageSupport');
        const info = LS.normalizeLanguage(lang);
        if (!info || !info.locale) throw new Error(`Unknown language: ${lang}`);
        const voice = voiceId || LS.defaultEdgeVoice(info.locale, 'male');

        // 1. Source video
        let source = file;
        if (url) source = await VideoDubber.fetchYoutube(url, workDir, onProgress, check);
        if (!source || !fs.existsSync(source)) throw new Error('Video file not found.');
        const meta = await probe(source);
        if (!meta.hasAudio) throw new Error('This video has no sound to dub.');
        stopIfAsked(check);

        // 2. Transcript with timings (on this PC)
        onProgress(26, 'Transcribing the original speech...');
        const words = await SttAligner.transcribeWords(source, workDir, (p) => onProgress(26 + Math.round(p * 0.2), `Transcribing the original speech... ${p}%`), {});
        const segs = VideoDubber.segments(words || []);
        if (!segs.length) throw new Error('No speech was found in this video.');
        stopIfAsked(check);

        // 3. Translation
        const translated = await VideoDubber.translate(segs.map(s => s.text), info.lang, (done, total, name) => onProgress(47 + Math.round((done / total) * 10), `Translating to ${name}...`));
        stopIfAsked(check);

        // 4. New voice per segment
        const scenes = segs.map((s, i) => ({ scene_number: i + 1, narration: translated[i] }));
        let voiced = 0;
        await VoiceEngine.synthesizeAll(scenes, {
            voiceId: voice, workDir, lang: info.lang, language: info.lang,
            providers: { primary: VoiceEngine.isEdgeVoice && VoiceEngine.isEdgeVoice(voice) ? 'edge' : 'speechma', secondary: 'edge', enabled: ['edge', 'speechma'] },
            log: (m) => console.warn(`[Dub] ${m}`),
            onScene: () => { stopIfAsked(check); onProgress(58 + Math.round((++voiced / scenes.length) * 27), `Recording the new voice: ${voiced} of ${scenes.length}`); }
        });
        const usable = scenes.map((s, i) => ({ ...segs[i], audio: s.localAudioPath, dur: s.duration })).filter(s => s.audio && fs.existsSync(s.audio));
        if (!usable.length) throw new Error('The new voice could not be made. Try another voice.');

        // 5. Fit each clip into its time slot (speed up to 1.6x if longer) and mix over the original sound
        onProgress(87, 'Mixing the new voice with the video...');
        const total = meta.duration;
        const inputs = [];
        const chains = [];
        usable.forEach((s, i) => {
            const next = usable[i + 1];
            const slot = Math.max(0.6, (next ? next.start : total) - s.start - 0.05);
            const speed = Math.min(1.6, Math.max(1, (s.dur || slot) / slot));
            inputs.push('-i', s.audio);
            const delay = Math.max(0, Math.round(s.start * 1000));
            chains.push(`[${i + 1}:a]aresample=44100,${speed > 1.01 ? `atempo=${speed.toFixed(3)},` : ''}atrim=0:${slot.toFixed(3)},adelay=${delay}|${delay}[v${i}]`);
        });
        const voices = usable.map((_, i) => `[v${i}]`).join('');
        // Original sound: silent wherever someone speaks (so the old voice never mixes with the new one),
        // quiet background between sentences (music/ambience)
        const spans = segs.map(s => `between(t,${Math.max(0, s.start - 0.25).toFixed(2)},${(s.end + 0.25).toFixed(2)})`);
        const bedFilter = spans.length && spans.length <= 400 ? `volume='if(${spans.join('+')},0,0.18)':eval=frame` : 'volume=0';
        const graph = `${chains.join(';')};${voices}amix=inputs=${usable.length}:normalize=0:dropout_transition=0[voice];`
            + `[0:a]aresample=44100,${bedFilter}[bed];[bed][voice]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95[out]`;
        const graphFile = path.join(workDir, 'dub_graph.txt');
        fs.writeFileSync(graphFile, graph);
        const outDir = config.paths.output;
        fs.mkdirSync(outDir, { recursive: true });
        const safe = String(title || path.basename(source, path.extname(source))).replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'Dubbed video';
        const videoPath = path.join(outDir, `${safe} - ${info.lang.toUpperCase()} dub ${Date.now().toString(36)}.mp4`);
        await run(binaries.ffmpegPath, ['-y', '-v', 'error', '-i', source, ...inputs, '-/filter_complex', graphFile,
            '-map', '0:v:0', '-map', '[out]', ...(/^(h264|avc1?)$/i.test(meta.vcodec) ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p']), '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', videoPath], { check, timeoutMs: Math.max(600000, total * 4000) });

        // 6. Thumbnail
        const thumbnailPath = videoPath.replace(/\.mp4$/i, '_thumb.jpg');
        await run(binaries.ffmpegPath, ['-y', '-v', 'error', '-ss', String(Math.min(5, total / 3)), '-i', videoPath, '-frames:v', '1', '-vf', 'scale=640:-2', thumbnailPath]).catch(() => {});
        return { videoPath, thumbnailPath: fs.existsSync(thumbnailPath) ? thumbnailPath : null, duration: total, segments: usable.length };
    }
}

module.exports = VideoDubber;
