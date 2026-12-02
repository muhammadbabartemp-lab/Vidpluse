'use strict';
/**
 * Regression harness for ROUND 9 (Autopilot Control Room).
 * Plain Node, no framework, no network, no Electron GUI:
 *   node scripts/test-autopilot.js
 *
 * VIDPULSE_SETTINGS_DIR points at a fresh temp folder BEFORE any engine module
 * is required, so no real user settings are read or written. Everything created
 * by this harness lives inside that folder and is removed at the end.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-autopilot-'));
process.env.VIDPULSE_SETTINGS_DIR = TMP;

const STATE_FILE = path.join(TMP, 'autopilot-state.json');
const events = [];
const asyncErrors = [];
let failures = 0;
let Engine = null;

process.on('unhandledRejection', reason => {
    asyncErrors.push('unhandledRejection: ' + String(reason));
});
process.on('uncaughtException', err => {
    asyncErrors.push('uncaughtException: ' + String(err && err.message || err));
});

function pass(name, detail) {
    console.log('PASS ' + name + (detail ? ' (' + detail + ')' : ''));
}

function fail(name, err) {
    failures++;
    const msg = err && err.message ? err.message : String(err);
    console.log('FAIL ' + name + ': ' + msg.split('\n')[0]);
}

async function run(name, fn) {
    try {
        await fn();
        pass(name);
    } catch (err) {
        fail(name, err);
    }
}

function assertJsonSafe(value, label) {
    let json;
    try { json = JSON.stringify(value); }
    catch (err) { throw new Error(label + ': JSON.stringify failed: ' + err.message); }
    assert.ok(typeof json === 'string', label + ': not JSON-serializable');
    let back;
    try { back = JSON.parse(json); }
    catch (err) { throw new Error(label + ': JSON.parse failed: ' + err.message); }
    assert.deepStrictEqual(back, value, label + ': result contains non-JSON data');
}

/** Shape from CONTRACT.md ROUND 9, ignoring the timestamp on a fresh default. */
function assertDefaultShape(state) {
    assert.strictEqual(state.schemaVersion, 1, 'schemaVersion must be 1');
    assert.strictEqual(state.enabled, false);
    assert.strictEqual(state.parallelism, 3);
    for (const key of ['channels', 'ideas', 'jobs', 'history', 'daily']) {
        assert.ok(Array.isArray(state[key]), key + ' must be an array');
        assert.strictEqual(state[key].length, 0, key + ' must be empty');
    }
    assert.deepStrictEqual(state.run, { status: 'idle', startedAt: null, finishedAt: null, progress: 0, logs: [] });
    assert.deepStrictEqual(state.publishing, { enabled: false, destinations: [], queue: [], calendar: [] });
    assert.deepStrictEqual(state.prompts, {});
    assert.deepStrictEqual(state.settings, {});
    assert.strictEqual(typeof state.updatedAt, 'string');
    assertJsonSafe(state, 'default state');
}

/** One dispatch action: ok:true, JSON-safe result, plus action-specific checks. */
async function call(name, action, payload, validate) {
    await run(name, async () => {
        const result = await Engine.dispatch(action, payload);
        assert.ok(result && typeof result === 'object', name + ': no result object');
        assertJsonSafe(result, name);
        assert.strictEqual(result.ok, true, name + ': expected ok:true, got ' +
            JSON.stringify({ ok: result.ok, error: result.error, code: result.code }));
        if (validate) await validate(result);
    });
}

