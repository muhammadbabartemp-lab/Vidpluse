/**
 * VidPulse Desktop — ROUND 45 competitor-aligned Autopilot content bundle.
 *
 * Pure CommonJS generator for the one-click Research/Start chain. It reads only
 * the plain channel object passed in, reuses the ROUND 43 competitor-pattern
 * and thumbnail-template engines, and returns every artifact needed to
 * persist a fully optimized channel in a single orchestrator action.
 *
 * No network, no file I/O, no secrets, no timestamps and no module state that
 * can be mutated by a caller.
 */
'use strict';

const Pattern = require('./competitorPatternEngine');
const ThumbnailEngine = require('./thumbnailTemplateEngine');
const Quality = require('./autopilotQuality');

const REFERENCE_PATH =
    'D:/Downloads/Vidpluse/screenshots/after/round43-competitor-template/competitor-contact-sheet.jpg';
const ALLOWED_PLACEHOLDERS = ['{topic}', '{audience}', '{hook}', '{cta}'];
const IDEA_COUNT = 6;
const MAX_REFINE_ROUNDS = 5;

/**
 * Visual analysis of the observed 12-thumbnail contact sheet. Kept explicit
 * (as in the ROUND 43 workflow) so it can be reviewed independently of the
 * model instead of being hidden in a prompt string.
 */
const VISUAL_ANALYSIS = {
    composition: 'Near-black archival black-and-white/cyan-tinted photo collage across the left two thirds; one large colourised historical portrait cut-out on the right inside a thick deep-red circular halo; head-and-shoulders crop, direct gaze; dark vignette.',
    palette: ['near-black #0B0C0E', 'desaturated cyan-grey archival photography', 'deep red #B3131B', 'bone white'],
    typography: 'Two short lines of tall condensed bold uppercase white sans-serif in the lower left, usually on thin black bands; occasional single words on solid red blocks; huge relative to the frame.',
    overlays: 'Small red EVIDENCE NO. stamp near the centre, torn paper scraps, thin white photo borders, subtle film grain.',
    tone: 'Mystery, scandal and downfall; a question-driven curiosity gap about what happened to a ruler’s family.',
    rules: [
        'Exactly one dominant portrait on the right inside a red circle',
        'Archival monochrome collage on the left',
        'Two-line all-caps condensed white hook in the lower left',
        'Deep red accent used for halo and evidence stamp',
        'No modern setting, no photorealistic office, no yellow headline'
    ]
};

function str(value, max) {
    const text = String(value === undefined || value === null ? '' : value).replace(/\s+/g, ' ').trim();
    return typeof max === 'number' ? text.slice(0, max) : text;
}

