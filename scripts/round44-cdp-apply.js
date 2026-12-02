'use strict';
// ROUND 44 — control the real running Electron app through CDP.
// Reads verified ROUND 43 artifacts and applies them through the app's own
// electronAPI, capturing a screenshot after every state-changing step.

const fs = require('fs');
const path = require('path');
const WebSocket = globalThis.WebSocket || require('ws');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round44-real-app');
const R43 = path.join(ROOT, 'screenshots', 'after', 'round43-competitor-template');
const SOURCE = 'https://www.youtube.com/@afterthecrown-j6q';
const CONTACT_SHEET = path.join(R43, 'competitor-contact-sheet.jpg').replace(/\\/g, '/');

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function cdp() {
    return new Promise((resolve, reject) => {
        httpGet('http://127.0.0.1:9222/json/list').then((raw) => {
            const targets = JSON.parse(raw);
            const target = targets.find(t => t.type === 'page' && t.url.includes('Vidpluse'))
                || targets.find(t => t.type === 'page');
            if (!target || !target.webSocketDebuggerUrl) {
                return reject(new Error('No CDP page target for VidPulse'));
            }
            const ws = new WebSocket(target.webSocketDebuggerUrl);
            let seq = 0;
            const pending = new Map();
            ws.on('message', (buf) => {
                const msg = JSON.parse(String(buf));
                if (msg.id && pending.has(msg.id)) {
                    const { resolve: done, reject: fail } = pending.get(msg.id);
                    pending.delete(msg.id);
                    if (msg.error) fail(new Error(JSON.stringify(msg.error)));
                    else done(msg.result);
                }
            });
            ws.on('error', reject);
            ws.on('open', () => {
                const send = (method, params) => new Promise((done, fail) => {
                    const id = ++seq;
                    pending.set(id, { resolve: done, reject: fail });
                    ws.send(JSON.stringify({ id, method, params: params || {} }));
                });
                resolve({ ws, send, target });
            });
        }).catch(reject);
    });
}