async function testStore() {
    const Store = require('../src/engine/autopilotStore');

    await run('store-module-exports', () => {
        assert.strictEqual(Store.SCHEMA_VERSION, 1);
        for (const key of ['dataDir', 'stateFile', 'defaultState', 'defaultChannel', 'normalizeSchedule',
            'normalize', 'load', 'save', 'plain']) {
            assert.strictEqual(typeof Store[key], 'function', 'missing export: ' + key);
        }
    });

    await run('store-temp-dir-override', () => {
        assert.strictEqual(path.resolve(process.env.VIDPULSE_SETTINGS_DIR), TMP);
        assert.strictEqual(Store.dataDir(), path.resolve(TMP));
        assert.strictEqual(Store.stateFile(), STATE_FILE);
    });

    await run('store-default-state-shape', () => {
        const d = Store.defaultState();
        assertDefaultShape(d);
        d.channels.push({ bogus: true });
        d.settings.injected = 1;
        const fresh = Store.defaultState();
        assertDefaultShape(fresh, 'defaultState() must return a fresh copy');
    });

    await run('store-missing-file-loads-defaults', () => {
        fs.rmSync(STATE_FILE, { force: true });
        assertDefaultShape(Store.load());
    });

    await run('store-corrupt-json-loads-defaults', () => {
        fs.writeFileSync(STATE_FILE, '{ this is not JSON', 'utf8');
        assertDefaultShape(Store.load(), 'corrupt JSON must not throw');
    });

    await run('store-wrong-version-loads-defaults', () => {
        fs.writeFileSync(STATE_FILE, JSON.stringify({ schemaVersion: 99, enabled: true }), 'utf8');
        assertDefaultShape(Store.load(), 'wrong schemaVersion must fall back');
    });

    await run('store-save-load-round-trip', () => {
        const state = Store.defaultState();
        state.enabled = true;
        state.parallelism = 7;
        state.channels.push(Store.defaultChannel({
            id: 'ch-roundtrip', source: '@Harness', name: 'Harness', scope: 'all', transcriptLimit: 9
        }));
        state.ideas.push({ id: 'idea-roundtrip', channelId: 'ch-roundtrip', title: 'Round trip idea', status: 'approved' });
        state.run = {
            status: 'paused', startedAt: '2026-01-01T00:00:00.000Z', finishedAt: null,
            progress: 42, logs: [{ message: 'saved', level: 'info', at: '2026-01-01T00:00:00.000Z' }]
        };
        state.settings.custom = { answer: 42 };

        const saved = Store.save(state);
        assert.strictEqual(saved.schemaVersion, 1);
        assert.ok(fs.existsSync(STATE_FILE), 'save() must write into VIDPULSE_SETTINGS_DIR');
        assertJsonSafe(saved, 'saved state');

        const loaded = Store.load();
        assert.strictEqual(loaded.enabled, true);
        assert.strictEqual(loaded.parallelism, 7);
        assert.strictEqual(loaded.channels[0].id, 'ch-roundtrip');
        assert.strictEqual(loaded.channels[0].transcriptLimit, 9);
        assert.strictEqual(loaded.ideas[0].title, 'Round trip idea');
        assert.strictEqual(loaded.run.status, 'paused');
        assert.strictEqual(loaded.run.progress, 42);
        assert.deepStrictEqual(loaded.settings.custom, { answer: 42 });
        assertJsonSafe(loaded, 'loaded state');
    });

    // Engine loads its initial state at require time: give it a clean slate.
    fs.rmSync(STATE_FILE, { force: true });
}

