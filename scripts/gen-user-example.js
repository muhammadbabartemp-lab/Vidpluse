/**
 * One-off example generator: real planner -> real template resolver -> JSON.
 * Used to produce MOTION-EXAMPLE-MUSK.json from a user-supplied script.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const LP = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));
const ST = require(path.join(ROOT, 'src', 'engine', 'shotTemplateEngine.js'));
const MP = require(path.join(ROOT, 'src', 'app', 'assets', 'js', 'motion-profiles.js'));

const script = `What if I told you Elon Musk once sold a video game he created as a kid?
At just 12 years old, Musk created a simple space-themed game called Blastar and sold the code for about 500 dollars.
But that was only the beginning.
Years later, he helped create PayPal, then used his money from the sale to build companies that most people thought were impossible.
SpaceX was trying to make rockets reusable.
Tesla was pushing electric cars into the mainstream.
And Musk kept betting on ideas that seemed years ahead of their time.
Here’s the crazy part: SpaceX rockets eventually began landing back on Earth after launch—something that once sounded like science fiction.
So Elon Musk’s story isn’t just about becoming one of the world’s richest people.
It started with a 12-year-old boy writing code and selling a tiny game.
And that raises one question…
What could the next kid writing code today eventually build?`;

const payload = {
    topic: 'Elon Musk: from Blastar to reusable rockets',
    aspect_ratio: '16:9',
    video_length: 75,
    image_pacing: '0',
    image_source: 'web,stock_images,videos,ai_images',
    shot_templates_enabled: true,
    ai_motion_enabled: true,
    project_id: 'EXAMPLE-MUSK-BLASTAR-01'
};

(async () => {
    const started = Date.now();
    let source = 'unknown';
    const scenes = await LP.planWithAi(
        'EXAMPLE-MUSK-BLASTAR-01', script, payload.topic, payload.aspect_ratio,
        'both', null, ['web', 'stock_images', 'stock_videos', 'ai_images'],
        (info) => { source = info; console.error('PLANNER:', info); }, payload
    );
    console.error('PLANNED scenes=' + scenes.length + ' in ' + ((Date.now() - started) / 1000).toFixed(1) + 's via ' + source);

    // The real buildStoryboard() numbers scenes before template resolution. Mirror that here.
    scenes.forEach((s, i) => { s.scene_number = i + 1; s.text = s.narration = s.narration || s.text || ''; });

    const suggestions = {};
    scenes.forEach((s, i) => {
        const parsed = MP.normalize(s && s.motion)[0] || '';
        suggestions[String(s.scene_number != null ? s.scene_number : i + 1)] =
            parsed || LP.deriveMotionSuggestion(s, i);
    });
    const resolved = ST.resolveScenes(scenes, { ...payload, ai_motion_suggestions: suggestions }).scenes;

    const out = {
        example: 'ROUND 39 — real planner output for user script (Elon Musk / Blastar)',
        generatedAt: new Date().toISOString(),
        planner: source,
        input: { script, payload },
        scenes: resolved.map(s => ({
            scene_number: s.scene_number,
            narration: s.narration,
            search_terms: s.search_terms,
            image_prompt: s.image_prompt,
            visual_source: s.visual_source || '',
            template_ids: s.template_ids,
            shot_direction: s.shot_direction,
            motion: s.motion,
            motion_source: s.motion_source,
            motion_cue: s.motion_cue,
            film_look: s.film_look
        }))
    };
    fs.writeFileSync(path.join(ROOT, 'MOTION-EXAMPLE-MUSK.json'), JSON.stringify(out, null, 2) + '\n');
    console.log('WROTE MOTION-EXAMPLE-MUSK.json scenes=' + resolved.length);
    resolved.forEach(s => console.log('  ' + s.scene_number + ' motion=' + s.motion + '/' + s.motion_source + ' terms=' + JSON.stringify(s.search_terms)));
})().catch(e => { console.error('GENERATION_FAILED', e && e.stack || e); process.exit(1); });
