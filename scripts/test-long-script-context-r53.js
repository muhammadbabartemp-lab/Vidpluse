/**
 * ROUND 53 fast gate: long-script context (story bible + rolling digest).
 *
 * A 60-minute video is ~500 scenes. This proves that no chunk is context-blind:
 *  - one story-bible call per job, reused by every batch
 *  - every batch carries a digest of the video BEFORE and AFTER it
 *  - a batch near the end still contains the opening lines of the video
 *  - batching is sized by narration length, never truncating
 *  - a blocked account still stops before Gemini Visual Studio
 *  - a checkpoint from a DIFFERENT script is never reused
 *
 * Plain Node, no network: node scripts/test-long-script-context-r53.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = 'D:/Downloads/Vidpluse';
const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
const Worker = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));

let failures = 0;
let checks = 0;
function pass(label, detail) { checks++; console.log('PASS ' + label + (detail ? ' — ' + detail : '')); }
function fail(label, detail) { checks++; failures++; console.error('FAIL ' + label + (detail ? ' — ' + detail : '')); process.exitCode = 1; }
function ok(cond, msg) { if (!cond) throw new Error(msg); }
function patch(obj, name, fn) {
    const prev = obj[name];
    obj[name] = fn;
    return () => { obj[name] = prev; };
}

const SCRIPT = 'Three men walked out of a Death Valley canyon on a June morning, moving fast, and left the fourth member of their group more than a mile behind. By early afternoon, none of the three had any water left. The man they had left behind still had most of it, and he was the only person in that part of the national park who could keep the fastest of them alive. Rangers later said the heat that day reached one hundred and twenty degrees in the shade of the canyon wall.';

// A 60-minute video is roughly 500 scenes; 244 reproduces the user's job.
function buildScenes(count) {
    const out = [];
    for (let i = 1; i <= count; i++) {
        out.push({
            scene_number: i,
            narration: `${SCRIPT} Beat ${i}.`,
            text: '',
            visual_source: 'ai_images'
        });
    }
    return out;
}

function sceneNumbersIn(prompt) {
    const text = String(prompt || '');
    const marker = text.lastIndexOf('Scenes to prompt:');
    const block = marker >= 0 ? text.slice(marker + 'Scenes to prompt:'.length) : text;
    const nums = [];
    const re = /^Scene\s+(\d+)\s*:/gm;
    let m;
    while ((m = re.exec(block))) nums.push(parseInt(m[1], 10));
    return nums;
}

const LENSES = ['24mm wide anamorphic', '35mm anamorphic', '50mm cinematic', '85mm portrait'];
const LIGHTS = ['golden hour rim light', 'harsh midday sun and dust haze', 'deep canyon shadow with bounce light', 'low dusk light with heat shimmer'];
const ACTIONS = ['walking the dry wash', 'resting against cracked rock', 'scanning the ridge line', 'drinking from a canteen'];

// A realistic prompt: derived from the scene's own narration, not a placeholder.
function realisticPrompt(scene, i) {
    const body = String(scene.narration || '').replace(/\s*Beat \d+\.?$/, '').replace(/\s+/g, ' ').trim();
    const focus = body.split(' ').slice(0, 14).join(' ');
    return `${LENSES[i % LENSES.length]} shot of ${focus}, ${ACTIONS[i % ACTIONS.length]}, ${LIGHTS[i % LIGHTS.length]}, atmospheric depth and dust motes, widescreen 16:9 frame, ultra-detailed 8k, no text, no logos`;
}

function basePayload() {
    return {
        aspect_ratio: '16:9',
        topic: 'Death Valley survival story',
        image_source: 'ai_images',
        image_pacing: '0',
        niche_style_lock: false
    };
}

const BIBLE = {
    title: 'Four Men, One Canteen',
    subject: 'Death Valley survival story',
    setting: 'Death Valley National Park, June 1996',
    characters: [
        { name: 'Ray', look: 'lean man in his fifties, sun-cracked skin, faded blue cap, torn khaki shirt' },
        { name: 'Ellis', look: 'heavy-set man in his forties, shaved head, white hiking boots, red backpack' }
    ],
    locations: ['Dry wash canyon with cracked mud and salt flats', 'Ranger station with a tin roof and a water tank'],
    palette: 'bleached ochre and hard white highlights against deep blue shade',
    tone: 'tense, documentary, unsentimental',
    beats: ['The three leave the fourth behind', 'Water runs out by afternoon', 'The abandoned man still has the water', 'Rangers find the canyon at dusk']
};

function stubConnectedAccount() {
    const future = new Date(Date.now() + 3600 * 1000).toISOString();
    return [
        patch(AG, 'listAccounts', () => [{ email: 'ai@example.com', file: 'antigravity-ai@example.com.json', expired: future, disabled: false }]),
        patch(AG, 'checkProxyStatus', async () => ({
            online: true, accountsCount: 1,
            accounts: [{ email: 'ai@example.com', expired: future }],
            models: ['gemini-3-flash'],
            settings: { enabled: true, imagePromptModel: 'gemini-3-flash', primaryModel: 'gemini-3-flash' }
        }))
    ];
}

// The story-bible call is answered with a real bible; scene calls answer with
// realistic prompts, so the assertions test production behaviour, not stubs.
function stubAi({ onCall, flowCalls }) {
    return patch(AG, 'chatCompletion', async ({ messages }) => {
        const prompt = String((messages && messages[0] && messages[0].content) || '');
        if (/Write a compact STORY BIBLE/i.test(prompt)) {
            if (onCall) onCall({ kind: 'bible', prompt, nums: [] });
            return { content: '```json\n' + JSON.stringify(BIBLE) + '\n```' };
        }
        const nums = sceneNumbersIn(prompt);
        if (onCall) onCall({ kind: 'scenes', prompt, nums });
        const out = nums.map((n, i) => ({ scene_number: n, prompt: realisticPrompt({ narration: `scene ${n} of the canyon crossing` }, n + i) }));
        return { content: JSON.stringify(out) };
    });
}

function stubFlowImageEngine(tmpFile) {
    const flowPath = require.resolve(path.join(ROOT, 'src', 'engine', 'flowImageEngine.js'));
    const prev = require.cache[flowPath];
    const state = { calls: 0, scenes: 0 };
    require.cache[flowPath] = {
        id: flowPath, filename: flowPath, loaded: true,
        exports: {
            generate: async (items) => {
                state.calls++;
                state.scenes += items.length;
                const out = {};
                for (const it of items) out[it.key] = { path: tmpFile };
                return out;
            }
        }
    };
    state.restore = () => { if (prev) require.cache[flowPath] = prev; else delete require.cache[flowPath]; };
    return state;
}

let dirSeq = 0;
function freshDir() {
    dirSeq++;
    const dir = path.join(os.tmpdir(), `vidpulse-r53-${process.pid}-${Date.now()}-${dirSeq}`);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}
function writeJpeg(dir) {
    const f = path.join(dir, 'scene.jpg');
    fs.writeFileSync(f, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    return f;
}

(async () => {
    // --- Case 1: 244-scene script, AI works, context must reach late batches ---
    {
        const dir = freshDir();
        const tmpFile = writeJpeg(dir);
        const scenes = buildScenes(244);
        const calls = [];
        const flow = stubFlowImageEngine(tmpFile);
        const restores = stubConnectedAccount().concat([
            stubAi({ onCall: c => calls.push(c) })
        ]);
        try {
            await Worker.makeAiImages('job-r53', scenes, basePayload(), dir, () => {}, {});

            const bibleCalls = calls.filter(c => c.kind === 'bible');
            const sceneCalls = calls.filter(c => c.kind === 'scenes');
            const sizes = sceneCalls.map(c => c.nums.length);

            ok(bibleCalls.length === 1, 'expected exactly one story-bible call, got ' + bibleCalls.length);
            ok(sceneCalls.length > 1, 'expected batched calls, got ' + sceneCalls.length);
            ok(Math.max.apply(null, sizes) <= 24, 'a batch exceeded 24 scenes: ' + Math.max.apply(null, sizes));
            const missing = scenes.filter(s => !String(s.image_prompt || '').trim());
            ok(missing.length === 0, missing.length + ' scene(s) got no prompt');
            const placeholder = scenes.filter(s => /^Cinematic AI prompt for scene/i.test(String(s.image_prompt || '')));
            ok(placeholder.length === 0, placeholder.length + ' scene(s) still hold placeholder prompts');
            const thin = scenes.filter(s => String(s.image_prompt || '').length < 60);
            ok(thin.length === 0, thin.length + ' scene(s) hold a too-short prompt');
            pass('bible-called-once', 'bibleCalls=1 sceneCalls=' + sceneCalls.length);
            pass('batched-by-length', 'calls=' + sceneCalls.length + ' maxBatch=' + Math.max.apply(null, sizes) + ' scenes=244');
            pass('all-prompts-written', 'missing=0 placeholders=0 thin=0');

            // Every batch carries the bible and both digests.
            const blind = sceneCalls.filter(c => !/=== STORY BIBLE/.test(c.prompt) || !/WHAT ALREADY HAPPENED/.test(c.prompt));
            ok(blind.length === 0, blind.length + ' batch(es) had no bible or no "what happened" block');
            const noBibleName = sceneCalls.filter(c => !/sun-cracked skin/.test(c.prompt));
            ok(noBibleName.length === 0, noBibleName.length + ' batch(es) did not carry the character descriptions');
            pass('every-batch-has-context', 'bible+digest on ' + sceneCalls.length + '/' + sceneCalls.length + ' batches');
            pass('characters-locked-in-every-batch', 'sun-cracked skin present in all batches');

            // The prompt must stay inside a sane context window no matter how long
            // the script is — the bible and both digests are capped, so it cannot grow.
            const maxPrompt = Math.max.apply(null, sceneCalls.map(c => c.prompt.length));
            const minPrompt = Math.min.apply(null, sceneCalls.map(c => c.prompt.length));
            ok(maxPrompt < 14000, 'a prompt grew to ' + maxPrompt + ' characters');
            pass('prompt-size-bounded', 'min=' + minPrompt + ' max=' + maxPrompt + ' chars');

            // The decisive check: a LATE batch must know how the video opened.
            const late = sceneCalls
                .filter(c => c.nums.length && c.nums[0] > 200)
                .sort((a, b) => b.nums[0] - a.nums[0])[0];
            ok(!!late, 'no late batch found');
            const afterHeader = late.prompt.split('WHAT ALREADY HAPPENED EARLIER IN THIS VIDEO')[1] || '';
            ok(/Three men walked out of a Death Valley canyon/.test(afterHeader),
                'the late batch cannot see the opening line of the video');
            ok(/Scenes \d+ to \d+ of 244/.test(late.prompt), 'the late batch has no position line');
            pass('late-batch-knows-the-opening', 'batch at scene ' + late.nums[0] + ' sees the first line');

            // The first batch must say there is nothing before it, not invent one.
            const first = sceneCalls.find(c => c.nums[0] === 1);
            ok(!!first, 'no first batch');
            ok(/this is the opening of the video/.test(first.prompt), 'the first batch has no "opening" marker');
            pass('first-batch-marked-as-opening', 'no phantom history');

            ok(flow.scenes === 244, 'Flow received ' + flow.scenes + ' scene(s), expected 244');
            pass('flow-rendered-after-prompts', 'flowScenes=' + flow.scenes);
        } catch (err) {
            fail('long-script-context', err && err.stack ? err.stack : String(err));
        } finally {
            restores.forEach(fn => { try { fn(); } catch (_) {} });
            flow.restore();
        }
    }

    // --- Case 2: blocked account stops before Gemini Visual Studio ---
    {
        const dir = freshDir();
        const tmpFile = writeJpeg(dir);
        const scenes = buildScenes(244);
        const flow = stubFlowImageEngine(tmpFile);
        const restores = stubConnectedAccount().concat([
            patch(AG, 'chatCompletion', async ({ messages }) => {
                const prompt = String((messages && messages[0] && messages[0].content) || '');
                if (/Write a compact STORY BIBLE/i.test(prompt)) return { content: JSON.stringify(BIBLE) };
                const e = new Error('Every available Antigravity model was busy or out of capacity.');
                e.code = 'AG_CAPACITY';
                throw e;
            })
        ]);
        try {
            let thrown = null;
            try { await Worker.makeAiImages('job-r53-blocked', scenes, basePayload(), dir, () => {}, {}); }
            catch (e) { thrown = e; }
            ok(thrown && thrown.code === 'AG_PROMPTS_NOT_GENERATED', 'code=' + (thrown && thrown.code));
            ok(/NOT generated/i.test(String(thrown.message)), 'message=' + (thrown && thrown.message));
            ok(flow.calls === 0, 'Flow was opened ' + flow.calls + ' time(s) despite missing prompts');
            const localDerived = scenes.filter(s => /^A clear, detailed scene that shows:/i.test(String(s.image_prompt || '')));
            ok(localDerived.length === 0, localDerived.length + ' scene(s) silently used local prompts');
            pass('blocked-stops-before-gemini', thrown.code);
            pass('blocked-never-opens-flow', 'flowCalls=0');
            pass('blocked-no-local-prompt-substitute', 'localDerived=0');
        } catch (err) {
            fail('blocked-prompts', err && err.stack ? err.stack : String(err));
        } finally {
            restores.forEach(fn => { try { fn(); } catch (_) {} });
            flow.restore();
        }
    }

    // --- Case 3: model truncates a long batch, the repair pass fills the gaps ---
    {
        const dir = freshDir();
        const tmpFile = writeJpeg(dir);
        const scenes = buildScenes(60);
        const flow = stubFlowImageEngine(tmpFile);
        const restores = stubConnectedAccount().concat([
            patch(AG, 'chatCompletion', async ({ messages }) => {
                const prompt = String((messages && messages[0] && messages[0].content) || '');
                if (/Write a compact STORY BIBLE/i.test(prompt)) return { content: JSON.stringify(BIBLE) };
                const nums = sceneNumbersIn(prompt);
                // Long batches truncate; small repair batches answer fully.
                const reply = nums.length > 8 ? nums.slice(0, nums.length - 2) : nums;
                return { content: JSON.stringify(reply.map(n => ({ scene_number: n, prompt: realisticPrompt({ narration: `canyon crossing ${n}` }, n) }))) };
            })
        ]);
        try {
            await Worker.makeAiImages('job-r53-partial', scenes, basePayload(), dir, () => {}, {});
            const missing = scenes.filter(s => !String(s.image_prompt || '').trim());
            ok(missing.length === 0, missing.length + ' scene(s) still without a prompt after repair');
            pass('truncated-batch-repaired', 'scenes=60 missing=0');
        } catch (err) {
            fail('partial-list-repair', err && err.stack ? err.stack : String(err));
        } finally {
            restores.forEach(fn => { try { fn() } catch (_) {} });
            flow.restore();
        }
    }

    // --- Case 4: a checkpoint from a DIFFERENT script must be ignored ---
    {
        const dir = freshDir();
        const tmpFile = writeJpeg(dir);
        const scenes = buildScenes(40);
        // A stale checkpoint written by another video, matching scene numbers.
        const stale = {};
        for (let i = 1; i <= 40; i++) stale[String(i)] = `STALE PROMPT FROM ANOTHER VIDEO ${i}`;
        fs.writeFileSync(path.join(dir, 'image-prompts.partial.json'), JSON.stringify({ sig: 'v1:999:12345:other', prompts: stale }));

        const flow = stubFlowImageEngine(tmpFile);
        const calls = [];
        const restores = stubConnectedAccount().concat([
            stubAi({ onCall: c => calls.push(c) })
        ]);
        try {
            await Worker.makeAiImages('job-r53-stale', scenes, basePayload(), dir, () => {}, {});
            const staleKept = scenes.filter(s => /^STALE PROMPT FROM ANOTHER VIDEO/.test(String(s.image_prompt || '')));
            ok(staleKept.length === 0, staleKept.length + ' scene(s) inherited another video\'s prompts');
            const sceneCalls = calls.filter(c => c.kind === 'scenes');
            ok(sceneCalls.length > 0, 'no prompt call was made — the stale checkpoint was trusted');
            pass('stale-checkpoint-ignored', 'sceneCalls=' + sceneCalls.length + ' staleKept=0');
        } catch (err) {
            fail('stale-checkpoint', err && err.stack ? err.stack : String(err));
        } finally {
            restores.forEach(fn => { try { fn() } catch (_) {} });
            flow.restore();
        }
    }

    // --- Case 5: a checkpoint from THIS script resumes without re-billing ---
    {
        const dir = freshDir();
        const tmpFile = writeJpeg(dir);
        const scenes = buildScenes(40);
        // First run: let it write the checkpoint naturally, then run again.
        const flow1 = stubFlowImageEngine(tmpFile);
        const r1 = stubConnectedAccount().concat([stubAi({})]);
        try {
            await Worker.makeAiImages('job-r53-resume', scenes, basePayload(), dir, () => {}, {});
        } finally {
            r1.forEach(fn => { try { fn() } catch (_) {} });
            flow1.restore();
        }

        // Second run over the same scenes: every prompt already exists, so the
        // account must not be asked again.
        const scenes2 = buildScenes(40);
        const calls2 = [];
        const flow2 = stubFlowImageEngine(tmpFile);
        const r2 = stubConnectedAccount().concat([stubAi({ onCall: c => calls2.push(c) })]);
        try {
            await Worker.makeAiImages('job-r53-resume', scenes2, basePayload(), dir, () => {}, {});
            ok(calls2.length === 0, 'the account was asked ' + calls2.length + ' more time(s) for prompts it already had');
            const missing = scenes2.filter(s => !String(s.image_prompt || '').trim());
            ok(missing.length === 0, missing.length + ' scene(s) lost their prompt on resume');
            pass('resume-skips-finished-work', 'extraCalls=0 scenes=40');
        } catch (err) {
            fail('resume', err && err.stack ? err.stack : String(err));
        } finally {
            r2.forEach(fn => { try { fn() } catch (_) {} });
            flow2.restore();
        }
    }

    // --- Case 6: the scene PLANNER also sees the earlier sections ---
    {
        const dir = freshDir();
        // A long script: numbered sentences so we can prove section 2 saw section 1.
        const sentences = [];
        for (let i = 1; i <= 240; i++) sentences.push(`Marker sentence number ${i} describes the canyon crossing in detail.`);
        const longScript = sentences.join(' ');

        const seen = [];
        const restores = stubConnectedAccount().concat([
            patch(AG, 'chatCompletion', async ({ messages }) => {
                const prompt = String((messages && messages[0] && messages[0].content) || '');
                if (/Write a compact STORY BIBLE/i.test(prompt)) return { content: JSON.stringify(BIBLE) };
                const sec = prompt.match(/SECTION:\s*(\d+)\s*of\s*(\d+)/);
                const idx = sec ? parseInt(sec[1], 10) : 0;
                const bodyMatch = prompt.match(/Script Text for this section:\n([\s\S]*?)\n\nCRITICAL:/);
                const body = bodyMatch ? bodyMatch[1] : '';
                seen.push({ idx, prompt, body });
                // Answer with the chunk's own sentences, so coverage stays complete.
                const parts = body.split(/(?<=\.)\s+/).filter(Boolean);
                const scenes = [];
                let n = 0;
                for (const p of parts) {
                    n++;
                    scenes.push({ narration: p, search_terms: ['Death Valley canyon'], image_prompt: 'x', source: 'ai_images' });
                }
                return { content: JSON.stringify(scenes) };
            })
        ]);
        try {
            const planned = await Worker.planWithAi('job-r53-plan', longScript, 'Death Valley survival story', '16:9', 'ai_images', null, [], null, { ...basePayload() });
            ok(seen.length >= 3, 'expected several planner sections, got ' + seen.length);
            const first = seen.find(s => s.idx === 1);
            const second = seen.find(s => s.idx === 2);
            const third = seen.find(s => s.idx === 3);
            ok(!!first && !!second && !!third, 'missing section 1/2/3');
            ok(!/STORY SO FAR/.test(first.prompt), 'the first section was given a phantom "story so far"');
            ok(/STORY SO FAR/.test(second.prompt), 'section 2 has no story-so-far block');
            ok(/Marker sentence number 1 /.test(second.prompt), 'section 2 cannot see the opening sentence');
            ok(/Marker sentence number 1 /.test(third.prompt), 'section 3 cannot see the opening sentence');
            ok(Array.isArray(planned) && planned.length > 0, 'the planner returned no scenes');
            pass('planner-first-section-has-no-history', 'section 1 clean');
            pass('planner-later-sections-see-the-start', 'sections=' + seen.length + ' startVisible=true');
            pass('planner-still-returns-scenes', 'scenes=' + planned.length);
        } catch (err) {
            fail('planner-context', err && err.stack ? err.stack : String(err));
        } finally {
            restores.forEach(fn => { try { fn(); } catch (_) {} });
        }
    }

    console.log('---');
    if (failures) console.log('LONG SCRIPT CONTEXT CHECKS fail=' + failures + ' total=' + checks);
    else console.log('LONG SCRIPT CONTEXT CHECKS pass=' + checks + ' fail=0');
})();