async function testEngine() {
    Engine = require('../src/engine/autopilotEngine');
    Engine.setEmitter((type, payload) => { events.push({ type: type, payload: payload }); });

    let channelId = '';
    let transcriptId = '';
    let angleId = '';
    let bestName = '';
    let names = [];
    const draft = {};

    await run('action-unknown-action', async () => {
        const result = await Engine.dispatch('not-a-real-action', {});
        assertJsonSafe(result, 'unknown action result');
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, 'unknown-action');
    });

    await call('action-settings-update', 'settings-update', { patch: { enabled: true, parallelism: 4, theme: 'harness' } }, result => {
        assert.strictEqual(result.state.enabled, true);
        assert.strictEqual(result.state.parallelism, 4);
        assert.strictEqual(result.state.settings.theme, 'harness');
    });

    await call('action-channels-add', 'channels-add', {
        source: 'https://www.youtube.com/@AncientFiles', scope: 'latest30', transcriptLimit: 4,
        voice: 'en-US', auto: true
    }, result => {
        assert.ok(result.channel.id && String(result.channel.id).indexOf('ch-') === 0, 'channel id missing');
        assert.strictEqual(result.state.channels.length, 1);
        assert.strictEqual(result.channel.scope, 'latest30');
        channelId = result.channel.id;
    });

    await call('action-channels-update', 'channels-update', {
        id: channelId,
        patch: {
            notes: 'Ancient history and forgotten archives, with careful research notes.',
            schedule: { timezone: 'UTC', days: ['mon', 'wed'], times: ['09:00'], videosPerDay: 1 }
        }
    }, result => {
        assert.deepStrictEqual(result.channel.schedule.days, ['mon', 'wed']);
        assert.deepStrictEqual(result.channel.schedule.times, ['09:00']);
        assert.strictEqual(result.channel.schedule.videosPerDay, 1);
    });

    await call('action-channels-research', 'channels-research', { id: channelId, force: true }, result => {
        assert.ok(Array.isArray(result.result.videos) && result.result.videos.length > 0, 'no research videos');
        assert.ok(Array.isArray(result.result.transcripts) && result.result.transcripts.length > 0, 'no transcripts');
        transcriptId = result.result.transcripts[0].id;
    });

    await call('action-channels-research-cached', 'channels-research', { id: channelId }, result => {
        assert.strictEqual(result.cached, true, 'second research must reuse the cached result');
    });

    await call('action-transcripts-select', 'transcripts-select', { id: channelId, transcriptIds: [transcriptId], use: true }, result => {
        assert.ok(result.selectedTranscripts.indexOf(transcriptId) !== -1, 'transcript not selected');
    });

    await call('action-angles-suggest', 'angles-suggest', { id: channelId, kind: 'micro', count: 6 }, result => {
        assert.strictEqual(result.angles.length, 6);
        assert.ok(result.angles[0].id && result.angles[0].name, 'angle shape missing');
        angleId = result.angles[0].id;
    });

    await call('action-niche-pick', 'niche-pick', { id: channelId, angleId: angleId, createChild: true }, result => {
        assert.ok(result.child, 'createChild must return a child channel');
        assert.strictEqual(result.child.parentId, channelId);
        assert.strictEqual(result.channel.children.length, 1);
        assert.strictEqual(result.state.channels.length, 1, 'children stay nested under the parent');
    });

    await call('action-brand-generate-name', 'brand-generate', { id: channelId, step: 'name', count: 5 }, result => {
        assert.ok(Array.isArray(result.names) && result.names.length > 0, 'no name candidates');
        assert.ok(result.best && typeof result.best === 'string');
        assert.ok(typeof result.text === 'string' && result.text.indexOf('NAME:') !== -1);
        bestName = result.best;
        names = result.names;
        assert.strictEqual(Engine.getState().channels[0].brand.name, bestName);
    });

    for (const step of ['description', 'logo', 'banner']) {
        await call('action-brand-generate-' + step, 'brand-generate', { id: channelId, step: step, styleId: channelId }, result => {
            assert.ok(typeof result.text === 'string' && result.text.length > 0, 'empty ' + step + ' prompt');
            draft[step] = result.text;
        });
    }

    await call('action-brand-create', 'brand-create', {
        id: channelId,
        draft: { name: bestName, description: draft.description, logo: draft.logo, banner: draft.banner },
        names: names, howMany: 1
    }, result => {
        assert.strictEqual(result.channels.length, 1);
        assert.strictEqual(result.channels[0].brand.name, bestName);
        assert.ok(result.channels[0].brand.description.length > 0);
    });

    await call('action-ideas-generate', 'ideas-generate', { id: channelId, count: 8 }, result => {
        assert.strictEqual(result.ideas.length, 8);
        for (const idea of result.ideas) {
            assert.ok(idea.id && idea.title, 'idea shape missing');
            assert.strictEqual(idea.status, 'new');
        }
        draft.firstIdeaId = result.ideas[0].id;
    });

    await call('action-ideas-update', 'ideas-update', {
        id: channelId,
        ideas: [
            { id: draft.firstIdeaId, title: 'Approved harness idea', summary: 'Approved for the run', score: 91, status: 'approved' },
            { title: 'Second harness idea', summary: 'Also approved', score: 70, status: 'approved' }
        ]
    }, result => {
        assert.strictEqual(result.ideas.length, 2);
        assert.strictEqual(result.ideas[0].status, 'approved');
        assert.strictEqual(result.ideas[0].id, draft.firstIdeaId);
    });

    await call('action-template-save', 'template-save', { id: channelId, patch: { style: 'vintage', sceneCount: 5 } }, result => {
        assert.strictEqual(result.template.style, 'vintage');
    });

    await call('action-metadata-save', 'metadata-save', { id: channelId, patch: { titlePattern: 'Why {S} matters' } }, result => {
        assert.strictEqual(result.metadata.titlePattern, 'Why {S} matters');
    });

    await call('action-thumbnails-save', 'thumbnails-save', { id: channelId, patch: { layout: 'split', accent: '#123456' } }, result => {
        assert.strictEqual(result.thumbnails.layout, 'split');
    });

    await call('action-run-start', 'run-start', { channelIds: [channelId], settings: { parallelism: 2, label: 'harness-run' } }, result => {
        assert.strictEqual(result.run.status, 'idle', 'BUG-104: a run finalizes after queueing');
        assert.ok(result.jobs.length >= 1, 'no jobs created');
        assert.strictEqual(result.jobs[0].status, 'queued');
        assert.strictEqual(result.state.settings.label, 'harness-run');
        assert.strictEqual(result.state.history[0].queued, result.jobs.length);
    });

    await call('action-run-control-pause', 'run-control', { action: 'pause' }, result => {
        assert.strictEqual(result.run.status, 'paused');
    });

    await call('action-run-control-resume', 'run-control', { action: 'resume' }, result => {
        assert.strictEqual(result.run.status, 'idle');
        assert.ok(result.run.finishedAt, 'resumed queued run must stay finalized');
    });

    await call('action-run-control-stop', 'run-control', { action: 'stop' }, result => {
        assert.strictEqual(result.run.status, 'stopped');
        assert.ok(result.run.finishedAt, 'finishedAt missing');
        assert.strictEqual(result.state.history.length, 3); // queueing + resume + stopped runs
        assert.strictEqual(result.state.daily.length, 3);
    });

    await call('action-run-history', 'run-history', { limit: 10 }, result => {
        assert.strictEqual(result.history.length, 3);
        assert.strictEqual(result.history[0].status, 'stopped');
    });

    const today = new Date().toISOString().slice(0, 10);
    await call('action-daily-history', 'daily-history', { date: today }, result => {
        assert.strictEqual(result.daily.length, 3);
        assert.strictEqual(result.daily[0].date, today);
    });

    await call('action-daily-history-all', 'daily-history', {}, result => {
        assert.strictEqual(result.daily.length, 3);
    });

    await call('action-test-all', 'test-all', { id: channelId }, result => {
        assert.ok(Array.isArray(result.results) && result.results.length > 0, 'no self-test results');
        for (const row of result.results) {
            assert.strictEqual(row.ok, true, 'self-test step failed: ' + row.step + ' — ' + row.message);
            assert.ok(row.step && typeof row.message === 'string');
        }
    });

    await call('action-export-channel', 'export-channel', { id: channelId }, result => {
        assert.ok(result.path && path.isAbsolute(result.path), 'export path missing');
        assert.strictEqual(path.dirname(result.path), path.join(TMP, 'exports'));
        assert.ok(fs.existsSync(result.path), 'export file missing');
        const exported = JSON.parse(fs.readFileSync(result.path, 'utf8'));
        assert.strictEqual(exported.schemaVersion, 1);
        assert.strictEqual(exported.channel.id, channelId);
    });

    await run('emitter-state-log-run-events', () => {
        const types = new Set(events.map(event => event.type));
        assert.ok(types.has('state'), 'no state event');
        assert.ok(types.has('log'), 'no log event');
        assert.ok(types.has('run'), 'no run event');
        for (const event of events) {
            assertJsonSafe(event.payload, 'event ' + event.type);
        }
    });
}

