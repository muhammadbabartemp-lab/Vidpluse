/**
 * VidPulse AI - Niche Copier
 * A YouTube link -> metadata + transcript (YouTube subtitles, else the first minutes transcribed on
 * this PC) -> one AI call that describes the channel's formula (hook, structure, pacing, visuals) and
 * the closest app settings. Saved niches live in userData/niches.json. writeScript() writes a new,
 * original script for another topic in the same style.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const config = require('../../config');
const binaries = require('../utils/binaries');

const YT_RE = /^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i;
const IMAGE_SOURCES = ['web', 'stock_images', 'videos', 'ai_images', 'ai_videos'];
const PACING = { '1': 'Fast (1-3 words per visual)', '2': 'Dynamic (4-6 words per visual)', '0': 'Whole sentence per visual' };

function exec(exe, args, { timeout = 120000, cwd } = {}) {
    return new Promise((resolve, reject) => {
        execFile(exe, args, { windowsHide: true, timeout, cwd, maxBuffer: 64 * 1024 * 1024 }, (e, so, se) => {
            if (e) return reject(new Error((String(se || e.message).trim().split('\n').filter(Boolean).pop() || 'failed').slice(0, 200)));
            resolve(String(so));
        });
    });
}

/** Storyboard sheets (many small frames each) from the start, middle and end; the thumbnail if none */
function frameUrls(j) {
    const sb = (j.formats || []).filter(f => /^sb\d/.test(f.format_id || '') && Array.isArray(f.fragments) && f.fragments.length).sort((a, b) => (b.width || 0) - (a.width || 0))[0];
    if (sb) {
        const fr = sb.fragments, n = fr.length;
        return [...new Set([0, Math.floor(n / 2), n - 1])].map(i => fr[i].url || (sb.fragment_base_url || '') + fr[i].path).filter(Boolean).slice(0, 3);
    }
    return j.thumbnail ? [j.thumbnail] : [];
}

/** Frames as data URLs for the AI (skips any that fail) */
async function loadFrames(urls) {
    const out = await Promise.all((urls || []).map(async (u) => {
        try {
            const res = await fetch(u, { signal: AbortSignal.timeout(10000) });
            if (!res.ok) return null;
            const buf = Buffer.from(await res.arrayBuffer());
            const type = /webp/i.test(res.headers.get('content-type') || u) ? 'image/webp' : 'image/jpeg';
            return buf.length > 1000 && buf.length < 4e6 ? `data:${type};base64,${buf.toString('base64')}` : null;
        } catch (_) { return null; }
    }));
    return out.filter(Boolean);
}

function nichesFile() { return path.join(config.paths.userData, 'niches.json'); }

/** VTT -> plain text, without timing lines, tags and the rolling duplicates of auto captions */
function vttToText(vtt) {
    const out = [];
    let last = '';
    for (let line of String(vtt).split(/\r?\n/)) {
        line = line.trim();
        if (!line || /^WEBVTT|^Kind:|^Language:|^NOTE|^STYLE|-->/.test(line) || /^\d+$/.test(line)) continue;
        line = line.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
        if (!line || line === last) continue;
        if (last && line.startsWith(last)) { out[out.length - 1] = line; last = line; continue; }
        out.push(line);
        last = line;
    }
    return out.join(' ').replace(/\s+/g, ' ').trim();
}

/** Start, middle and end of a long transcript, within the limit */
function sample(text, max = 6000) {
    const t = String(text || '').trim();
    if (t.length <= max) return t;
    const part = Math.floor((max - 20) / 3);
    const mid = Math.floor(t.length / 2 - part / 2);
    return `${t.slice(0, part)} [...] ${t.slice(mid, mid + part)} [...] ${t.slice(t.length - part)}`;
}

