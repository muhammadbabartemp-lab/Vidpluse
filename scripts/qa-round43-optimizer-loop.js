'use strict';
/**
 * ROUND 43 autonomous optimization loop: rewrite ideas, the 30-second script
 * template and metadata until every competitor-alignment gate passes.
 *   node scripts/qa-round43-optimizer-loop.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round43-competitor-template');
const Pattern = require(path.join(ROOT, 'src', 'engine', 'competitorPatternEngine'));
const TemplateEngine = require(path.join(ROOT, 'src', 'engine', 'thumbnailTemplateEngine'));

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

const competitor = JSON.parse(fs.readFileSync(path.join(OUT, 'competitor-evidence.json'), 'utf8'));
const competitorTitles = competitor.videos.map((v) => v.title);
const pattern = Pattern.derivePattern(competitor.videos);
const ideas = Pattern.generateIdeas(pattern, 6);
const analysis = {
    composition: 'Near-black archival black-and-white/cyan-tinted photo collage across the left two thirds; one large colourised historical portrait cut-out on the right inside a thick deep-red circular halo.',
    palette: ['near-black #0B0C0E', 'desaturated cyan-grey archival photography', 'deep red #B3131B', 'bone white'],
    typography: 'Two short lines of tall condensed bold uppercase white sans-serif in the lower left.',
    overlays: 'Small red EVIDENCE NO. stamp, torn paper scraps, thin white photo borders, dark vignette.',
    tone: 'Mystery, scandal and downfall; a question-driven curiosity gap about a ruler’s family.',
    rules: ['One red-circle portrait', 'Archival monochrome collage', 'Two-line uppercase hook', 'Deep red accent']
};
const template = TemplateEngine.buildTemplate(competitor.videos, analysis);

const artifacts = ideas.map((idea) => ({
    idea,
    script: Pattern.buildScript(idea, 'After the Crown'),
    metadata: Pattern.buildMetadata(idea),
    prompt: TemplateEngine.buildPrompt(template, idea)
}));
const rounds = [];
let converged = false;

for (let round = 1; round <= 8 && !converged; round++) {
    const scores = artifacts.map((a) => ({
        idea: Pattern.scoreIdea(a.idea, pattern, competitorTitles),
        script: Pattern.scoreScript(a.script, a.idea),
        metadata: Pattern.scoreMetadata(a.metadata, a.idea),
        prompt: TemplateEngine.scorePrompt(a.prompt, { hasReference: true })
    }));
    const allPass = scores.every((s) => s.idea.passed && s.script.passed && s.metadata.passed && s.prompt.total === 100);
    rounds.push({ round, allPass, scores });
    converged = allPass;
    if (!converged) {
        artifacts.forEach((a, i) => {
            const s = scores[i];
            const next = Pattern.refine(a.idea, a.script, a.metadata, s);
            a.idea = next.idea; a.script = next.script; a.metadata = next.meta;
            a.prompt = TemplateEngine.buildPrompt(template, a.idea);
        });
    }
}

check('optimizer-converged', converged, 'rounds=' + rounds.length);
check('all-six-ideas-pass', artifacts.length === 6 && rounds[rounds.length - 1].scores.every((s) => s.idea.passed));
check('all-six-scripts-pass', rounds[rounds.length - 1].scores.every((s) => s.script.passed));
check('all-six-metadata-pass', rounds[rounds.length - 1].scores.every((s) => s.metadata.passed));
check('all-six-prompts-pass', rounds[rounds.length - 1].scores.every((s) => s.prompt.total === 100));

const evidence = {
    at: new Date().toISOString(),
    competitorPattern: pattern,
    rounds,
    finalArtifacts: artifacts.map((a, i) => ({
        idea: a.idea, script: a.script, metadata: a.metadata, prompt: a.prompt,
        scores: {
            idea: Pattern.scoreIdea(a.idea, pattern, competitorTitles),
            script: Pattern.scoreScript(a.script, a.idea),
            metadata: Pattern.scoreMetadata(a.metadata, a.idea),
            prompt: TemplateEngine.scorePrompt(a.prompt, { hasReference: true })
        }
    })),
    checks: { pass, fail }
};
const file = path.join(OUT, 'optimization-evidence.json');
fs.writeFileSync(file, JSON.stringify(evidence, null, 2));
console.log('EVIDENCE ' + file);
console.log('---');
console.log('PASS ' + pass + '\nFAIL ' + fail);
console.log('SUMMARY ROUND43 optimizer pass=' + pass + ' fail=' + fail);
process.exitCode = fail ? 1 : 0;
