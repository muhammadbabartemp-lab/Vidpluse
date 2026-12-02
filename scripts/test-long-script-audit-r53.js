/**
 * ROUND 53 audit gate — the edge cases the happy-path gate missed.
 *
 * Proves:
 *  - Pause/Cancel (STOPPED/HALTED) is never swallowed and never opens Flow
 *  - a same-length script edit cannot reuse another script's checkpoint or bible
 *  - an interrupted run resumes only the missing prompts
 *  - no account + offline cloud fails closed (no narration-derived substitute)
 *  - malformed AI prompt objects fail closed
 *  - narration coverage is verbatim and ordered, not a 70% word bag
 *  - a transient bible failure is not cached forever
 *  - digests keep the continuity seam inside their character cap
 *  - batches respect the real character budget after tail folding
 *  - cloud planner requests carry bounded context, not the whole script
 *
 * Plain Node, no network, Flow always stubbed:
 *   node scripts/test-long-script-audit-r53.js
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = 'D:/Downloads/Vidpluse';
const AG = require(path.join(ROOT, 'src', 'engine', 'antigravityManager.js'));
const apiClient = require(path.join(ROOT, 'src', 'engine', 'apiClient.js'));
const Worker = require(path.join(ROOT, 'src', 'engine', 'localPipelineWorker.js'));

let failures = 0;
let checks = 0;
function pass(label, detail) { checks++; console.log('PASS ' + label + (detail ? ' — ' + detail : '')); }
function fail(label, detail) { checks++; failures++; console.error('FAIL ' + label + (detail ? ' — ' + detail : '')); process.exitCode = 1; }
function ok(cond, msg) { if (!cond) throw new Error(msg); }
function patch(obj, name, fn) {
    const had = Object.prototype.hasOwnProperty.call(obj, name);
    const prev = obj[name];
    obj[name] = fn;
    return () => { if (had) obj[name] = prev; else delete obj[name]; };
}

const FUTURE = new Date(Date.now() + 3600 * 1000).toISOString();
const BIBLE = {
    title: 'Four Men, One Canteen',
    subject: 'Death Valley survival story',
    setting: 'Death Valley, June 1996',
    characters: [{ name: 'Ray', look: 'sun-cracked skin, faded blue cap' }],
    locations: ['Dry wash canyon'],
    palette: 'bleached ochre',
    tone: 'tense documentary',
    beats: ['They leave a man behind', 'Water runs out', 'Rangers search at dusk']
};

function stubConnectedAccount() {
    return [
        patch(AG, 'listAccounts', () => [{ email: 'ai@example.com', file: 'ai.json', expired: FUTURE, disabled: false }]),
        patch(AG, 'checkProxyStatus', async () => ({
            online: true, accountsCount: 1, accounts: [{ email: 'ai@example.com', expired: FUTURE }],
            models: ['gemini-3-flash'],
            settings: { enabled: true, imagePromptModel: 'gemini-3-flash', primaryModel: 'gemini-3-flash' }
        }))
    ];
}

function stubNoAccount() {
    return [
        patch(AG, 'listAccounts', () => []),
        patch(AG, 'checkProxyStatus', async () => ({
            online: false, accountsCount: 0, accounts: [], models: [], settings: { enabled: true }
        }))
    ];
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

function stubAi({ onCall, promptFor, bibleFor } = {}) {
    return patch(AG, 'chatCompletion', async ({ messages }) => {
        const prompt = String((messages && messages[0] && messages[0].content) || '');
        if (/Write a compact STORY BIBLE/i.test(prompt)) {
            if (onCall) onCall({ kind: 'bible', prompt });
            if (bibleFor) return bibleFor(prompt);
            return { content: JSON.stringify(BIBLE) };
        }
        const nums = sceneNumbersIn(prompt);
        if (onCall) onCall({ kind: 'scenes', prompt, nums });
        if (promptFor) return promptFor(nums, prompt);
        return {
            content: JSON.stringify(nums.map(n => ({
                scene_number: n,
                prompt: `35mm cinematic shot for scene ${n}, canyon dust and hard sun, 16:9, no text, no logos`
            })))
        };
    });
}

function stubFlowImageEngine(tmpFile) {
    const flowPath = require.resolve(path.join(ROOT, 'src', 'engine', 'flowImageEngine.js'));
    const prev = require.cache[flowPath];
    const state = { calls: 0, scenes: 0, bad: [] };
    require.cache[flowPath] = {
        id: flowPath, filename: flowPath, loaded: true,
        exports: {
            generate: async (items, options = {}) => {
                state.calls++;
                state.scenes += items.length;
                if (typeof options.onProgress === 'function') options.onProgress(0, items.length, 'Flow started');
                for (const it of items) {
                    if (typeof it.prompt !== 'string' || !it.prompt.trim() || it.prompt.length < 30 || /\[object Object\]/.test(it.prompt)) {
                        state.bad.push(String(it.key) + ':' + String(it.prompt).slice(0, 40));
                    }
                }
                const out = {};
                for (const it of items) out[it.key] = { path: tmpFile };
                return out;
            }
        }
    };
    state.restore = () => { if (prev) require.cache[flowPath] = prev; else delete require.cache[flowPath]; };
    return state;
}

let seq = 0;
function freshDir() {
    const dir = path.join(os.tmpdir(), `vidpulse-r53a-${process.pid}-${Date.now()}-${++seq}`);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}
function jpeg(dir) {
    const f = path.join(dir, 'scene.jpg');
    fs.writeFileSync(f, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    return f;
}
function buildScenes(count, middleText = '') {
    const out = [];
    for (let i = 1; i <= count; i++) {
        out.push({
            scene_number: i,
            narration: middleText && i === Math.ceil(count / 2)
                ? middleText
                : `The canyon crossing at marker ${i} continues through cracked mud and hard white light under a cloudless sky.`,
            text: '', visual_source: 'ai_images'
        });
    }
    return out;
}
function payload() {
    return { aspect_ratio: '16:9', topic: 'Death Valley survival story', image_source: 'ai_images', image_pacing: '0', niche_style_lock: false };
}

(async () => {
    // 1. Pause/Cancel inside prompt progress must propagate, not open Flow.
    {
        const dir = freshDir(), tmp = jpeg(dir), scenes = buildScenes(60);
        const flow = stubFlowImageEngine(tmp);
        let stopped = false;
        const restores = stubConnectedAccount().concat([stubAi({})]);
        try {
            let thrown = null;
            try {
                await Worker.makeAiImages('audit-stop', scenes, payload(), dir, (done, total, message) => {
                    if (!stopped && done > 0 && /Writing AI image prompts/.test(String(message || ''))) {
                        stopped = true;
                        const e = new Error('Stopped by user'); e.code = 'STOPPED'; throw e;
                    }
                }, {});
            } catch (e) { thrown = e; }
            ok(stopped, 'the progress callback never reached a completed batch');
            ok(thrown && thrown.code === 'STOPPED', 'STOPPED was swallowed/replaced: ' + (thrown && thrown.code));
            ok(flow.calls === 0, 'Flow opened ' + flow.calls + ' time(s) after cancellation');
            pass('cancel-propagates', 'code=STOPPED flowCalls=0');
        } catch (e) { fail('cancel-propagates', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); flow.restore(); }
    }

    // 2. Same scene count, same total length, same head/tail, changed middle:
    //    both the prompt checkpoint and the bible cache must be rejected.
    {
        const dir = freshDir(), tmp = jpeg(dir);
        const oldMiddle = 'ALPHA '.repeat(30).trim();
        const newMiddle = 'BRAVO '.repeat(30).trim();
        ok(oldMiddle.length === newMiddle.length, 'fixture middle texts differ in length');
        const first = buildScenes(40, oldMiddle);
        const flow1 = stubFlowImageEngine(tmp);
        let bible1 = 0;
        const r1 = stubConnectedAccount().concat([stubAi({ onCall: c => { if (c.kind === 'bible') bible1++; } })]);
        try { await Worker.makeAiImages('audit-sig', first, payload(), dir, () => {}, {}); }
        finally { r1.forEach(fn => { try { fn(); } catch (_) {} }); flow1.restore(); }
        ok(bible1 === 1, 'first run bible calls=' + bible1);

        const second = buildScenes(40, newMiddle);
        const flow2 = stubFlowImageEngine(tmp);
        let bible2 = 0, sceneCalls = 0;
        const r2 = stubConnectedAccount().concat([stubAi({
            onCall: c => { if (c.kind === 'bible') bible2++; else sceneCalls++; },
            promptFor: (nums) => ({
                content: JSON.stringify(nums.map(n => ({
                    scene_number: n,
                    prompt: `NEW SCRIPT PROMPT scene ${n}, ${n === 20 ? 'BRAVO' : 'canyon'}, 35mm, hard sun, 16:9, no text`
                })))
            })
        })]);
        try {
            await Worker.makeAiImages('audit-sig', second, payload(), dir, () => {}, {});
            const middle = second.find(s => s.scene_number === 20);
            ok(sceneCalls > 0, 'the changed script reused the old checkpoint and skipped prompt writing');
            ok(bible2 === 1, 'the changed script reused the old story bible');
            ok(/BRAVO/.test(String(middle.image_prompt)) && !/ALPHA/.test(String(middle.image_prompt)),
                'scene 20 kept the previous script prompt: ' + String(middle.image_prompt).slice(0, 80));
            pass('same-length-script-edit-invalidates-cache', 'bibleCalls=1 sceneCalls=' + sceneCalls + ' oldPromptKept=0');
        } catch (e) { fail('same-length-script-edit-invalidates-cache', e.stack || String(e)); }
        finally { r2.forEach(fn => { try { fn(); } catch (_) {} }); flow2.restore(); }
    }

    // 3. A run cancelled after some batches resumes only the missing prompts.
    {
        const dir = freshDir(), tmp = jpeg(dir), scenes = buildScenes(120);
        const flow1 = stubFlowImageEngine(tmp);
        let sceneCall = 0;
        const r1 = stubConnectedAccount().concat([stubAi({
            promptFor: (nums) => {
                sceneCall++;
                if (sceneCall === 2) { const e = new Error('Stopped by user'); e.code = 'STOPPED'; throw e; }
                return { content: JSON.stringify(nums.map(n => ({ scene_number: n, prompt: `Saved prompt scene ${n}, 35mm canyon light, 16:9, no text` }))) };
            }
        })]);
        try {
            let thrown = null;
            try { await Worker.makeAiImages('audit-resume', scenes, payload(), dir, () => {}, {}); }
            catch (e) { thrown = e; }
            ok(thrown && thrown.code === 'STOPPED', 'first run did not stop: ' + (thrown && thrown.code));
        } finally { r1.forEach(fn => { try { fn(); } catch (_) {} }); flow1.restore(); }

        const before = scenes.filter(s => typeof s.image_prompt === 'string' && s.image_prompt.trim()).length;
        ok(before > 0 && before < scenes.length, 'partial checkpoint has ' + before + ' prompts');

        const second = buildScenes(120);
        const flow2 = stubFlowImageEngine(tmp);
        let sceneCalls = 0, asked = 0;
        const r2 = stubConnectedAccount().concat([stubAi({ onCall: c => { if (c.kind === 'scenes') { sceneCalls++; asked += c.nums.length; } } })]);
        try {
            await Worker.makeAiImages('audit-resume', second, payload(), dir, () => {}, {});
            const missing = second.filter(s => !(typeof s.image_prompt === 'string' && s.image_prompt.trim()));
            ok(missing.length === 0, 'resume lost ' + missing.length + ' prompt(s)');
            ok(sceneCalls > 0, 'resume made no calls for the missing prompts');
            ok(asked <= scenes.length - before, 'resume re-asked finished work: asked=' + asked + ' alreadyHad=' + before);
            ok(flow2.bad.length === 0, 'Flow got malformed prompts: ' + flow2.bad.join(','));
            pass('partial-resume', 'alreadyHad=' + before + ' asked=' + asked + ' missing=0');
        } catch (e) { fail('partial-resume', e.stack || String(e)); }
        finally { r2.forEach(fn => { try { fn(); } catch (_) {} }); flow2.restore(); }
    }

    // 4. No Antigravity account + offline cloud must fail closed, not open Flow.
    {
        const dir = freshDir(), tmp = jpeg(dir), scenes = buildScenes(12);
        const flow = stubFlowImageEngine(tmp);
        const restores = stubNoAccount().concat([
            patch(apiClient, 'imagePrompts', async () => { const e = new Error('Local-only mode'); e.code = 'LOCAL_ONLY'; throw e; })
        ]);
        try {
            let thrown = null;
            try { await Worker.makeAiImages('audit-offline', scenes, payload(), dir, () => {}, {}); }
            catch (e) { thrown = e; }
            ok(thrown && thrown.code === 'AG_PROMPTS_NOT_GENERATED', 'code=' + (thrown && thrown.code));
            ok(/NOT generated/.test(String(thrown.message)), 'message=' + (thrown && thrown.message));
            ok(flow.calls === 0, 'Flow opened with no AI prompts');
            ok(scenes.every(s => !/^A clear, detailed scene that shows:/.test(String(s.image_prompt || ''))),
                'narration-derived prompt was used as a substitute');
            pass('no-account-fails-closed', 'flowCalls=0 localSubstitutes=0');
        } catch (e) { fail('no-account-fails-closed', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); flow.restore(); }
    }

    // 5. A structured prompt object must not count as a generated string.
    {
        const dir = freshDir(), tmp = jpeg(dir), scenes = buildScenes(12);
        const flow = stubFlowImageEngine(tmp);
        const restores = stubConnectedAccount().concat([stubAi({
            promptFor: (nums) => ({ content: JSON.stringify(nums.map(n => ({ scene_number: n, prompt: { text: 'object prompt ' + n } }))) })
        })]);
        try {
            let thrown = null;
            try { await Worker.makeAiImages('audit-object', scenes, payload(), dir, () => {}, {}); }
            catch (e) { thrown = e; }
            ok(thrown && thrown.code === 'AG_PROMPTS_NOT_GENERATED', 'code=' + (thrown && thrown.code));
            ok(flow.calls === 0, 'Flow opened with [object Object] prompts');
            pass('malformed-prompt-fails-closed', 'flowCalls=0');
        } catch (e) { fail('malformed-prompt-fails-closed', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); flow.restore(); }
    }

    // 6. Narration must be verbatim AND ordered; 70% is not good enough.
    {
        const source = 'alpha beta gamma delta epsilon zeta';
        const missing = Worker.ensureNarrationCoverage([{ narration: 'alpha beta gamma delta' }], source, 1);
        ok(missing.map(s => s.narration).join(' ') === source, 'missing words were accepted: ' + missing.map(s => s.narration).join(' '));
        const reordered = Worker.ensureNarrationCoverage([{ narration: 'zeta epsilon delta gamma beta alpha' }], source, 1);
        ok(reordered.map(s => s.narration).join(' ') === source, 'reordered narration was accepted: ' + reordered.map(s => s.narration).join(' '));
        const exact = Worker.ensureNarrationCoverage([{ narration: source }], source, 1);
        ok(exact.map(s => s.narration).join(' ') === source, 'verbatim narration was rewritten');
        pass('coverage-verbatim-and-ordered', 'missing/reordered restored, exact kept');
    }

    // 7. A transient bible failure is retried, never cached as the fallback.
    {
        const dir = freshDir();
        const scenes = buildScenes(20);
        let calls = 0;
        const restore = patch(AG, 'chatCompletion', async () => {
            calls++;
            if (calls === 1) { const e = new Error('capacity'); e.code = 'AG_CAPACITY'; throw e; }
            return { content: JSON.stringify(BIBLE) };
        });
        try {
            const first = await Worker.buildStoryBible({ script: Worker.fullScript(scenes), scenes, payload: payload(), model: 'm', workDir: dir });
            ok(first.fallback === true, 'first failed bible was not a fallback');
            ok(!fs.existsSync(Worker.storyBiblePath(dir)), 'the fallback bible was cached permanently');
            const second = await Worker.buildStoryBible({ script: Worker.fullScript(scenes), scenes, payload: payload(), model: 'm', workDir: dir });
            ok(calls === 2, 'bible was not retried after a transient failure (calls=' + calls + ')');
            ok(!second.fallback && second.subject === BIBLE.subject, 'second bible did not recover');
            ok(fs.existsSync(Worker.storyBiblePath(dir)), 'successful bible was not cached');
            pass('transient-bible-not-cached', 'calls=2 recovered=true');
        } catch (e) { fail('transient-bible-not-cached', e.stack || String(e)); }
        finally { restore(); }
    }

    // 8. Digests keep the reserved seam, even when sampled lines fill the budget.
    {
        const scenes = [];
        for (let i = 1; i <= 120; i++) {
            scenes.push({ scene_number: i, narration: `Scene ${i} marker ` + 'long descriptive words about the canyon crossing '.repeat(2) });
        }
        const digest = Worker.storyDigest(scenes, 120, 1200);
        ok(digest.length <= 1200, 'digest exceeded cap: ' + digest.length);
        ok(/immediately before this section, verbatim/.test(digest), 'seam label was sliced off');
        ok(/Scene 120 marker/.test(digest), 'immediately preceding line was sliced off');
        ok(/Scene 1 marker/.test(digest), 'opening line was dropped');
        const chunks = Array.from({ length: 40 }, (_, i) => `Section ${i + 1} marker ` + 'text '.repeat(120) + `END-${i + 1}`);
        const cd = Worker.chunksDigest(chunks, 40, 1200);
        ok(cd.length <= 1200 && /immediately before this section/.test(cd) && /END-40/.test(cd),
            'chunk digest lost its seam or exceeded its cap');
        pass('digest-seam-preserved', 'story=' + digest.length + ' chunks=' + cd.length + ' chars');
    }

    // 9. Tail folding must not exceed the real character budget.
    {
        const scenes = [{ scene_number: 1, narration: 'A'.repeat(4100) }];
        for (let i = 2; i <= 9; i++) scenes.push({ scene_number: i, narration: 'tiny line ' + i });
        const batches = Worker.sizePromptBatches(scenes);
        const costs = batches.map(b => b.reduce((n, s) => n + Worker.promptSceneText(s).length + 60, 0));
        ok(batches.length >= 1, 'no batches');
        ok(batches.every(b => b.length <= 24), 'a batch exceeded 24 scenes');
        ok(Math.max.apply(null, costs) <= 4200, 'a batch exceeded the character budget: ' + Math.max.apply(null, costs));
        pass('batch-budget-includes-tail', 'batches=' + batches.length + ' maxChars=' + Math.max.apply(null, costs));
    }

    // 10. Cloud planner context is bounded, not the whole script in every call.
    {
        const dir = freshDir();
        const sentences = [];
        for (let i = 1; i <= 1200; i++) sentences.push(`Marker ${i} describes the long canyon crossing in careful detail.`);
        const script = sentences.join(' ');
        const captured = [];
        const restores = stubNoAccount().concat([
            patch(apiClient, 'planScenes', async (videoId, chunk, topic, ar, visuals, style, sources, context) => {
                captured.push({ chunk: String(chunk || ''), context: String(context || '') });
                return [{ narration: chunk, search_terms: ['canyon'], image_prompt: '', source: 'web' }];
            })
        ]);
        try {
            const scenes = await Worker.planWithAi('audit-cloud', script, 'Death Valley', '16:9', 'web', null, [], null, { ...payload(), image_source: 'web' });
            ok(scenes.length > 0, 'cloud planner returned no scenes');
            ok(captured.length > 3, 'expected many cloud chunks, got ' + captured.length);
            const max = Math.max.apply(null, captured.map(c => c.context.length));
            ok(max <= 1600, 'cloud context grew to ' + max + ' chars (whole script is ' + script.length + ')');
            const selfLeak = captured.filter(c => c.context.includes(c.chunk.slice(0, 50)));
            ok(selfLeak.length === 0, 'cloud context included its own current chunk: ' + selfLeak.length);
            pass('cloud-planner-context-bounded', 'calls=' + captured.length + ' maxContext=' + max + ' selfLeak=0');
        } catch (e) { fail('cloud-planner-context-bounded', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); }
    }

    // 11. Mixed sources: continuity describes the WHOLE video, prompts only AI scenes.
    {
        const dir = freshDir(), tmp = jpeg(dir);
        const all = [];
        for (let i = 1; i <= 40; i++) {
            all.push({
                scene_number: i,
                narration: i === 30
                    ? 'STOCKMARKER the abandoned ranger station appears only in this stock scene.'
                    : `Full video line ${i} crosses the dry wash under hard white light.`,
                text: '', visual_source: i % 2 === 0 ? 'web' : 'ai_images'
            });
        }
        const ai = all.filter(s => s.visual_source === 'ai_images');
        const flow = stubFlowImageEngine(tmp);
        let biblePrompt = '';
        let positions = [];
        const restores = stubConnectedAccount().concat([stubAi({
            onCall: c => {
                if (c.kind === 'bible') biblePrompt = c.prompt;
                else positions.push((c.prompt.match(/Scenes \d+ to \d+ of \d+/) || [''])[0]);
            }
        })]);
        try {
            await Worker.makeAiImages('audit-mixed', ai, payload(), dir, () => {}, { allScenes: all });
            ok(/STOCKMARKER/.test(biblePrompt), 'the bible did not read the stock-only part of the video');
            ok(positions.length > 0 && positions.every(p => /of 40$/.test(p)),
                'continuity used the AI subset instead of the whole video: ' + positions.slice(0, 2).join(' | '));
            ok(flow.scenes === ai.length, 'Flow got ' + flow.scenes + ' scenes, expected ' + ai.length);
            pass('mixed-source-uses-whole-video-context', 'aiScenes=' + ai.length + ' contextScenes=40');
        } catch (e) { fail('mixed-source-uses-whole-video-context', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); flow.restore(); }
    }

    // 12. buildStoryboard must receive shouldAbort (the parameter is used by
    // custom-audio alignment and caption-sync pause/cancel).
    {
        const abort = () => false;
        let seen = null;
        const restores = [
            patch(Worker, 'buildStoryboard', async (args) => { seen = args; return { ok: true }; }),
            patch(apiClient, 'startDesktopJob', async () => ({ video_id: 'audit-wire', credits_charged: 0, credits_remaining: 1 }))
        ];
        try {
            const scenes = buildScenes(4);
            await Worker.prepareStoryboard({
                project_id: 'audit-wire-' + Date.now() + '-' + Math.random().toString(36).slice(2),
                user_script: scenes.map(s => s.narration).join(' '),
                scenes, topic: 'Death Valley', image_source: 'ai_images'
            }, () => {}, abort);
            ok(seen && seen.shouldAbort === abort, 'buildStoryboard did not receive shouldAbort');
            pass('should-abort-wired', 'buildStoryboard.shouldAbort present');
        } catch (e) { fail('should-abort-wired', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); }
    }

    // 13. HALTED is control flow too, not a prompt failure.
    {
        const dir = freshDir(), tmp = jpeg(dir), scenes = buildScenes(24);
        const flow = stubFlowImageEngine(tmp);
        let halted = false;
        const restores = stubConnectedAccount().concat([stubAi({})]);
        try {
            let thrown = null;
            try {
                await Worker.makeAiImages('audit-halted', scenes, payload(), dir, (done, total, message, phase) => {
                    if (!halted && phase === 'prompts' && done > 0) {
                        halted = true;
                        const e = new Error('Sibling failed'); e.code = 'HALTED'; throw e;
                    }
                }, {});
            } catch (e) { thrown = e; }
            ok(halted, 'prompt progress never completed a batch');
            ok(thrown && thrown.code === 'HALTED', 'HALTED was swallowed: ' + (thrown && thrown.code));
            ok(flow.calls === 0, 'Flow opened after HALTED');
            pass('halted-propagates', 'code=HALTED flowCalls=0');
        } catch (e) { fail('halted-propagates', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); flow.restore(); }
    }

    // 14. Changing aspect ratio invalidates prompt checkpoints.
    {
        const dir = freshDir(), tmp = jpeg(dir);
        const first = buildScenes(20);
        const flow1 = stubFlowImageEngine(tmp);
        const r1 = stubConnectedAccount().concat([stubAi({})]);
        try { await Worker.makeAiImages('audit-aspect', first, payload(), dir, () => {}, {}); }
        finally { r1.forEach(fn => { try { fn(); } catch (_) {} }); flow1.restore(); }

        const second = buildScenes(20);
        const flow2 = stubFlowImageEngine(tmp);
        let sceneCalls = 0;
        const r2 = stubConnectedAccount().concat([stubAi({ onCall: c => { if (c.kind === 'scenes') sceneCalls++; } })]);
        try {
            await Worker.makeAiImages('audit-aspect', second, { ...payload(), aspect_ratio: '9:16' }, dir, () => {}, {});
            ok(sceneCalls > 0, '16:9 prompts were reused for a 9:16 retry');
            pass('aspect-change-invalidates-checkpoint', 'sceneCalls=' + sceneCalls);
        } catch (e) { fail('aspect-change-invalidates-checkpoint', e.stack || String(e)); }
        finally { r2.forEach(fn => { try { fn(); } catch (_) {} }); flow2.restore(); }
    }

    // 15. Forward digest labels the NEXT line, not the final line.
    {
        const scenes = [];
        for (let i = 1; i <= 30; i++) scenes.push({ scene_number: i, narration: `Scene ${i} line about the canyon crossing.` });
        const ahead = Worker.scenesAheadDigest(scenes, 10, 700);
        ok(/the next line of the video/.test(ahead), 'forward digest has no next-line seam');
        ok(/Scene 11 line/.test(ahead), 'forward digest does not start at scene 11');
        ok(!/the line immediately before this section/.test(ahead), 'forward digest uses the backward label');
        pass('ahead-digest-labels-next-line', 'scene11 present, backward label absent');
    }

    // 16. Object-shaped bible locations/beats must not become [object Object].
    {
        const dir = freshDir();
        const restore = patch(AG, 'chatCompletion', async () => ({
            content: JSON.stringify({
                ...BIBLE,
                locations: [{ name: 'Dry wash canyon' }, { cue: 'rust-red walls' }],
                beats: [{ text: 'They leave a man behind' }, { beat: 'Water runs out' }]
            })
        }));
        try {
            const bible = await Worker.buildStoryBible({ script: 'A canyon story with enough text to build a bible.', scenes: buildScenes(4), payload: payload(), model: 'm', workDir: dir });
            const serialized = JSON.stringify(bible);
            ok(!/\[object Object\]/.test(serialized), 'bible contains [object Object]');
            ok(bible.locations.includes('Dry wash canyon') && bible.beats.includes('Water runs out'), 'object-shaped bible fields were lost');
            pass('bible-object-fields', 'locations=' + bible.locations.length + ' beats=' + bible.beats.length);
        } catch (e) { fail('bible-object-fields', e.stack || String(e)); }
        finally { restore(); }
    }

    // 17. An account error in a later planner chunk keeps the earlier AI plans.
    {
        const words = [];
        for (let i = 1; i <= 1200; i++) words.push(`word${i}`);
        const script = words.join(' ');
        let calls = 0;
        const restore = patch(AG, 'chatCompletion', async ({ messages }) => {
            const prompt = String((messages && messages[0] && messages[0].content) || '');
            const bodyMatch = prompt.match(/Script Text for this section:\n([\s\S]*?)\n\nCRITICAL:/);
            const body = bodyMatch ? bodyMatch[1] : '';
            calls++;
            if (calls > 1) { const e = new Error('capacity'); e.code = 'AG_CAPACITY'; throw e; }
            return { content: JSON.stringify([{
                narration: body,
                search_terms: ['canyon'],
                image_prompt: 'AI planned image prompt with enough detail for a real scene, 35mm anamorphic, hard sun, 16:9.',
                source: 'ai_images'
            }]) };
        });
        const account = stubConnectedAccount();
        try {
            const scenes = await Worker.planWithAi('audit-partial-plan', script, 'Death Valley', '16:9', 'ai_images', null, [], null, { ...payload() });
            ok(scenes.length > 0, 'planner returned no scenes');
            ok(scenes.some(s => /AI planned image prompt/.test(String(s.image_prompt || ''))),
                'the successful AI chunk was discarded when a later chunk failed');
            pass('partial-planner-keeps-ai-chunk', 'scenes=' + scenes.length + ' calls=' + calls);
        } catch (e) { fail('partial-planner-keeps-ai-chunk', e.stack || String(e)); }
        finally { account.forEach(fn => { try { fn(); } catch (_) {} }); restore(); }
    }

    // 18. Pause checkpoint must reference the FINAL (possibly cloned) scenes.
    {
        const dir = freshDir();
        const scenes = buildScenes(6);
        const state = {
            desktopJobId: 'audit-live-scenes',
            stages: { planned: true, voiced: true, aligned: true, visuals: true },
            language: { lang: 'en' },
            youtube: {},
            createdAt: new Date().toISOString()
        };
        const restores = [
            patch(Worker, 'makeThumbnail', async () => null),
            patch(apiClient, 'markDesktopReady', async () => ({ success: true }))
        ];
        try {
            const result = await Worker.buildStoryboard({
                payload: { ...payload(), project_id: 'audit-live-scenes', shot_templates_enabled: true, user_script: scenes.map(s => s.narration).join(' ') },
                state, scenes, projectId: 'audit-live-scenes', workDir: dir,
                voiceId: 'voice-107', customAudio: null, hasCustomAudio: false,
                script: scenes.map(s => s.narration).join(' '), report: () => {}, shouldAbort: () => false
            });
            ok(state.liveScenes === result.projectData.scenes, 'state.liveScenes points at the pre-template scene array');
            ok(state.liveScenes !== scenes, 'shot templates did not clone scenes; test cannot prove the stale-array case');
            state.liveScenes[0].localAssetPath = 'proof.jpg';
            ok(result.projectData.scenes[0].localAssetPath === 'proof.jpg', 'final scene did not receive the asset');
            pass('checkpoint-live-scenes-final', 'clones=' + (state.liveScenes !== scenes) + ' sameRef=true');
        } catch (e) { fail('checkpoint-live-scenes-final', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); }
    }

    // 19. Cloud-only prompt writing checkpoints and reports both phases.
    {
        const dir = freshDir(), tmp = jpeg(dir), scenes = buildScenes(12);
        const flow = stubFlowImageEngine(tmp);
        const phases = [];
        const restores = stubNoAccount().concat([
            patch(apiClient, 'imagePrompts', async (videoId, batch) => batch.map(s => ({
                scene_number: s.scene_number,
                prompt: `Cloud AI prompt for scene ${s.scene_number}, 35mm anamorphic, hard sun, 16:9, no text, no logos`
            })))
        ]);
        try {
            await Worker.makeAiImages('audit-cloud-write', scenes, payload(), dir, (d, t, m, phase) => {
                phases.push(String(phase || 'images'));
            }, {});
            const saved = JSON.parse(fs.readFileSync(path.join(dir, 'image-prompts.partial.json'), 'utf8'));
            ok(saved && saved.prompts && Object.keys(saved.prompts).length === scenes.length, 'cloud prompts were not checkpointed');
            ok(phases.includes('prompts') && phases.includes('images'), 'phases=' + Array.from(new Set(phases)).join(','));
            ok(flow.scenes === scenes.length, 'Flow got ' + flow.scenes + ' scenes');
            pass('cloud-prompts-checkpointed', 'saved=' + Object.keys(saved.prompts).length + ' phases=' + Array.from(new Set(phases)).join('+'));
        } catch (e) { fail('cloud-prompts-checkpointed', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); flow.restore(); }
    }

    // 20. A blocked account with no token file must NOT fall through to cloud.
    {
        const dir = freshDir(), tmp = jpeg(dir), scenes = buildScenes(12);
        const flow = stubFlowImageEngine(tmp);
        let cloudCalls = 0;
        const account = stubConnectedAccount();
        const restores = account.concat([
            patch(AG, 'listAccounts', () => []),
            patch(AG, 'chatCompletion', async () => { const e = new Error('capacity'); e.code = 'AG_CAPACITY'; throw e; }),
            patch(apiClient, 'imagePrompts', async () => { cloudCalls++; return []; })
        ]);
        try {
            let thrown = null;
            try { await Worker.makeAiImages('audit-blocked-cloud', scenes, payload(), dir, () => {}, {}); }
            catch (e) { thrown = e; }
            ok(thrown && thrown.code === 'AG_PROMPTS_NOT_GENERATED', 'code=' + (thrown && thrown.code));
            ok(cloudCalls === 0, 'blocked account fell through to cloud ' + cloudCalls + ' time(s)');
            ok(flow.calls === 0, 'Flow opened after a blocked account');
            pass('blocked-never-cloud', 'cloudCalls=0 flowCalls=0');
        } catch (e) { fail('blocked-never-cloud', e.stack || String(e)); }
        finally { restores.forEach(fn => { try { fn(); } catch (_) {} }); flow.restore(); }
    }

    // 21. Batching cost includes shot-template text, not just narration.
    {
        const scenes = [];
        for (let i = 1; i <= 24; i++) scenes.push({
            scene_number: i,
            narration: `Short line ${i} about the canyon.`,
            shot_direction: 'Camera: slow dolly in. Look: bleached ochre. Transition: whip pan. Graphics: none. '.repeat(4)
        });
        const batches = Worker.sizePromptBatches(scenes, 4200, payload());
        const costs = batches.map(b => b.reduce((n, s) => n +
            Worker.promptSceneText(s).length + 60 + String(s.shot_direction || '').length +
            String(Worker.motionCue(s, payload()) || '').length, 0));
        ok(Math.max.apply(null, costs) <= 4200, 'batch exceeded budget with template text: ' + Math.max.apply(null, costs));
        pass('batch-budget-includes-template-text', 'batches=' + batches.length + ' maxChars=' + Math.max.apply(null, costs));
    }

    console.log('---');
    if (failures) console.log('LONG SCRIPT AUDIT CHECKS fail=' + failures + ' total=' + checks);
    else console.log('LONG SCRIPT AUDIT CHECKS pass=' + checks + ' fail=0');
})().catch(e => { console.error('AUDIT GATE CRASH', e && e.stack ? e.stack : e); process.exitCode = 1; });