/** First JSON object in an AI reply (code fences and chatter around it are ignored) */
function parseJson(text) {
    const s = String(text || '').replace(/```(?:json)?/gi, '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('The AI reply had no JSON.');
    return JSON.parse(s.slice(a, b + 1));
}

async function ai(messages, max_tokens) {
    const AG = require('./antigravityManager');
    const res = await AG.chatCompletion({ messages, temperature: 0.5, max_tokens });
    return (res && res.content) || '';
}

class NicheCopier {
    /** Full metadata of a YouTube video (no download) */
    static async metadata(url) {
        const exe = await require('./videoDubber').ytDlp();
        const out = await exec(exe, ['--no-playlist', '--skip-download', '--no-warnings', '-J', url], { timeout: 60000 });
        const j = JSON.parse(out);
        return {
            id: j.id, title: j.title || '', description: String(j.description || '').slice(0, 3000), tags: (j.tags || []).slice(0, 30),
            duration: j.duration || 0, channel: j.channel || j.uploader || '', thumbnail: j.thumbnail || '', view_count: j.view_count || 0,
            language: j.language || '', categories: j.categories || [], frameUrls: frameUrls(j)
        };
    }

    /** Details + subtitles in ONE yt-dlp run (info json + vtt files, nothing downloaded) */
    static async infoAndSubs(url, workDir) {
        const exe = await require('./videoDubber').ytDlp();
        await exec(exe, ['--no-playlist', '--skip-download', '--no-warnings', '--write-info-json', '--write-subs', '--write-auto-subs',
            '--sub-langs', 'en,en-orig,.*-orig', '--sub-format', 'vtt', '-o', path.join(workDir, 'v.%(ext)s'), url], { timeout: 90000 }).catch(() => '');
        const infoFile = fs.readdirSync(workDir).find(f => /\.info\.json$/i.test(f));
        if (!infoFile) return { meta: await NicheCopier.metadata(url), transcript: await NicheCopier.subtitles(url, '', workDir) };
        const j = JSON.parse(fs.readFileSync(path.join(workDir, infoFile), 'utf8'));
        const meta = {
            id: j.id, title: j.title || '', description: String(j.description || '').slice(0, 3000), tags: (j.tags || []).slice(0, 30),
            duration: j.duration || 0, channel: j.channel || j.uploader || '', thumbnail: j.thumbnail || '', view_count: j.view_count || 0,
            language: j.language || '', categories: j.categories || [], frameUrls: frameUrls(j)
        };
        let transcript = NicheCopier.readSubs(workDir, meta.language);
        // Manual subtitles only in the video's own language: one more (subtitles-only) try
        if (transcript.length < 200 && meta.language && !/^en/i.test(meta.language)) transcript = await NicheCopier.subtitles(url, meta.language, workDir);
        return { meta, transcript };
    }

    /** YouTube subtitles (manual or automatic) as plain text, or '' */
    static async subtitles(url, lang, workDir) {
        const exe = await require('./videoDubber').ytDlp();
        const langs = lang && !/^en/i.test(lang) ? [lang, `${lang}-orig`, 'en', 'en-orig'] : ['en', 'en-orig', '.*-orig'];
        await exec(exe, ['--no-playlist', '--skip-download', '--no-warnings', '--write-subs', '--write-auto-subs', '--sub-langs', langs.join(','),
            '--sub-format', 'vtt', '-o', path.join(workDir, 'sub.%(ext)s'), url], { timeout: 90000 }).catch(() => '');
        return NicheCopier.readSubs(workDir, lang);
    }

    static readSubs(workDir, lang) {
        const files = fs.readdirSync(workDir).filter(f => /\.vtt$/i.test(f));
        if (!files.length) return '';
        // Original language first, then manual English, then anything
        const rank = (f) => (lang && f.includes(`.${lang}`) ? 0 : /-orig\./.test(f) ? 1 : /\.en\.vtt$/.test(f) ? 2 : 3);
        files.sort((a, b) => rank(a) - rank(b));
        return vttToText(fs.readFileSync(path.join(workDir, files[0]), 'utf8'));
    }

    /** No subtitles: the first ~6 minutes of the audio, transcribed on this PC */
    static async transcribeAudio(url, workDir, onProgress) {
        const exe = await require('./videoDubber').ytDlp();
        onProgress(30, 'No subtitles found. Downloading the audio...', 'transcript');
        await exec(exe, ['--no-playlist', '--no-part', '--no-warnings', '-N', '8', '-f', 'ba', '-x', '--audio-format', 'mp3',
            '--ffmpeg-location', path.dirname(binaries.ffmpegPath), '-o', path.join(workDir, 'audio.%(ext)s'), url], { timeout: 20 * 60 * 1000 });
        const src = fs.readdirSync(workDir).map(f => path.join(workDir, f)).find(f => /^audio\./i.test(path.basename(f)));
        if (!src) throw new Error('The audio could not be downloaded.');
        const cut = path.join(workDir, 'first.mp3');
        await exec(binaries.ffmpegPath, ['-y', '-v', 'error', '-i', src, '-t', '360', '-vn', '-ac', '1', '-b:a', '96k', cut], { timeout: 180000 });
        onProgress(45, 'Transcribing the speech on this PC...', 'transcript');
        const words = await require('./sttAligner').transcribeWords(cut, workDir, (p) => {
            const n = typeof p === 'number' ? p : (p && p.percent);
            if (typeof n === 'number') onProgress(45 + Math.round(n * 0.3), 'Transcribing the speech on this PC...', 'transcript');
        }, {});
        return (words || []).map(w => w.word).join(' ').replace(/\s+([,.!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
    }

    /**
     * Analyse a channel's format from one video.
     * opts.captionStyles / opts.imageStyles: names the app offers (the AI picks the closest one).
     */
    static async analyze(url, onProgress = () => {}, opts = {}) {
        url = String(url || '').trim();
        if (!YT_RE.test(url)) throw new Error('Please paste a valid YouTube link.');
        const workDir = path.join(config.paths.temp || config.paths.userData, `niche_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`);
        fs.mkdirSync(workDir, { recursive: true });
        try {
            onProgress(5, 'Reading the video details...', 'details');
            const got = await NicheCopier.infoAndSubs(url, workDir);
            const meta = got.meta;
            onProgress(15, 'Getting the transcript...', 'transcript');
            let transcript = got.transcript;
            let transcriptSource = 'subtitles';
            if (transcript.length < 200) {
                transcript = await NicheCopier.transcribeAudio(url, workDir, onProgress);
                transcriptSource = 'local';
            }
            if (!transcript) throw new Error('No speech found in this video.');
            const wordCount = transcript.split(/\s+/).length;
            const covered = transcriptSource === 'local' ? Math.min(360, meta.duration || 360) : (meta.duration || 0);
            const wpm = covered ? Math.round(wordCount / (covered / 60)) : 0;

            onProgress(60, 'AI is analyzing the hook, script and visual style...', 'analyze');
            const captionNames = (opts.captionStyles || []).filter(Boolean).slice(0, 40);
            const imageStyles = (opts.imageStyles || []).filter(Boolean).slice(0, 40);
            const sentences = transcript.split(/[.!?]+\s/).filter(s => s.trim().length > 2);
            const avgSentence = sentences.length ? Math.round(wordCount / sentences.length) : 0;
            const prompt = `Analyse this YouTube video as a FORMAT so a creator can make NEW, ORIGINAL videos in the same niche and style (never copies). Paraphrase everything you quote; do not reproduce the transcript.

VIDEO
Title: ${meta.title}
Channel: ${meta.channel}
Length: ${Math.round(meta.duration)} s | Views: ${meta.view_count} | Language tag: ${meta.language || 'unknown'}
Tags: ${meta.tags.join(', ')}
Description (start): ${meta.description.slice(0, 1200)}
Measured: ~${wpm} words per minute, ~${avgSentence} words per sentence
Transcript sample (start [...] middle [...] end):
${sample(transcript, 6000)}

Return ONLY strict JSON (no markdown) with exactly these keys:
{
 "niche_name": "short niche label",
 "summary": "2-3 sentences: what this channel/format is",
 "audience": "who watches",
 "language": "language of the narration, e.g. English",
 "tone": "voice and tone",
 "vocabulary_level": "e.g. simple / conversational / academic + note",
 "hook_pattern": { "description": "how the first 15 seconds work", "template": "fill-in-the-blanks hook template" },
 "hook_examples": ["the first 2-3 lines of this video, PARAPHRASED"],
 "opening_seconds": [ { "time": "0-3s", "what_happens": "..." } ],
 "retention_techniques": ["open loops, pattern interrupts, ..."],
 "recurring_patterns": ["recurring phrases / sentence patterns, PARAPHRASED as templates"],
 "script_structure": [ { "section": "name", "purpose": "what it does", "percent": 10, "timestamp": "0:00-0:30" } ],
 "pacing": { "words_per_minute": ${wpm || 150}, "avg_sentence_words": ${avgSentence || 12}, "sentence_length": "short/medium/long + note", "scene_change_seconds": 4 },
 "storytelling_devices": ["..."],
 "cta_style": "how they ask for likes/subs",
 "title_formula": "pattern for titles",
 "example_titles": ["5 new original title ideas in this niche"],
 "thumbnail_style": "what thumbnails look like",
 "visual_style": { "summary": "one sentence", "source": "pick one: stock footage | AI illustration | web photos | documentary archival | screen recording | talking head | animation", "subject_types": ["..."], "shot_types": ["..."], "color_palette": "...", "lighting": "...", "art_style": "..." },
 "illustrated": true or false (true when the visuals are drawn / animated / explainer graphics, not photos or footage),
 "image_avoid": "comma list of looks to avoid in AI images, e.g. not photorealistic, not cinematic",
 "image_prompt_style": "a reusable style suffix appended to EVERY AI image prompt to recreate this look (art style, medium, palette, lighting, camera, mood), 20-45 words, no subjects",
 "motion_style": "camera moves / transitions / edit rhythm",
 "caption_style": "how on-screen captions look (if any)",
 "music_mood": "background music mood",
 "recommended": {
   "image_source": "one of: ${IMAGE_SOURCES.join(', ')} (web = web photos, stock_images = stock photos, videos = stock video clips, ai_images = AI pictures, ai_videos = AI video clips)",
   ${imageStyles.length ? `"image_style_preset": "closest of: ${imageStyles.join(' | ')}",\n   ` : ''}"caption_style": "${captionNames.length ? 'closest of: ' + captionNames.join(' | ') : 'caption style name'}",
   "voice_gender": "male or female",
   "voice_locale": "e.g. en-US",
   "aspect_ratio": "16:9 or 9:16",
   "video_length_secs": 480,
   "pacing": "0, 1 or 2 (0 = whole sentence per visual, 2 = 4-6 words per visual, 1 = 1-3 words per visual)",
   "motion": "static (pictures do not move), subtle (slow gentle push/drift) or dynamic (zooms, pans)"
 }
}`;
            // Real frames of the video (storyboard sheets) so the visual style is SEEN, not guessed from the words
            const frames = await loadFrames(meta.frameUrls);
            const system = { role: 'system', content: 'You are a YouTube content strategist. You describe formats and styles; you never reproduce other creators\' scripts. Reply with strict JSON only.' };
            const seen = frames.length ? `\n\nATTACHED IMAGES: ${frames.length} storyboard sheet(s) - grids of real frames from the start, middle and end of this video. Base visual_style, illustrated, image_prompt_style, image_avoid and motion ONLY on what you SEE in them (e.g. flat 2D drawings = illustrated, never "cinematic").` : '';
            let reply;
            try {
                reply = await ai([system, { role: 'user', content: frames.length ? [{ type: 'text', text: prompt + seen }, ...frames.map(u => ({ type: 'image_url', image_url: { url: u } }))] : prompt }], 3500);
            } catch (e) {
                // AI engine that cannot take images: the same call, text only
                if (!frames.length || /AG_OFFLINE|AG_AUTH|AG_ONBOARDING/.test(e.code || '')) throw e;
                reply = await ai([system, { role: 'user', content: prompt }], 3500);
            }
            onProgress(95, 'Building the niche profile...', 'profile');
            const analysis = NicheCopier.normalize(parseJson(reply), meta, captionNames);
            onProgress(100, 'Done', 'done');
            return {
                url, video: { title: meta.title, channel: meta.channel, duration: meta.duration, thumbnail: meta.thumbnail, view_count: meta.view_count },
                transcript_source: transcriptSource, words_per_minute: wpm, analysis
            };
        } finally {
            try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
        }
    }

    /** Settings the app understands, whatever the AI wrote */
    static normalize(a, meta, captionNames = []) {
        a = a && typeof a === 'object' ? a : {};
        const r = a.recommended && typeof a.recommended === 'object' ? a.recommended : {};
        let src = String(r.image_source || 'web').toLowerCase().trim();
        if (!IMAGE_SOURCES.includes(src)) src = /ai.*vid/.test(src) ? 'ai_videos' : /ai/.test(src) ? 'ai_images' : /video|footage/.test(src) ? 'videos' : /stock/.test(src) ? 'stock_images' : 'web';
        const pacing = String(r.pacing ?? '0').match(/[012]/);
        const len = parseInt(r.video_length_secs, 10);
        const cap = String(r.caption_style || '').trim();
        const capMatch = captionNames.find(n => n.toLowerCase() === cap.toLowerCase()) || captionNames.find(n => cap.toLowerCase().includes(n.toLowerCase())) || cap;
        a.recommended = {
            ...r,
            image_source: src,
            image_style_prompt: String(r.image_style_prompt || ''),
            caption_style: capMatch,
            voice_gender: /female|woman/i.test(r.voice_gender || '') ? 'female' : 'male',
            voice_locale: /^[a-z]{2}-[A-Z]{2}$/.test(r.voice_locale || '') ? r.voice_locale : 'en-US',
            aspect_ratio: r.aspect_ratio === '9:16' || (!r.aspect_ratio && meta.duration && meta.duration <= 60) ? '9:16' : '16:9',
            video_length_secs: Math.min(3600, Math.max(30, isNaN(len) ? Math.round(meta.duration || 300) : len)),
            pacing: pacing ? pacing[0] : '0'
        };
        for (const k of ['script_structure', 'storytelling_devices', 'example_titles', 'hook_examples', 'opening_seconds', 'retention_techniques', 'recurring_patterns']) {
            if (!Array.isArray(a[k])) a[k] = a[k] ? [a[k]] : [];
        }
        a.example_titles = a.example_titles.slice(0, 5);
        if (typeof a.hook_pattern === 'string') a.hook_pattern = { description: a.hook_pattern, template: '' };
        if (!a.hook_pattern || typeof a.hook_pattern !== 'object') a.hook_pattern = { description: '', template: '' };
        if (typeof a.visual_style === 'string') a.visual_style = { summary: a.visual_style };
        if (!a.visual_style || typeof a.visual_style !== 'object') a.visual_style = {};
        a.image_prompt_style = String(a.image_prompt_style || r.image_style_prompt || '').trim();
        a.recommended.image_style_prompt = a.image_prompt_style;
        a.illustrated = NicheCopier.isIllustrated(a);
        // Drawn / explainer looks can only be made as AI pictures
        if (a.illustrated && !/^ai_/.test(a.recommended.image_source)) a.recommended.image_source = 'ai_images';
        const mo = String(r.motion || a.motion_style || '').toLowerCase();
        a.recommended.motion = /static|still|no camera|none|no motion/.test(mo) ? 'static' : /dynamic|fast|zoom|whip|crash/.test(mo) ? 'dynamic' : 'subtle';
        if (!a.image_avoid && a.illustrated) a.image_avoid = 'photorealistic, photograph, cinematic, 3D render, film still';
        a.niche_name = a.niche_name || meta.title;
        return a;
    }

    /** Drawn / animated / explainer visuals (not photos or footage) */
    static isIllustrated(a = {}) {
        if (a.illustrated === true || a.illustrated === 'true') return true;
        const v = typeof a.visual_style === 'string' ? { summary: a.visual_style } : (a.visual_style || {});
        const txt = [v.summary, v.source, v.art_style, a.image_prompt_style, a.recommended && a.recommended.image_style_prompt].join(' ').toLowerCase();
        return /illustrat|animat|cartoon|explainer|flat (design|vector|colou?r)|vector|2d|motion graphic|doodle|whiteboard|hand[- ]drawn|drawing|anime|infographic|stick figure|comic/.test(txt)
            && !/photoreal|stock footage|real footage/.test(String(v.source || '').toLowerCase());
    }

    /** The look added to every AI image prompt: the niche's style suffix + its palette/lighting/art style */
    static imageStyleText(a = {}) {
        const v = a.visual_style || {};
        const parts = [a.image_prompt_style, v.art_style, v.color_palette && `colour palette: ${v.color_palette}`, v.lighting && `lighting: ${v.lighting}`]
            .map(x => String(x || '').trim().replace(/[.\s]+$/, '')).filter(Boolean);
        return [...new Set(parts)].join('; ').slice(0, 600);
    }

    // ------------------------------------------------------------------ saved niches
    static list() {
        try { const d = JSON.parse(fs.readFileSync(nichesFile(), 'utf8')); return Array.isArray(d) ? d : []; } catch (_) { return []; }
    }

    static writeAll(list) {
        fs.mkdirSync(path.dirname(nichesFile()), { recursive: true });
        const tmp = nichesFile() + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
        fs.renameSync(tmp, nichesFile());
    }

    static save(data = {}) {
        if (!data.analysis) throw new Error('Nothing to save.');
        const list = NicheCopier.list();
        const item = {
            id: data.id || crypto.randomBytes(6).toString('hex'),
            createdAt: new Date().toISOString(),
            url: data.url || '',
            videoTitle: (data.video && data.video.title) || data.videoTitle || '',
            thumbnail: (data.video && data.video.thumbnail) || data.thumbnail || '',
            analysis: data.analysis
        };
        const i = list.findIndex(n => n.id === item.id || (item.url && n.url === item.url));
        if (i >= 0) list[i] = { ...list[i], ...item, createdAt: list[i].createdAt }; else list.unshift(item);
        NicheCopier.writeAll(list);
        return i >= 0 ? list[i] : item;
    }

    static remove(id) {
        const list = NicheCopier.list();
        const next = list.filter(n => n.id !== id);
        NicheCopier.writeAll(next);
        return list.length !== next.length;
    }

    static get(id) { return NicheCopier.list().find(n => n.id === id) || null; }

    // ------------------------------------------------------------------ new script
    /** An original script for a new topic, in the niche's style. Returns { title, script } */
    static async writeScript(niche, { topic = '', title = '', lengthSecs = 0 } = {}, onProgress = () => {}) {
        if (typeof niche === 'string') niche = NicheCopier.get(niche);
        if (!niche || !niche.analysis) throw new Error('Niche not found.');
        const subject = String(title || topic || '').trim();
        if (!subject) throw new Error('Type a title or topic first.');
        const a = niche.analysis, r = a.recommended || {};
        const secs = Math.min(3600, Math.max(15, parseInt(lengthSecs, 10) || r.video_length_secs || 300));
        const wpm = (a.pacing && parseInt(a.pacing.words_per_minute, 10)) || 150;
        const words = Math.round(secs / 60 * wpm);
        onProgress(20, 'AI is writing your script...');
        const prompt = `Write a brand-new, ORIGINAL YouTube narration script about: "${subject}".

Follow this niche format (style only - do NOT copy wording, facts or sentences from any existing video):
Niche: ${a.niche_name}
Audience: ${a.audience || ''}
Language: ${a.language || 'English'}
Tone: ${a.tone || ''}
Vocabulary: ${a.vocabulary_level || ''}
Hook (first 15 s): ${(a.hook_pattern && a.hook_pattern.description) || ''} | Template: ${(a.hook_pattern && a.hook_pattern.template) || ''}
How the hook of the reference sounds (paraphrased, do not reuse): ${(a.hook_examples || []).join(' / ')}
Opening seconds: ${(a.opening_seconds || []).map(o => (o.time || '') + ' ' + (o.what_happens || '')).join('; ')}
Structure (in order, share of length):
${(a.script_structure || []).map((s, i) => `${i + 1}. ${s.section} (${s.percent || '?'}%): ${s.purpose || ''}`).join('\n')}
Pacing: ~${wpm} words per minute; ~${(a.pacing && a.pacing.avg_sentence_words) || 12} words per sentence (${(a.pacing && a.pacing.sentence_length) || 'short to medium'})
Retention techniques: ${(a.retention_techniques || []).join('; ')}
Recurring patterns to echo (as patterns, in new words): ${(a.recurring_patterns || []).join('; ')}
Storytelling devices: ${(a.storytelling_devices || []).join('; ')}
Call to action style: ${a.cta_style || ''}
Title formula: ${a.title_formula || ''}

Length: about ${words} words (${Math.round(secs / 60 * 10) / 10} minutes spoken).
Rules: spoken narration only - no headings, no scene directions, no speaker labels, no emojis, no markdown. Write in ${a.language || 'English'}. Every sentence must be your own original writing.
Return ONLY strict JSON: { "title": "${title ? 'the given title' : 'a title using the title formula'}", "script": "the full narration" }`;
        const reply = await ai([
            { role: 'system', content: 'You are a professional YouTube scriptwriter. You write original scripts; you never copy other creators. Reply with strict JSON only.' },
            { role: 'user', content: prompt }
        ], Math.min(16000, Math.max(3000, Math.round(words * 2.2))));
        let out;
        try { out = parseJson(reply); } catch (_) { out = { title: subject, script: String(reply || '').trim() }; }
        const script = String(out.script || '').trim();
        if (script.split(/\s+/).length < 30) throw new Error('The AI did not return a script. Please try again.');
        onProgress(100, 'Script ready');
        return { title: String(title || out.title || subject).trim(), script };
    }
}

NicheCopier.vttToText = vttToText;
NicheCopier.PACING = PACING;
module.exports = NicheCopier;
