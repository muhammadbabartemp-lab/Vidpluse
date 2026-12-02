/**
 * VidPulse Desktop — ROUND 43 competitor-informed thumbnail workflow.
 *
 * Pure module: it takes sanitized competitor videos plus a visual analysis
 * derived from their contact sheet, produces a reusable thumbnail TEMPLATE,
 * then combines that template with a video-idea summary into a single Flow
 * prompt. No network and no secret material here.
 */
'use strict';

function str(value, max) {
    const text = String(value === undefined || value === null ? '' : value).replace(/\s+/g, ' ').trim();
    return typeof max === 'number' ? text.slice(0, max) : text;
}

/** Extract the repeatable title hook from the competitor set. */
function analyzeTitles(videos) {
    const titles = (Array.isArray(videos) ? videos : []).map((v) => str(v && v.title)).filter(Boolean);
    const count = (re) => titles.filter((t) => re.test(t)).length;
    return {
        sampleSize: titles.length,
        whatHappened: count(/what happened to/i),
        familyOrHeir: count(/children|family|heir|wife|son|daughter|nephew|concubines/i),
        namedFigure: count(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/),
        emDashHook: count(/—/),
        formula: 'Named historical figure + downfall event — What happened to [children / family / heir]?'
    };
}

/**
 * `analysis` is the observed visual style from the competitor contact sheet.
 * It is kept separate from the module so it can be re-derived or reviewed.
 */
function buildTemplate(videos, analysis) {
    const titles = analyzeTitles(videos);
    const a = analysis || {};
    const palette = Array.isArray(a.palette) ? a.palette.map((c) => str(c, 40)).filter(Boolean) : [];
    const template = {
        source: 'competitor-thumbnails',
        sampleSize: titles.sampleSize,
        titlePattern: titles,
        composition: str(a.composition, 600),
        palette,
        typography: str(a.typography, 400),
        overlays: str(a.overlays, 400),
        tone: str(a.tone, 300),
        rules: (Array.isArray(a.rules) ? a.rules : []).map((r) => str(r, 200)).filter(Boolean)
    };
    template.promptTemplate = [
        '16:9 YouTube thumbnail in the exact visual system of the reference image:',
        template.composition,
        'Palette: ' + palette.join(', ') + '.',
        'Typography: ' + template.typography,
        'Props and overlays: ' + template.overlays,
        'Tone: ' + template.tone,
        'Do not copy any specific person from the reference; use the video subject below.'
    ].filter(Boolean).join(' ');
    return template;
}

/** Combine the template with the chosen idea into one Flow prompt. */
function buildPrompt(template, idea) {
    const t = template || {};
    const i = idea || {};
    const title = str(i.title, 160) || str(i.summary, 160) || 'Untitled video';
    const summary = str(i.summary || i.description, 320) || title;
    const hook = title.replace(/^(the|why|how|what)\s+/i, '');
    return [
        str(t.promptTemplate, 900),
        'VIDEO SUBJECT: ' + title + '.',
        'STORY BEAT: ' + summary,
        'ON-IMAGE HOOK: 2 lines, maximum 7 words total, urgent question: ' + hook + '?',
        (t.rules || []).length ? 'Hard rules: ' + t.rules.join('; ') + '.' : '',
        'Never reuse a face from the reference collage; invent a distinct historically plausible portrait.',
        'No logos, no watermarks, no extra faces, no modern office setting.'
    ].filter(Boolean).join(' ').slice(0, 1800);
}

/** Rubric used to compare the old generic prompt with the workflow prompt. */
function scorePrompt(prompt, opts) {
    const p = str(prompt);
    const o = opts || {};
    const has = (re) => re.test(p);
    const score = {
        specificity: has(/archival|collage|portrait|red circle|typography/i) ? 25 : 5,
        styleMatch: has(/reference image|palette|visual system/i) ? 25 : 4,
        subjectGrounding: has(/VIDEO SUBJECT|STORY BEAT/i) ? 20 : 6,
        actionability: has(/ON-IMAGE HOOK|hard rules/i) ? 15 : 4,
        referenceUse: o.hasReference ? 15 : (has(/reference/i) ? 8 : 0),
        length: p.length
    };
    score.total = score.specificity + score.styleMatch + score.subjectGrounding +
        score.actionability + score.referenceUse;
    return score;
}

module.exports = { analyzeTitles, buildTemplate, buildPrompt, scorePrompt };
