'use strict';
/**
 * ROUND 43: competitor-template -> idea summary -> thumbnail prompt -> Flow.
 * Generates a new thumbnail using the 12-thumbnail contact sheet as a visual
 * reference, then compares it to the channel's actual thumbnails with simple
 * colour/composition metrics and a scored prompt rubric.
 *
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round43-thumbnail-workflow.js
 */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const REAL_USERDATA = path.join(APPDATA, 'vidpulse-ai-studio');
app.setName('vidpulse-ai-studio');
app.setPath('userData', REAL_USERDATA);

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round43-competitor-template');
const RUN = process.env.VIDPULSE_R43_RUN || 'base';
const SUFFIX = RUN === 'base' ? '' : '-' + RUN;
const config = require(path.join(ROOT, 'config'));
const TemplateEngine = require(path.join(ROOT, 'src', 'engine', 'thumbnailTemplateEngine'));
const FlowImageEngine = require(path.join(ROOT, 'src', 'engine', 'flowImageEngine'));

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

function newestR40State() {
    const tmp = os.tmpdir();
    const dirs = fs.readdirSync(tmp).filter((d) => /^vp-r40-live-/.test(d))
        .map((d) => ({ d, at: fs.statSync(path.join(tmp, d)).mtimeMs }))
        .sort((a, b) => b.at - a.at);
    for (const entry of dirs) {
        const file = path.join(tmp, entry.d, 'settings', 'autopilot-state.json');
        if (fs.existsSync(file)) return file;
    }
    return '';
}

function imageStats(file, ffmpeg) {
    const run = cp.spawnSync(ffmpeg, [
        '-v', 'error', '-i', file, '-vf', 'scale=32:18',
        '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'
    ], { maxBuffer: 4 * 1024 * 1024, timeout: 30000 });
    const buf = run.stdout || Buffer.alloc(0);
    if (buf.length < 32 * 18 * 3) return null;
    let r = 0, g = 0, b = 0, dark = 0, red = 0, bright = 0;
    const n = 32 * 18;
    for (let i = 0; i < n; i++) {
        const R = buf[i * 3], G = buf[i * 3 + 1], B = buf[i * 3 + 2];
        r += R; g += G; b += B;
        const lum = 0.2126 * R + 0.7152 * G + 0.0722 * B;
        if (lum < 60) dark++;
        if (lum > 170) bright++;
        if (R > 95 && R > G * 1.45 && R > B * 1.45) red++;
    }
    return {
        meanR: +(r / n).toFixed(1), meanG: +(g / n).toFixed(1), meanB: +(b / n).toFixed(1),
        darkFraction: +(dark / n).toFixed(3), brightFraction: +(bright / n).toFixed(3),
        redAccentFraction: +(red / n).toFixed(3)
    };
}

function averageStats(list) {
    const clean = list.filter(Boolean);
    if (!clean.length) return null;
    const keys = Object.keys(clean[0]);
    const out = {};
    keys.forEach((k) => { out[k] = +(clean.reduce((s, x) => s + x[k], 0) / clean.length).toFixed(3); });
    return out;
}

