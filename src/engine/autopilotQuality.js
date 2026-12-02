/**
 * VidPulse AI Desktop - pure quality heuristics for the Autopilot run report.
 *
 * Every exported function is deterministic and side-effect free: no file I/O,
 * no network, no secrets. Callers pass plain data (a string or an object) and
 * receive { passed, score, issues } where score is an integer 0..100 and
 * issues is an array of strings. `passed` is score >= 70; issues are advisory
 * warnings that explain how the score was lost (or what could not be verified).
 *
 * The thresholds below are intentionally simple and documented so the same
 * data always produces the same report in the run panel and in project.json.
 */
'use strict';

function asObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
function text(value) {
    return String(value === undefined || value === null ? '' : value).trim();
}
function tokens(value) {
    return text(value).toLowerCase().match(/[a-z][a-z'-]*/g) || [];
}
function makeReport(score, issues) {
    const bounded = Math.min(100, Math.max(0, Math.round(score)));
    return { passed: bounded >= 70, score: bounded, issues: (issues || []).map(String) };
}

/**
 * Idea quality (weights 30 + 25 + 20 + 25 = 100):
 *   1. title is 12..120 characters - specific but readable;
 *   2. summary/brief is at least 30 characters - there is something to write about;
 *   3. at least three distinct content words (>=3 letters) - a real subject;
 *   4. at least 8 content words with >=60% unique words - not repetitive filler.
 */
function checkIdea(input) {
    const idea = typeof input === 'string' ? { title: input } : asObject(input);
    const title = text(idea.title || idea.name);
    const summary = text(idea.summary || idea.description || idea.brief);
    const issues = [];
    let score = 0;

    if (title.length >= 12 && title.length <= 120) score += 30;
    else issues.push(`Idea title is ${title.length} characters; expected 12-120.`);

    if (summary.length >= 30) score += 25;
    else issues.push('Idea summary is missing or shorter than 30 characters.');

    const words = tokens(`${title} ${summary}`).filter(w => w.length >= 3);
    const unique = new Set(words);
    if (unique.size >= 3) score += 20;
    else issues.push('Idea needs at least three distinct content words.');

    const ratio = words.length ? unique.size / words.length : 0;
    if (words.length >= 8 && ratio >= 0.6) score += 25;
    else issues.push(`Idea has low word variety (${words.length} content words, ${Math.round(ratio * 100)}% unique).`);

    return makeReport(score, issues);
}

/**
 * Script quality (weights 40 + 40 + 20 = 100):
 *   1. word count fits the video length - 60..80 words for the 30s test mode
 *      (about 2.3 words/second), scaled for any other duration;
 *   2. beat coverage: hook, build, payoff and close are each worth 10 points;
 *   3. at least three sentences, so it is not one run-on line.
 */
function checkScript(input) {
    const script = typeof input === 'string' ? { text: input } : asObject(input);
    const body = text(script.text || script.user_script || script.script || script.narration);
    const rawSeconds = Number(script.video_length || script.seconds || script.length);
    const seconds = Number.isFinite(rawSeconds) && rawSeconds > 0 ? rawSeconds : 30;
    const words = tokens(body);
    const lower = body.toLowerCase();
    const issues = [];
    let score = 0;

    // ROUND 40 BUG-720: a 30s narration at the app's default voice speed can
    // hold ~90 words. The old 60-80 cap marked a correctly timed 29.6s video
    // as failed, so use a realistic 1.8-3.2 words/second band.
    const min = Math.max(20, Math.round(seconds * 1.8));
    const max = Math.max(min + 10, Math.round(seconds * 3.2));
    if (words.length >= min && words.length <= max) score += 40;
    else issues.push(`Script has ${words.length} words; expected ${min}-${max} for a ${seconds}s video.`);

    const beats = [
        ['hook', /\b(what if|imagine|ever wonder|this is|did you know|the story of)\b/],
        ['build', /\b(because|then|next|first|we will|starting|turning point|the reason)\b/],
        ['payoff', /\b(finally|the result|what happened|means|reveals|in the end)\b/],
        ['close', /\b(stay|watch|until the end|subscribe|remember|today)\b/],
    ];
    for (const [name, pattern] of beats) {
        if (pattern.test(lower)) score += 10;
        else issues.push(`Script is missing a ${name} beat.`);
    }

    const sentences = body.split(/[.!?]+/).map(s => s.trim()).filter(Boolean);
    if (sentences.length >= 3) score += 20;
    else issues.push(`Script has ${sentences.length} sentence(s); expected at least 3.`);

    return makeReport(score, issues);
}

/**
 * Metadata quality (weights 45 + 35 + 20 = 100):
 *   1. title is 10..100 characters;
 *   2. description is 40..2000 characters;
 *   3. tags are optional, but when supplied there should be 3..15 of them.
 */
function checkMetadata(input) {
    const meta = typeof input === 'string' ? { title: input } : asObject(input);
    const title = text(meta.title);
    const description = text(meta.description || meta.summary);
    const tags = Array.isArray(meta.tags) ? meta.tags.map(text).filter(Boolean) : [];
    const issues = [];
    let score = 0;

    if (title.length >= 10 && title.length <= 100) score += 45;
    else issues.push(`Metadata title is ${title.length} characters; expected 10-100.`);

    if (description.length >= 40 && description.length <= 2000) score += 35;
    else issues.push(`Metadata description is ${description.length} characters; expected 40-2000.`);

    if (tags.length && (tags.length < 3 || tags.length > 15)) {
        issues.push(`Metadata has ${tags.length} tags; expected 3-15 when tags are supplied.`);
    } else {
        score += 20;
    }

    return makeReport(score, issues);
}

/**
 * Thumbnail quality (weights 15 + 35 + 50 = 100). Pure: the caller supplies
 * the facts it observed ({ path, exists, width, height }) - this function never
 * touches the filesystem. The target for a Flow/rendered thumbnail is 1280x720.
 * When dimensions are unknown but the file exists, a partial 30 points is given
 * and an advisory issue is recorded.
 */
function checkThumbnail(input) {
    const thumb = typeof input === 'string' ? { path: input } : asObject(input);
    const file = text(thumb.path || thumb.file || thumb.thumbnail_path);
    const issues = [];
    let score = 0;

    if (file) score += 15;
    else issues.push('No thumbnail path was supplied.');

    if (thumb.exists === true) score += 35;
    else if (thumb.exists === false) issues.push('Thumbnail file does not exist on disk.');
    else issues.push('Thumbnail file existence was not verified.');

    const width = Number(thumb.width);
    const height = Number(thumb.height);
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
        if (width === 1280 && height === 720) score += 50;
        else issues.push(`Thumbnail is ${width}x${height}; expected 1280x720.`);
    } else {
        issues.push('Thumbnail dimensions were not supplied.');
        if (thumb.exists === true) score += 30;
    }

    return makeReport(score, issues);
}

module.exports = { checkIdea, checkScript, checkMetadata, checkThumbnail };