// ------------------------------------------------ BUG-101..104 regressions

/** Execute the real renderer IIFE against a tiny DOM so selectors/actions are testable in Node. */
function rendererHarness(state) {
    const vm = require('vm');
    const source = fs.readFileSync(path.join(__dirname, '../src/app/assets/js/autopilot.js'), 'utf8');
    const nodes = new Map();
    const calls = [];
    const makeNode = id => ({
        id, value: '', checked: false, textContent: '', innerHTML: '', disabled: false, style: {},
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        addEventListener() {}, setAttribute(key, value) { this[key] = value; },
        getAttribute() { return null; }, hasAttribute() { return false; }, closest() { return null; },
        querySelectorAll() { return []; }, scrollTop: 0, scrollHeight: 0,
    });
    const documentStub = {
        readyState: 'complete',
        getElementById(id) { if (!nodes.has(id)) nodes.set(id, makeNode(id)); return nodes.get(id); },
        querySelectorAll() { return []; }, querySelector() { return null; }, addEventListener() {},
    };
    const windowStub = {
        __state: state,
        document: documentStub,
        escapeHtml(value) { return value === null || value === undefined ? '' : String(value); },
        Toast: { success() {}, error() {}, warn() {}, info() {} },
        showView() {},
        electronAPI: {
            autopilotState: async () => ({ ok: true, state: windowStub.__state }),
            autopilotAction: async (action, payload) => {
                calls.push({ action, payload });
                return { ok: true, state: windowStub.__state };
            },
            onAutopilotEvent() { return () => {}; },
        },
    };
    const sandbox = {
        window: windowStub, document: documentStub, console,
        setTimeout(fn) { fn(); return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
    };
    vm.runInNewContext(source, sandbox, { filename: 'autopilot.js' });
    const API = windowStub.AutopilotUI;
    API.state = state;
    const node = id => {
        if (!nodes.has(id)) nodes.set(id, makeNode(id));
        return nodes.get(id);
    };
    return { API, nodes, node, calls, window: windowStub };
}

async function testBugFixes() {
    await run('bug-101-nested-settings-patch', async () => {
        const h = rendererHarness(Engine.getState());
        h.node('ap-set-timezone').value = 'Asia/Tokyo';
        h.node('ap-set-enabled').checked = true;
        h.node('ap-set-parallelism').value = '4';
        h.node('ap-set-publish').checked = true;
        await h.API.handleAction('settings-save');
        const patch = h.calls[h.calls.length - 1].payload.patch;
        assert.strictEqual(patch.settings.timezone, 'Asia/Tokyo');
        assert.strictEqual(patch.publishing.enabled, true);
        const res = await Engine.dispatch('settings-update', { patch });
        assert.strictEqual(res.ok, true);
        assert.strictEqual(res.state.settings.timezone, 'Asia/Tokyo', 'BUG-101: timezone must be unwrapped into settings');
        assert.strictEqual(res.state.publishing.enabled, true, 'BUG-101: publishing.enabled must be unwrapped');
        const Store = require('../src/engine/autopilotStore');
        const saved = Store.load();
        assert.strictEqual(saved.settings.timezone, 'Asia/Tokyo', 'BUG-101: timezone must persist');
        assert.strictEqual(saved.publishing.enabled, true, 'BUG-101: publishing.enabled must persist');
    });

    await run('bug-102-child-channels-operable', async () => {
        const state = Engine.getState();
        const parent = state.channels[0];
        const child = parent.children[0];
        assert.ok(child && child.id, 'harness needs a child channel');
        const h = rendererHarness(state);
        h.API.selectedId = child.id;
        assert.strictEqual(h.API.currentChannel().id, child.id, 'BUG-102: child must be current when selected');
        h.API.renderChannelSelect();
        const opts = h.nodes.get('ap-channel-select').innerHTML;
        assert.ok(opts.indexOf(String(child.id)) !== -1, 'BUG-102: selector must include child id');
        assert.ok(opts.indexOf(String(parent.id)) !== -1, 'parent id missing from selector');
        assert.notStrictEqual(h.API.channelName(child.id), '—', 'BUG-102: child name lookup missing');
        h.API.selectedId = parent.id;
        h.API.renderPanel('niche', true);
        assert.ok(h.nodes.get('ap-body-niche').innerHTML.indexOf('data-id="' + child.id + '"') !== -1,
            'BUG-102: child row in niche panel must be actionable');
        h.API.renderPanel('channels', true);
        assert.ok(h.nodes.get('ap-body-channels').innerHTML.indexOf('data-id="' + child.id + '"') !== -1,
            'BUG-102: child row in channel creation panel must be actionable');
        const res = await Engine.dispatch('channels-research', { id: child.id, force: true });
        assert.strictEqual(res.ok, true, 'BUG-102: engine must accept child ids');
        assert.strictEqual(res.result.channelId, child.id);
    });

    await run('bug-103-channel-scoped-ideas', async () => {
        const state = Engine.getState();
        const parent = state.channels[0];
        const child = parent.children[0];
        const fresh = await Engine.dispatch('ideas-generate', { id: child.id, count: 3 });
        assert.strictEqual(fresh.ok, true);
        assert.strictEqual(fresh.ideas.length, 3);
        const h = rendererHarness(Engine.getState());
        h.API.selectedId = parent.id;
        h.node('ap-idea-title').value = 'Renderer scoped idea';
        await h.API.handleAction('idea-add');
        const sent = h.calls[h.calls.length - 1].payload;
        assert.strictEqual(sent.id, parent.id);
        assert.ok(sent.ideas.length > 0);
        assert.ok(sent.ideas.every(i => String(i.channelId) === String(parent.id)),
            'BUG-103: renderer must send only the selected channel ideas');
        assert.ok(!sent.ideas.some(i => String(i.channelId) === String(child.id)),
            'BUG-103: renderer leaked another channel ideas');

        // Old renderer behaviour: full global list. Engine must still keep ownership and dedupe.
        const globalIdeas = Engine.getState().ideas;
        assert.ok(globalIdeas.some(i => String(i.channelId) === String(child.id)));
        const res = await Engine.dispatch('ideas-update', { id: parent.id, ideas: globalIdeas });
        assert.strictEqual(res.ok, true);
        const ids = res.state.ideas.map(i => String(i.id));
        assert.strictEqual(new Set(ids).size, ids.length, 'BUG-103: global ideas duplicated by id');
        assert.ok(res.state.channels[0].ideas.every(i => String(i.channelId) === String(parent.id)),
            'BUG-103: engine adopted another channel ideas');
        assert.strictEqual(res.state.channels[0].children[0].ideas.length, fresh.ideas.length,
            'BUG-103: child ideas changed');
    });

    await run('bug-104-run-finalizes-after-queueing', async () => {
        const parentId = Engine.getState().channels[0].id;
        await Engine.dispatch('ideas-generate', { id: parentId, count: 2 });
        const res = await Engine.dispatch('run-start', { channelIds: [parentId], settings: {} });
        assert.strictEqual(res.ok, true);
        assert.ok(res.jobs.length > 0, 'no jobs queued');
        assert.notStrictEqual(res.state.run.status, 'running', 'BUG-104: run must not stay running');
        assert.ok(res.state.run.finishedAt, 'BUG-104: run must be finalized');
        assert.strictEqual(res.state.history[0] && res.state.history[0].queued, res.jobs.length,
            'BUG-104: queued count must be truthful');
        const logs = events.filter(e => e.type === 'log').map(e => String(e.payload.message)).join('\n');
        assert.ok(/queued/i.test(logs), 'BUG-104: no queued summary was logged');
        const schedulerSource = fs.readFileSync(path.join(__dirname, '../src/engine/autopilotScheduler.js'), 'utf8');
        assert.ok(!/\?\s*'running'\s*:/.test(schedulerSource), 'BUG-104: scheduler forces run status back to running');
        const again = await Engine.dispatch('run-start', { channelIds: [parentId], settings: {} });
        assert.strictEqual(again.ok, true, 'BUG-104: a later slot must be able to start');
    });

    await run('bug-111-pause-resume-keeps-run-finalized', async () => {
        const parentId = Engine.getState().channels[0].id;
        await Engine.dispatch('ideas-generate', { id: parentId, count: 2 });
        await Engine.dispatch('run-start', { channelIds: [parentId], settings: {} });
        const paused = await Engine.dispatch('run-control', { action: 'pause' });
        assert.strictEqual(paused.ok, true);
        const resumed = await Engine.dispatch('run-control', { action: 'resume' });
        assert.strictEqual(resumed.ok, true);
        assert.notStrictEqual(resumed.run.status, 'running',
            'BUG-111: resume must not restore a never-finishing running state');
        assert.ok(resumed.run.finishedAt, 'BUG-111: resumed queued run must stay finalized');
        const again = await Engine.dispatch('run-start', { channelIds: [parentId], settings: {} });
        assert.strictEqual(again.ok, true, 'BUG-111: scheduler slot must still start after pause/resume');
    });
}

async function testScheduler() {
    await run('no-2s-polling', () => {
        const schedulerSource = fs.readFileSync(path.join(__dirname, '../src/engine/autopilotScheduler.js'), 'utf8');
        const engineSource = fs.readFileSync(path.join(__dirname, '../src/engine/autopilotEngine.js'), 'utf8');
        for (const [label, source] of [['scheduler', schedulerSource], ['engine', engineSource]]) {
            assert.ok(!/\bsetInterval\s*\(/.test(source), label + ' must not use setInterval polling');
            assert.ok(!/\b2000\b/.test(source), label + ' must not hardcode a 2-second tick');
        }
        assert.ok(/DEFAULT_INTERVAL_MS\s*=\s*60000/.test(schedulerSource), 'scheduler tick must be 60s');
    });

    await run('scheduler-timer-lifecycle', async () => {
        const Scheduler = require('../src/engine/autopilotScheduler');
        const realSetTimeout = global.setTimeout;
        const realClearTimeout = global.clearTimeout;
        const realSetInterval = global.setInterval;
        const live = new Map();
        const delays = [];
        let intervals = 0;

        global.setTimeout = function (fn, ms) {
            const rest = Array.prototype.slice.call(arguments, 2);
            const handle = realSetTimeout.apply(this, [fn, ms].concat(rest));
            live.set(handle, ms);
            delays.push(ms);
            return handle;
        };
        global.clearTimeout = function (handle) {
            live.delete(handle);
            return realClearTimeout.call(this, handle);
        };
        global.setInterval = function () {
            intervals++;
            return realSetInterval.apply(this, arguments);
        };

        try {
            // Disabled autopilot keeps refresh() from starting a run; evaluate()
            // still emits a scheduler log so we can prove the re-check happened.
            const cfg = await Engine.dispatch('settings-update', { patch: { enabled: false } });
            assert.strictEqual(cfg.ok, true);
            const countSchedulerLogs = () => events.filter(event =>
                event.type === 'log' && String(event.payload.message).indexOf('Scheduler') !== -1).length;
            const before = countSchedulerLogs();

            assert.deepStrictEqual(Scheduler.start(), { ok: true, running: true });
            assert.strictEqual(live.size, 1, 'start() must create exactly one timer');
            assert.deepStrictEqual(Scheduler.start(), { ok: true, running: true, already: true });
            assert.strictEqual(live.size, 1, 'repeated start() must not add a timer');

            assert.deepStrictEqual(Scheduler.refresh(), { ok: true, running: true });
            assert.strictEqual(live.size, 1, 'refresh() must replace, not add, a timer');
            assert.deepStrictEqual(Scheduler.refresh(), { ok: true, running: true });
            assert.strictEqual(live.size, 1, 'repeated refresh() must not add a timer');
            assert.ok(countSchedulerLogs() > before, 'refresh() must re-evaluate the saved state');

            assert.deepStrictEqual(Scheduler.stop(), { ok: true, running: false });
            assert.strictEqual(live.size, 0, 'stop() must clear the timer');

            for (let i = 0; i < 3; i++) {
                Scheduler.start();
                Scheduler.stop();
                assert.strictEqual(live.size, 0, 'start/stop cycle leaked a timer');
            }

            assert.strictEqual(intervals, 0, 'scheduler must not use setInterval');
            assert.ok(delays.length > 0, 'scheduler never scheduled a tick');
            for (const ms of delays) {
                assert.strictEqual(ms, 60000, 'unexpected scheduler delay ' + ms + 'ms');
            }
            assert.deepStrictEqual(Scheduler.refresh(), { ok: true, running: false }, 'refresh() while stopped is a no-op');
            assert.strictEqual(live.size, 0, 'refresh() while stopped must not create a timer');
        } finally {
            global.setTimeout = realSetTimeout;
            global.clearTimeout = realClearTimeout;
            global.setInterval = realSetInterval;
            Scheduler.stop();
            for (const handle of live.keys()) realClearTimeout(handle);
        }
    });

    await run('no-unhandled-rejections', () => {
        assert.deepStrictEqual(asyncErrors, [], 'async errors: ' + asyncErrors.join('; '));
    });
}

async function main() {
    await testStore();
    await testEngine();
    await testBugFixes();
    await testScheduler();

    if (failures === 0) {
        console.log('PASS all');
    } else {
        console.log('SUMMARY ' + failures + ' failure(s)');
        process.exitCode = 1;
    }
}

main().catch(err => {
    fail('harness-crash', err);
    process.exitCode = 1;
}).then(() => {
    fs.rmSync(TMP, { recursive: true, force: true });
});