app.whenReady().then(async () => {
    const evidence = { at: new Date().toISOString(), outputDir: OUT, checks: { pass: 0, fail: 0 } };
    const ffmpeg = config.ffmpeg && (config.ffmpeg.binaryPath || config.ffmpeg.ffmpegPath);
    try {
        const competitor = JSON.parse(fs.readFileSync(path.join(OUT, 'competitor-evidence.json'), 'utf8'));
        const contactSheet = competitor.contactSheet;
        check('competitor-evidence-loaded', !!contactSheet && fs.existsSync(contactSheet));

        // Visual analysis of the 12-thumbnail contact sheet, kept explicit so it
        // can be reviewed and re-derived rather than hidden inside the model.
        const analysis = {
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
        const template = TemplateEngine.buildTemplate(competitor.videos, analysis);
        check('template-built-from-competitors', template.sampleSize >= 10 && !!template.promptTemplate,
            'samples=' + template.sampleSize + ' formula=' + template.titlePattern.formula);
        evidence.template = template;

        const stateFile = newestR40State();
        const state = stateFile ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
        const channel = (state.channels || []).find((c) => /afterthecrown/i.test(c.source || c.name || '')) || (state.channels || [])[0] || {};
        const ideas = channel.ideas || [];
        const overrideTitle = process.env.VIDPULSE_R43_IDEA_TITLE || '';
        const overrideSummary = process.env.VIDPULSE_R43_IDEA_SUMMARY || '';
        const idea = overrideTitle
            ? { id: 'proposed', title: overrideTitle, summary: overrideSummary || overrideTitle, status: 'proposed', score: null }
            : (ideas.find((i) => i.status === 'used') || ideas[0] || {});
        check('round40-ideas-loaded', ideas.length >= 5 && !!idea.title, 'count=' + ideas.length + ' selected=' + idea.title);
        evidence.ideas = ideas.map((i) => ({ id: i.id, title: i.title, summary: i.summary, score: i.score, status: i.status }));
        evidence.selectedIdea = idea;

        const oldPrompt = 'Editorial 16:9 thumbnail illustration for a video about ' + (idea.title || 'the video') +
            ', dramatic cinematic lighting, clear focal subject, high contrast, no letters or words';
        const prompt = TemplateEngine.buildPrompt(template, idea);
        const oldScore = TemplateEngine.scorePrompt(oldPrompt, { hasReference: false });
        const newScore = TemplateEngine.scorePrompt(prompt, { hasReference: true });
        check('prompt-quality-improved', newScore.total > oldScore.total + 40,
            'old=' + oldScore.total + '/100 new=' + newScore.total + '/100');
        evidence.prompts = { old: oldPrompt, workflow: prompt, oldScore, newScore };

        const outBase = path.join(OUT, 'workflow-thumb' + SUFFIX);
        const generated = await FlowImageEngine.generate(
            [{ key: 'r43_thumb', prompt, outPath: outBase }],
            {
                aspectRatio: '16:9',
                style: '',
                character: {
                    label: 'Visual reference',
                    prompt: 'Match the archived competitor contact sheet style: ' + template.titlePattern.formula,
                    imagePath: contactSheet,
                    instruction: 'Use the uploaded reference image for palette, composition, typography and archival-collage treatment; do not copy its people or its text.'
                },
                onProgress: (done, total, msg) => console.log('FLOW ' + done + '/' + total + ' ' + msg)
            }
        );
        const entry = generated && generated.r43_thumb;
        check('flow-generated-thumbnail', !!(entry && entry.path && fs.existsSync(entry.path)),
            entry && entry.error ? String(entry.error).slice(0, 160) : (entry && entry.path ? path.basename(entry.path) : 'none'));
        if (!entry || !entry.path || !fs.existsSync(entry.path)) throw new Error('Flow did not return a thumbnail');

        const finalThumb = path.join(OUT, 'workflow-thumbnail' + SUFFIX + '.jpg');
        if (ffmpeg) {
            cp.spawnSync(ffmpeg, [
                '-y', '-v', 'error', '-i', entry.path, '-frames:v', '1',
                '-vf', 'scale=1280:720', '-q:v', '2', finalThumb
            ], { timeout: 30000 });
        }
        check('workflow-thumbnail-saved', fs.existsSync(finalThumb) && fs.statSync(finalThumb).size > 10000,
            fs.existsSync(finalThumb) ? fs.statSync(finalThumb).size + ' bytes' : 'missing');
        evidence.workflowThumbnail = finalThumb;
        evidence.flowSource = entry.path;

        if (ffmpeg) {
            const competitorStats = (competitor.downloaded || [])
                .map((v) => imageStats(v.localPath, ffmpeg));
            evidence.competitorStats = { average: averageStats(competitorStats), samples: competitorStats };
            const oldThumb = path.join(ROOT, 'screenshots', 'after', 'round40-autopilot-e2e', 'video', 'vp_1795994662422_e1d5b8_thumbnail.jpg');
            evidence.oldThumbnailStats = fs.existsSync(oldThumb) ? imageStats(oldThumb, ffmpeg) : null;
            evidence.workflowThumbnailStats = imageStats(finalThumb, ffmpeg);
            const avg = evidence.competitorStats.average;
            const oldD = evidence.oldThumbnailStats;
            const newD = evidence.workflowThumbnailStats;
            const distance = (a, b) => Object.keys(avg).reduce((s, k) => s + Math.abs((a ? a[k] : 0) - b[k]), 0);
            check('workflow-thumbnail-closer-to-channel-palette', distance(newD, avg) < distance(oldD, avg),
                'old-delta=' + distance(oldD, avg).toFixed(3) + ' new-delta=' + distance(newD, avg).toFixed(3));
            evidence.paletteDistance = { old: +distance(oldD, avg).toFixed(3), workflow: +distance(newD, avg).toFixed(3) };
        }

        const evidenceFile = path.join(OUT, 'workflow-evidence' + SUFFIX + '.json');
        evidence.checks = { pass, fail };
        fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + evidenceFile);
    } catch (e) {
        fail++;
        console.log('FAIL harness-exception — ' + String(e && e.stack ? e.stack : e));
        evidence.error = String(e && e.message ? e.message : e);
    }
    console.log('---');
    console.log('PASS ' + pass + '\nFAIL ' + fail);
    console.log('SUMMARY ROUND43 workflow pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + (e && e.stack || e)); app.exit(1); });