function httpGet(url) {
    return new Promise((resolve, reject) => {
        require('http').get(url, (res) => {
            let data = '';
            res.on('data', c => { data += c; });
            res.on('end', () => resolve(data));
        }).on('error', reject);
    });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const evidence = { at: new Date().toISOString(), source: SOURCE, steps: [], checks: [] };
    const check = (name, ok, detail) => {
        evidence.checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
        console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' — ' + detail));
        if (!ok) process.exitCode = 1;
    };

    const { ws, send, target } = await cdp();
    await send('Page.enable');
    await send('Runtime.enable');

    const screenshot = async (name) => {
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        const file = path.join(OUT, name + '.png');
        fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
        evidence.steps.push({ shot: path.relative(ROOT, file).replace(/\\/g, '/') });
        return file;
    };
    const evaluate = async (expression) => {
        const res = await send('Runtime.evaluate', {
            expression,
            awaitPromise: true,
            returnByValue: true,
            userGesture: true,
        });
        if (res.exceptionDetails) {
            throw new Error(res.exceptionDetails.text + ': ' +
                (res.exceptionDetails.exception && res.exceptionDetails.exception.description || ''));
        }
        return res.result && res.result.value;
    };

    await screenshot('20-cdp-before');

    const stateBefore = await evaluate(`(async () => {
        const reply = await window.electronAPI.autopilotState();
        const s = reply && reply.state ? reply.state : reply;
        return { hash: location.hash, channels: (s.channels || []).map(c => ({
            id: c.id, name: c.name, source: c.source,
            ideas: (c.ideas || []).map(i => ({ title: i.title, score: i.score }))
        })) };
    })()`);
    evidence.stateBefore = stateBefore;
    const channelBefore = stateBefore.channels.find(c => c.source === SOURCE);
    check('real-channel-present', !!channelBefore, channelBefore ? channelBefore.id : 'missing');
    if (!channelBefore) { ws.close(); return; }

    const opt = readJson(path.join(R43, 'optimization-evidence.json'));
    const workflow = readJson(path.join(R43, 'workflow-evidence-aligned.json'));
    const artifacts = opt.finalArtifacts;
    check('optimized-artifacts-loaded', artifacts.length === 6, 'ideas=' + artifacts.length);

    const channelId = channelBefore.id;
    const ideas = artifacts.map((a, i) => ({
        id: 'r43-idea-' + (i + 1),
        channelId,
        title: a.idea.title,
        summary: a.idea.summary,
        score: a.scores.idea.score,
        status: 'new',
        source: 'competitor-pattern',
        createdAt: new Date().toISOString(),
    }));
    const first = artifacts[0];
    const scriptTemplate = 'What if everything you knew about a crown changed the day {FIGURE} {EVENT}? ' +
        'This is After the Crown; in thirty seconds, follow {FAMILY}. Power was lost, but the family did not leave the story behind. ' +
        'First came exile, then unanswered questions about every heir; {CONTEXT}. ' +
        'The record reveals where the children went and who never returned. ' +
        'Stay with me until the end for the detail most accounts omit. Watch the full breakdown after this short.';
    const templatePatch = {
        tone: 'conversational',
        structure: 'named downfall → family question → exile context → payoff → CTA',
        length: 30,
        prompt: scriptTemplate,
        scriptPrompt: scriptTemplate,
        webProviders: ['bing', 'google_images'],
        scriptQuality: first.scores.script,
        promptQuality: first.scores.prompt,
        formula: workflow.template.titlePattern.formula,
        updatedAt: new Date().toISOString(),
    };
    const metadataPatch = {
        title: first.metadata.title,
        description: first.metadata.description,
        tags: first.metadata.tags,
        audience: 'history documentary viewers',
        quality: first.scores.metadata,
    };

    const apply = async (action, payload, label) => {
        const result = await evaluate(`(async () => {
            const r = await window.electronAPI.autopilotAction(${JSON.stringify(action)}, ${JSON.stringify(payload)});
            return { ok: !!(r && r.ok !== false), error: r && (r.error || r.message) || null };
        })()`);
        evidence.steps.push({ action, payloadKeys: Object.keys(payload), result });
        check(label, result && result.ok, result && result.error || 'ok');
        await sleep(400);
    };

    await apply('ideas-update', { id: channelId, ideas }, 'ideas-update');
    await screenshot('21-after-ideas-update');

    await apply('template-save', { id: channelId, patch: templatePatch }, 'template-save');
    await screenshot('22-after-template-save');

    await apply('metadata-save', { id: channelId, patch: metadataPatch }, 'metadata-save');
    await screenshot('23-after-metadata-save');

    await apply('thumbnails-save', {
        id: channelId,
        patch: {
            prompt: first.prompt,
            template: workflow.template,
            reference: CONTACT_SHEET,
            quality: first.scores.prompt,
            source: 'competitor-thumbnails',
        },
    }, 'thumbnails-save');
    await screenshot('24-after-thumbnails-save');

    await apply('channels-update', {
        id: channelId,
        patch: {
            testMode: true,
            webProviders: ['bing', 'google_images'],
            aiMotionEnabled: false,
            thumbnailTemplate: workflow.template,
            thumbnailPrompt: first.prompt,
            thumbnailReference: CONTACT_SHEET,
        },
    }, 'channels-update');
    await screenshot('25-after-channels-update');

    const stateAfter = await evaluate(`(async () => {
        const reply = await window.electronAPI.autopilotState();
        const s = reply && reply.state ? reply.state : reply;
        const c = (s.channels || []).find(x => x.source === ${JSON.stringify(SOURCE)});
        return c ? {
            id: c.id, name: c.name, source: c.source, testMode: c.testMode,
            webProviders: c.webProviders,
            ideas: (c.ideas || []).map(i => ({ title: i.title, score: i.score, status: i.status })),
            template: c.template, metadata: c.metadata, thumbnails: c.thumbnails,
            thumbnailTemplate: !!c.thumbnailTemplate,
            thumbnailPrompt: c.thumbnailPrompt ? c.thumbnailPrompt.length : 0,
            thumbnailReference: c.thumbnailReference,
        } : null;
    })()`);
    evidence.stateAfter = stateAfter;
    check('six-optimized-ideas-persisted', stateAfter && stateAfter.ideas.length === 6 &&
        stateAfter.ideas.every(i => i.score === 100), stateAfter ? stateAfter.ideas.length + ' ideas' : 'missing');
    check('script-template-persisted', !!(stateAfter && stateAfter.template && /\{FIGURE\}/.test(stateAfter.template.prompt || '')),
        stateAfter && stateAfter.template && stateAfter.template.prompt ? 'length=' + stateAfter.template.prompt.length : 'missing');
    check('metadata-persisted', !!(stateAfter && stateAfter.metadata && stateAfter.metadata.title === first.metadata.title),
        stateAfter && stateAfter.metadata ? stateAfter.metadata.title : 'missing');
    check('thumbnail-direction-persisted', !!(stateAfter && stateAfter.thumbnailTemplate &&
        stateAfter.thumbnailPrompt > 500 && stateAfter.thumbnailReference === CONTACT_SHEET),
        stateAfter ? 'promptLen=' + stateAfter.thumbnailPrompt : 'missing');

    // Bring the real UI to the saved channel workspace and scroll to the ideas.
    await evaluate(`(() => {
        location.hash = '#autopilot';
        return true;
    })()`);
    await sleep(1200);
    await screenshot('26-autopilot-workspace');

    const clickSaved = await evaluate(`(() => {
        const all = Array.from(document.querySelectorAll('button,a,div,span'));
        const el = all.find(x => /^\\s*Saved channels\\s*$/.test(x.textContent || '') && x.offsetParent !== null);
        if (el) { el.click(); return true; }
        return false;
    })()`);
    check('saved-channels-tab-clicked', clickSaved, String(clickSaved));
    await sleep(800);
    await screenshot('27-saved-channel-card');

    const openChannel = await evaluate(`(() => {
        const all = Array.from(document.querySelectorAll('button,a,div'));
        const el = all.find(x => /Afterthecrown-J6q/i.test(x.textContent || '') && x.offsetParent !== null && x.tagName !== 'BODY');
        if (el) { el.click(); return true; }
        return false;
    })()`);
    check('channel-card-opened', openChannel, String(openChannel));
    await sleep(1000);

    const scrollIdeas = await evaluate(`(() => {
        const all = Array.from(document.querySelectorAll('*'));
        const el = all.find(x => /^\\s*Video ideas\\s*$/.test(x.textContent || '') && x.offsetParent !== null);
        if (el && el.scrollIntoView) { el.scrollIntoView({ block: 'start' }); return true; }
        return false;
    })()`);
    check('video-ideas-scrolled-into-view', scrollIdeas, String(scrollIdeas));
    await sleep(600);
    await screenshot('28-video-ideas-100');

    const scrollMeta = await evaluate(`(() => {
        const all = Array.from(document.querySelectorAll('*'));
        const el = all.find(x => /^\\s*Metadata & template\\s*$/.test(x.textContent || '') && x.offsetParent !== null);
        if (el && el.scrollIntoView) { el.scrollIntoView({ block: 'start' }); return true; }
        return false;
    })()`);
    await sleep(600);
    await screenshot('29-metadata-template');
    evidence.checks.push({ name: 'metadata-scroll-found', ok: !!scrollMeta, detail: String(scrollMeta) });

    fs.writeFileSync(path.join(OUT, 'cdp-apply-evidence.json'), JSON.stringify(evidence, null, 2));
    console.log('EVIDENCE ' + path.relative(ROOT, path.join(OUT, 'cdp-apply-evidence.json')).replace(/\\/g, '/'));
    console.log('SUMMARY cdp-apply pass=' + evidence.checks.filter(c => c.ok).length +
        ' fail=' + evidence.checks.filter(c => !c.ok).length);
    ws.close();
}

main().catch((err) => {
    console.error('CDP APPLY FAILED: ' + (err && err.stack || err));
    process.exitCode = 1;
});
