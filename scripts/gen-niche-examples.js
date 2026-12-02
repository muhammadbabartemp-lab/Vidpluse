/**
 * ROUND 39 stress test: four different niches, 30-second scripts, real planner.
 * Writes MOTION-EXAMPLES-NICHES.json. No source edits from this script.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const LP = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));
const ST = require(path.join(ROOT, 'src', 'engine', 'shotTemplateEngine.js'));
const MP = require(path.join(ROOT, 'src', 'app', 'assets', 'js', 'motion-profiles.js'));

const NICHES = [
    {
        id: 'tech-ai',
        niche: 'Technology / AI',
        topic: 'NVIDIA: How GPUs Became the Engine of AI',
        script: 'Before ChatGPT, there was a chip company quietly building the brains behind modern AI. ' +
            'NVIDIA made graphics cards for video games, but developers discovered these chips could train neural networks far faster than ordinary processors. ' +
            'Today, almost every major AI model runs on NVIDIA hardware. ' +
            'That shift turned a gaming company into one of the most valuable businesses on Earth. ' +
            'The next time you ask an AI a question, remember: somewhere, a GPU is doing the heavy lifting.'
    },
    {
        id: 'history-space',
        niche: 'History / Space',
        topic: 'The Moon Landing: What NASA Actually Did in 1969',
        script: 'On July twentieth, nineteen sixty-nine, Apollo eleven touched down on the Moon. ' +
            'But the famous footsteps were only the visible part. ' +
            'Months earlier, engineers had tested every switch, every backup system, and every possible failure in simulators. ' +
            'The lunar module had less computing power than a modern calculator, yet it carried two men safely home. ' +
            'That mission was not just a rocket launch. ' +
            'It was thousands of people solving impossible problems, one careful check at a time.'
    },
    {
        id: 'food-travel',
        niche: 'Food / Travel',
        topic: 'How Sushi Went from Tokyo to the World',
        script: 'Sushi began as a humble way to preserve fish in ancient Japan. ' +
            'Rice fermented around the catch, keeping it edible through long winters. ' +
            'Centuries later, Tokyo chefs refined it into the tight, elegant nigiri we recognize today. ' +
            'Then in the nineteen eighties, sushi bars spread from Los Angeles to London, and suddenly raw fish was a global luxury. ' +
            'What started as survival became one of the world’s most loved foods — proof that necessity often invents the finest traditions.'
    },
    {
        id: 'finance-crypto',
        niche: 'Finance / Crypto',
        topic: 'Bitcoin: Why Halving Events Move the Market',
        script: 'Every four years, Bitcoin does something no traditional currency ever does: it cuts its own supply in half. ' +
            'This is called the halving. ' +
            'Miners receive fewer coins for the same work, so new Bitcoin enters the market more slowly. ' +
            'Traders watch this moment closely because scarcity has historically pushed prices upward, though never in a straight line. ' +
            'Whether you see it as genius design or pure speculation, the halving remains the clearest example of code shaping an economy.'
    }
];

async function runOne(entry) {
    const started = Date.now();
    const payload = {
        topic: entry.topic,
        aspect_ratio: '16:9',
        video_length: 30,
        image_pacing: '0',
        image_source: 'web,stock_images,videos,ai_images',
        shot_templates_enabled: true,
        ai_motion_enabled: true,
        project_id: 'EXAMPLE-30S-' + entry.id
    };
    let planner = 'unknown';
    const scenes = await LP.planWithAi(
        payload.project_id, entry.script, entry.topic, '16:9',
        'both', null, ['web', 'stock_images', 'stock_videos', 'ai_images'],
        (info) => { planner = info; }, payload
    );
    scenes.forEach((s, i) => { s.scene_number = i + 1; s.text = s.narration = s.narration || s.text || ''; });

    const suggestions = {};
    scenes.forEach((s, i) => {
        const parsed = MP.normalize(s && s.motion)[0] || '';
        suggestions[String(s.scene_number)] = parsed || LP.deriveMotionSuggestion(s, i);
    });
    const resolved = ST.resolveScenes(scenes, { ...payload, ai_motion_suggestions: suggestions }).scenes;
    console.log(entry.id + ': ' + resolved.length + ' scenes in ' + ((Date.now() - started) / 1000).toFixed(1) + 's via ' + planner);

    return {
        id: entry.id,
        niche: entry.niche,
        topic: entry.topic,
        script: entry.script,
        wordCount: entry.script.trim().split(/\s+/).length,
        planner,
        anchor: LP.extractCoreSubject(entry.topic, entry.script),
        scenes: resolved.map(s => ({
            scene_number: s.scene_number,
            narration: String(s.narration || '').trim(),
            search_terms: s.search_terms,
            image_prompt: String(s.image_prompt || '').trim(),
            visual_source: s.visual_source || '',
            template_ids: s.template_ids,
            shot_direction: s.shot_direction,
            motion: s.motion,
            motion_source: s.motion_source,
            motion_cue: s.motion_cue,
            film_look: s.film_look
        }))
    };
}

(async () => {
    const started = Date.now();
    const results = [];
    for (const entry of NICHES) results.push(await runOne(entry));
    const out = {
        example: 'ROUND 39 — four 30-second niche scripts through the real planner',
        generatedAt: new Date().toISOString(),
        totalScenes: results.reduce((n, r) => n + r.scenes.length, 0),
        elapsedSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
        niches: results
    };
    fs.writeFileSync(path.join(ROOT, 'MOTION-EXAMPLES-NICHES.json'), JSON.stringify(out, null, 2) + '\n');
    console.log('WROTE MOTION-EXAMPLES-NICHES.json niches=' + results.length + ' scenes=' + out.totalScenes + ' in ' + out.elapsedSeconds + 's');
})().catch(e => { console.error('GENERATION_FAILED', e && e.stack || e); process.exit(1); });