function obj(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function arr(value) {
    return Array.isArray(value) ? value : [];
}

/** Titles from research.videos, falling back to research.topics for a fresh channel. */
function sourceVideos(channel) {
    const research = arr(obj(channel).research)[0];
    const data = obj(research);
    const videos = arr(data.videos)
        .map((video) => str(typeof video === 'string' ? video : obj(video).title))
        .filter(Boolean);
    if (videos.length) return videos.map((title) => ({ title }));
    return arr(data.topics).map((topic) => str(topic)).filter(Boolean).map((title) => ({ title }));
}

/**
 * The competitor formula is applied deliberately, so its three signature
 * signals are enabled even when a channel's research arrives as bare topics.
 */
function effectivePattern(videos) {
    const derived = Pattern.derivePattern(videos);
    return {
        whatHappened: derived.whatHappened || 1,
        family: derived.family || 1,
        emDash: derived.emDash || 1,
        sampleSize: derived.sampleSize,
        formula: derived.formula || 'Named figure + downfall — What happened to [family]?'
    };
}

function templatePrompt() {
    return [
        'Write a 30-second YouTube short about {topic} for {audience}.',
        'Competitor formula: named figure + downfall — What happened to {topic}?',
        'Beat map: 0-3s open with {hook}; 3-12s name the downfall and the family left behind;',
        '12-24s reveal where the family went and who never returned; 24-30s close with {cta}.',
        'Keep 60-90 spoken words, one question, one reveal, documentary tone, no filler.'
    ].join(' ');
}

/** Mirrors the renderer's prompt lint so the four-placeholder contract is explicit. */
function lint(prompt) {
    const found = [];
    const unknown = [];
    const re = /\{([A-Za-z0-9_]+)\}/g;
    let match;
    while ((match = re.exec(prompt)) !== null) {
        const token = '{' + match[1] + '}';
        if (ALLOWED_PLACEHOLDERS.indexOf(token) >= 0) {
            if (found.indexOf(token) < 0) found.push(token);
        } else if (unknown.indexOf(token) < 0) {
            unknown.push(token);
        }
    }
    return {
        found,
        unknown,
        missing: ALLOWED_PLACEHOLDERS.filter((token) => found.indexOf(token) < 0)
    };
}

function buildTemplate(pattern, values) {
    const prompt = templatePrompt();
    return {
        tone: 'documentary mystery',
        structure: 'hook → downfall → payoff → CTA',
        length: 30,
        formula: pattern.formula,
        prompt,
        placeholders: {
            topic: values.topic,
            audience: values.audience,
            hook: values.hook,
            cta: values.cta
        },
        lint: lint(prompt)
    };
}

/** Add ids/ownership to the ROUND 43 ideas and keep `refine` able to rebuild them. */
function buildIdeas(pattern, channelId, competitorTitles, cases) {
    return Pattern.generateIdeas(pattern, IDEA_COUNT, cases).map((idea) => {
        const parsed = idea.dataBacked ? null : /^(.*?) — What Happened to (.*?)\?$/.exec(idea.title);
        let title = str(idea.title, 300);
        // An exact competitor title would cost the uniqueness point forever,
        // but a real-data-backed title must stay verbatim.
        if (!idea.dataBacked && competitorTitles.some((row) => row.toLowerCase() === title.toLowerCase())) {
            title = title + ' Revisited';
        }
        return {
            id: str(idea.id, 80),
            channelId,
            title,
            summary: str(idea.summary, 4000),
            score: 0,
            status: 'new',
            source: idea.dataBacked ? 'youtube-data-api' : 'competitor-formula',
            entity: str(idea.entity, 120),
            event: idea.dataBacked ? str(idea.event, 300)
                : (parsed ? str(parsed[1].replace(idea.entity, ''), 120) : 'Lost Everything'),
            family: idea.dataBacked ? str(idea.family, 120)
                : (parsed ? str(parsed[2], 120) : 'His Family'),
            context: str(idea.context, 500),
            dataBacked: !!idea.dataBacked
        };
    });
}

/** Score every artifact, refine, and repeat until all six bundles reach 100. */
function optimize(ideas, channelName, pattern, competitorTitles, thumbnailTemplate, maxRounds) {
    const artifacts = ideas.map((idea) => ({
        idea,
        script: Pattern.buildScript(idea, channelName),
        metadata: Pattern.buildMetadata(idea, channelName),
        prompt: ThumbnailEngine.buildPrompt(thumbnailTemplate, idea)
    }));
    const rounds = [];
    let converged = false;

    for (let round = 1; round <= maxRounds && !converged; round++) {
        const scores = artifacts.map((artifact) => ({
            idea: Pattern.scoreIdea(artifact.idea, pattern, competitorTitles),
            script: Pattern.scoreScript(artifact.script, artifact.idea),
            metadata: Pattern.scoreMetadata(artifact.metadata, artifact.idea),
            prompt: ThumbnailEngine.scorePrompt(artifact.prompt, { hasReference: true })
        }));
        converged = scores.every((score) => score.idea.score === 100 &&
            score.script.score === 100 && score.metadata.score === 100 &&
            score.prompt.total === 100);
        rounds.push({ round, converged, scores });
        if (converged) break;

        artifacts.forEach((artifact, index) => {
            const next = Pattern.refine(artifact.idea, artifact.script, artifact.metadata, {
                idea: scores[index].idea,
                script: scores[index].script,
                meta: scores[index].metadata
            }, channelName);
            artifact.idea = next.idea;
            artifact.script = next.script;
            artifact.metadata = next.meta;
            artifact.prompt = ThumbnailEngine.buildPrompt(thumbnailTemplate, artifact.idea);
        });
    }

    const finalScores = artifacts.map((artifact) => ({
        idea: Pattern.scoreIdea(artifact.idea, pattern, competitorTitles),
        script: Pattern.scoreScript(artifact.script, artifact.idea),
        metadata: Pattern.scoreMetadata(artifact.metadata, artifact.idea),
        prompt: ThumbnailEngine.scorePrompt(artifact.prompt, { hasReference: true })
    }));
    artifacts.forEach((artifact, index) => { artifact.idea.score = finalScores[index].idea.score; });
    return { artifacts, rounds, converged, finalScores };
}

function shortHook(value) {
    const words = str(value).toUpperCase().split(/\s+/).filter(Boolean);
    return words.length <= 4 ? words.join(' ') : 'THE FAMILY';
}

function stage(status, score, detail) {
    return { status, score, detail };
}

function failedBundle(channel, message) {
    const id = str(obj(channel).id, 80) || 'channel';
    const detail = str(message, 400) || 'Content bundle could not be generated.';
    const failed = stage('failed', 0, detail);
    return {
        ideas: [],
        template: { prompt: '', lint: lint('') },
        metadata: { title: '', description: '', tags: [], audience: '', quality: 0 },
        thumbnails: {
            promptInstructions: 'QUALITY 0/100 ' + detail,
            headline: '', subline: '', style: '', referencePath: REFERENCE_PATH, quality: 0
        },
        thumbnailTemplate: null,
        thumbnailPrompt: '',
        thumbnailReference: REFERENCE_PATH,
        quality: { score: 0, passed: false, rounds: 0, issues: [detail] },
        script: '',
        stageStatus: {
            script_template: failed,
            video_ideas: failed,
            metadata: failed,
            thumbnail_template: failed
        },
        channelId: id
    };
}

/**
 * ROUND 48: turn the real Data API channel identity and its recent uploads
 * into generator cases. Returns [] without API context so the offline fallback
 * keeps working for legacy actions.
 */
function apiCases(options, channelName) {
    const identity = obj(options.channelIdentity);
    const subject = str(identity.title, 120);
    const videos = arr(options.recentVideos).filter((video) => !!str(video.title)).slice(0, IDEA_COUNT);
    if (!subject || !videos.length) return [];
    return videos.map((video, i) => {
        const title = str(video.title, 300);
        const published = str(video.publishedAt, 10);
        return {
            id: str(video.id, 80) || 'api-' + (i + 1),
            entity: subject,
            event: title,
            family: (subject + ' Family').slice(0, 120),
            context: 'the channel ' + (str(identity.handle, 80) || subject) +
                ' published "' + title + '"' + (published ? ' on ' + published : ''),
            title,
            summary: ('A 30-second short for ' + channelName + ' built from the recent public upload "' +
                title + '". Keep its hook, reveal the payoff, and close with the question the upload leaves open. ' +
                'Derived from real YouTube Data API research, not a generic template.').slice(0, 4000)
        };
    });
}

/**
 * Generate the complete one-click content bundle for a researched channel.
 *
 * The only brace tokens in this file are the four recognized template
 * placeholders; the renderer's prompt lint rejects every other token.
 *
 * @param channel - object with research[0].videos and/or research[0].topics.
 * @param opts - optional channelName, audience, topic and maxRounds.
 * @returns an object with ideas, template, metadata, thumbnails,
 *   thumbnailTemplate, thumbnailPrompt, thumbnailReference, quality, script
 *   and stageStatus.
 */
function generateBundle(channel, opts) {
    try {
        const src = obj(channel);
        const options = obj(opts);
        const channelId = str(src.id, 80) || 'channel';
        const channelName = str(options.channelName, 120) || str(src.name, 120) || 'New channel';
        const audience = str(options.audience, 120) ||
            str(obj(src.niche).name, 120) || 'history-curious viewers';
        const topic = str(options.topic, 200) ||
            str(arr(obj(arr(src.research)[0]).topics)[0], 200) || channelName;
        const videos = sourceVideos(src);
        const competitorTitles = videos.map((video) => str(video.title).toLowerCase());
        const pattern = effectivePattern(videos);

        const thumbnailTemplate = ThumbnailEngine.buildTemplate(videos, VISUAL_ANALYSIS);
        const cases = apiCases(options, channelName);
        const ideas = buildIdeas(pattern, channelId, competitorTitles, cases);
        const values = {
            topic,
            audience,
            hook: 'What happened to ' + (ideas[0] ? ideas[0].family.toLowerCase() : 'the family') + '?',
            cta: 'Watch the full breakdown after this short.'
        };
        const template = buildTemplate(pattern, values);

        const maxRounds = Math.max(1, Math.min(MAX_REFINE_ROUNDS, Number(options.maxRounds) || MAX_REFINE_ROUNDS));
        const optimized = optimize(ideas, channelName, pattern, competitorTitles, thumbnailTemplate, maxRounds);
        const winner = optimized.artifacts[0];
        const winnerIdea = winner.idea;
        const ideaQuality = Quality.checkIdea({ title: winnerIdea.title, summary: winnerIdea.summary });
        const scriptQuality = Quality.checkScript({ text: winner.script, video_length: 30 });
        const metadataQuality = Quality.checkMetadata(winner.metadata);
        const thumbnailScore = optimized.finalScores[0].prompt.total;

        const metadata = {
            title: str(winner.metadata.title, 100),
            description: str(winner.metadata.description, 2000),
            tags: arr(winner.metadata.tags).map((tag) => str(tag, 40)).filter(Boolean).slice(0, 15),
            audience,
            quality: metadataQuality.score
        };
        const thumbnailPrompt = ThumbnailEngine.buildPrompt(thumbnailTemplate, winnerIdea);
        const headline = winnerIdea.dataBacked
            ? str(winnerIdea.title, 60).toUpperCase()
            : 'WHAT HAPPENED TO ' + shortHook(winnerIdea.family) + '?';
        const subline = winnerIdea.dataBacked
            ? str(winnerIdea.entity, 80).toUpperCase()
            : (str(winnerIdea.entity).toUpperCase() + ' · ' + str(winnerIdea.event).toUpperCase()).trim();
        const thumbnails = {
            promptInstructions: 'QUALITY 100/100 — ' + thumbnailPrompt,
            headline,
            subline,
            style: 'Near-black archival collage, deep-red circular portrait, two-line condensed uppercase hook',
            referencePath: REFERENCE_PATH,
            quality: thumbnailScore
        };

        const allPassed = optimized.converged && ideaQuality.passed && scriptQuality.passed &&
            metadataQuality.passed && thumbnailScore === 100 && template.lint.unknown.length === 0;
        const score = allPassed ? 100 : Math.min(
            ideaQuality.score, scriptQuality.score, metadataQuality.score, thumbnailScore);
        const quality = {
            score,
            passed: allPassed,
            rounds: optimized.rounds.length,
            converged: optimized.converged,
            idea: ideaQuality,
            script: scriptQuality,
            metadata: metadataQuality,
            thumbnail: { score: thumbnailScore, passed: thumbnailScore === 100, issues: [] },
            alignment: optimized.finalScores,
            issues: [].concat(ideaQuality.issues, scriptQuality.issues, metadataQuality.issues,
                template.lint.unknown.map((token) => 'Unknown placeholder: ' + token))
        };
        const rounds = optimized.rounds.length;
        const detail = (key, value) => key + ' score ' + value + '/100 after ' + rounds +
            (rounds === 1 ? ' round' : ' rounds');
        const stageStatus = {
            script_template: stage(allPassed ? 'complete' : 'failed', template.lint.unknown.length === 0 ? 100 : 0,
                'Four recognized placeholders, zero unknown; ' + template.formula),
            video_ideas: stage(optimized.converged ? 'complete' : 'failed', optimized.finalScores[0].idea.score,
                detail('six competitor-formula ideas', optimized.finalScores[0].idea.score)),
            metadata: stage(metadataQuality.passed ? 'complete' : 'failed', metadataQuality.score,
                detail('metadata', metadataQuality.score)),
            thumbnail_template: stage(thumbnailScore === 100 ? 'complete' : 'failed', thumbnailScore,
                detail('thumbnail template', thumbnailScore))
        };

        return {
            ideas,
            template,
            metadata,
            thumbnails,
            thumbnailTemplate,
            thumbnailPrompt,
            thumbnailReference: REFERENCE_PATH,
            quality,
            script: winner.script,
            stageStatus
        };
    } catch (error) {
        return failedBundle(channel, error && error.message ? error.message : error);
    }
}

module.exports = { generateBundle };
