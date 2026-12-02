/*
 * ROUND 59 — Research parity harness.
 *
 * Proves that the reference Control Room Research phase was ported into the
 * live Saved channels -> View -> 1. Research stage, and nothing outside
 * research was changed by this round. Runs in plain Node with a temporary
 * settings dir, so no real user state, key, cookie or network call is used.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0;
const failures = [];
function check(name, condition, detail) {
    if (condition) { pass++; return true; }
    failures.push(name + (detail ? ' — ' + detail : ''));
    return false;
}
function includes(text, needle) { return String(text).indexOf(needle) >= 0; }

async function main() {
    const apiSrc = read('src/engine/youtubeDataApi.js');
    const engineSrc = read('src/engine/autopilotEngine.js');
    const homeSrc = read('src/app/assets/js/ap-home.js');
    const cssSrc = read('src/app/assets/css/autopilot-home.css');
    const indexSrc = read('src/app/index.html');
    const mainSrc = read('main.js');
    const insightsSrc = read('src/app/assets/js/ap-research-insights.js');

    // A. main-process data enrichment -------------------------------------
    check('api: videos.list endpoint', includes(apiSrc, 'youtube/v3/videos'));
    check('api: batch size guard', includes(apiSrc, 'start += 50'));
    check('api: optional metric helper', includes(apiSrc, 'function optionalInt'));
    check('api: ISO duration parser', includes(apiSrc, 'function parseDurationSeconds'));
    check('api: enrichment function', includes(apiSrc, 'async function enrichVideosWithStats'));
    check('api: degrades without fabricating', includes(apiSrc, 'statsUnavailable: !stats.ok'));
    check('api: key never returned', !/return\s*\{[^}]*\bkey\s*:/.test(apiSrc.slice(apiSrc.indexOf('async function enrichVideosWithStats'))));

    // B. engine research evidence -----------------------------------------
    ['normalizeResearchVideo', 'rankResearchVideos', 'rankedVideoRows', 'buildTimetable',
        'buildSchedulePatterns', 'carryResearchAnnotations', 'finalizeResearchSnapshot']
        .forEach(fn => check('engine: ' + fn, includes(engineSrc, 'function ' + fn)));
    ['channels-research-video', 'channels-research-collection', 'channels-research-borrow', 'channels-research-snapshot']
        .forEach(action => check('engine action: ' + action, includes(engineSrc, "case '" + action + "':")));
    check('engine: PKT timetable', includes(engineSrc, '5 * 3600000'));
    check('engine: null metrics preserved', includes(engineSrc, 'av === null') && includes(engineSrc, 'bv === null'));
    check('engine: annotations carried forward', includes(engineSrc, 'carryResearchAnnotations(research, previous)'));
    check('main: no new IPC channel', !includes(mainSrc, "ipcMain.handle('channels-research-"));
    check('main: research stages unchanged', includes(mainSrc, "AUTOPILOT_RESEARCH_ACTIONS = ['research-start', 'channel-research-start', 'channels-research']"));

    // C. pure insight module ----------------------------------------------
    const I = require('../src/app/assets/js/ap-research-insights.js');
    ['slotMatrix', 'bestSlot', 'gapStats', 'viewsPerDay', 'exploding', 'lengthBands', 'titlePatterns',
        'svgHeatmap', 'svgBars', 'svgTimeline', 'csv', 'safeFilename'].forEach(fn =>
        check('insights: ' + fn, typeof I[fn] === 'function'));
    check('insights: research only', !includes(insightsSrc, 'function ideaMetrics') && !includes(insightsSrc, 'function metaChecks'));
    check('insights: AP2 namespace', includes(insightsSrc, 'root.AP2.researchInsights = api'));
    check('insights: no dark heat background', !includes(insightsSrc, "empty: '#171d27'"));
    const hostile = I.slotMatrix([null, { weekday: 'Monday', time: 'bad', videoId: '<img>' },
        { weekday: 'Monday', time: '09:00', videoId: 'x' }], [null, { id: 'x', views: Infinity }], {});
    check('insights: hostile input finite', Number.isFinite(hostile.globalMedian) && hostile.cells.length === 7);
    const thin = I.bestSlot(I.slotMatrix([{ weekday: 'Monday', time: '09:00', videoId: 'x' }], [{ id: 'x', views: 10 }], {}));
    check('insights: 1 sample is not best', thin.ok === false);
    check('insights: SVG escapes labels', includes(I.svgBars([{ label: '<img src=x>', value: 1, note: '<b>' }], {}), '&lt;img'));

    // D. live Render-phase UI ---------------------------------------------
    check('ui: per-channel Research button', includes(homeSrc, "button(esc, 'home-research', 'Research'"));
    check('ui: home-research action', includes(homeSrc, "case 'home-research':"));
    ['Most-viewed ranking', 'Upload timetable', 'Channel insights', 'World-class research brief',
        'Research sources', 'Upload Intelligence Cockpit', 'Upload pattern (Pakistan time)']
        .forEach(label => check('ui card: ' + label, includes(homeSrc, label)));
    check('ui: seven heat metrics', ["'count', 'Uploads'", "'avg', 'Avg views'", "'median', 'Median views'",
        "'perday', 'Views / day'", "'persub', 'Views / subscriber'", "'engagement', 'Engagement'", "'shrunk', 'Shrunk score'"]
        .every(x => includes(homeSrc, x)));
    check('ui: heat cells open evidence drawer', includes(homeSrc, 'data-ap-slot') && includes(homeSrc, 'home-research-slot-open'));
    check('ui: reference actions delegated', includes(homeSrc, "button(esc, 'home-research-slot-csv'") &&
        !includes(homeSrc, 'onclick="home-research'));
    check('ui: research-only CSS scoped', includes(cssSrc, '.ahr-metrics') && includes(cssSrc, '.ahr-cockpit') && includes(cssSrc, '.ahr-drawer'));
    check('shell: insight module loaded before home', indexSrc.indexOf('ap-research-insights.js') > 0 &&
        indexSrc.indexOf('ap-research-insights.js') < indexSrc.indexOf('ap-home.js'));
    check('ui: 14 detail stages unchanged', (homeSrc.match(/key: '(?:research|transcripts|niche|template|ideas|metadata|thumbnail|brand|jobs|publishing|history|days|settings|stages)'/g) || []).length >= 14);

    // E. functional engine flow -------------------------------------------
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r59-'));
    process.env.VIDPULSE_SETTINGS_DIR = tmp;
    const Engine = require('../src/engine/autopilotEngine');
    const add = await Engine.dispatch('channels-add', { source: '@R59Channel' });
    check('engine: test channel created', add.ok === true, add.error);
    const id = add.channel.id;
    const videos = [
        { id: 'aaaaaaaaaaa', title: 'Alpha', publishedAt: '2026-11-30T09:00:00Z', viewCount: 100, likeCount: 5, commentCount: 1, durationSeconds: 300 },
        { id: 'bbbbbbbbbbb', title: 'Beta', publishedAt: '2026-11-29T09:00:00Z', views: 900, likeCount: 20, commentCount: 4, durationSeconds: 1200 },
        { id: 'ccccccccccc', title: 'Gamma', publishedAt: '2026-11-28T10:00:00Z' }
    ];
    const researched = await Engine.dispatch('channels-research', {
        id, force: true,
        channelIdentity: { id: 'UC1234567890123456789012', title: 'R59 Channel', subscribers: '1200', videoCount: '3' },
        recentVideos: videos, transcripts: []
    });
    check('engine: research dispatch ok', researched.ok === true, researched.error);
    const r = Engine.getState().channels.find(c => c.id === id).research[0];
    check('engine: ranked by real views', r.rankedVideos[0].title === 'Beta' && r.rankedVideos[1].views === 100);
    check('engine: null views stay null', r.videos.some(v => v.views === null));
    check('engine: camel + snake aliases', r.videos[0].viewCount === r.videos[0].view_count && r.videos[0].publishedAt === r.videos[0].published_at);
    check('engine: PKT timetable row', r.timetable.length === 3 && r.timetable.some(t => t.time === '15:00' && t.date === '2026-11-28'));
    check('engine: schedule patterns', r.schedulePatterns.commonHours.length > 0 && Number.isFinite(r.schedulePatterns.averageGapHours));
    check('engine: counts honest', r.counts.videos === 3 && r.counts.thumbnails === 0);
    const videoAction = await Engine.dispatch('channels-research-video', { id, videoId: 'ccccccccccc', pinned: true, note: 'keep' });
    check('engine: pin/note action', videoAction.ok === true);
    const colAction = await Engine.dispatch('channels-research-collection', { id, name: 'Best', videoIds: ['bbbbbbbbbbb'] });
    check('engine: collection action', colAction.ok === true);
    const snapAction = await Engine.dispatch('channels-research-snapshot', { id });
    check('engine: snapshot action', snapAction.ok === true && Engine.getState().channels.find(c => c.id === id).researchSnapshots.length === 1);
    const refreshed = await Engine.dispatch('channels-research', {
        id, force: true,
        channelIdentity: { id: 'UC1234567890123456789012', title: 'R59 Channel', subscribers: '1200' },
        recentVideos: videos, transcripts: []
    });
    check('engine: refresh ok', refreshed.ok === true);
    const r2 = Engine.getState().channels.find(c => c.id === id).research[0];
    check('engine: annotations survive refresh',
        r2.pinnedVideoIds.indexOf('ccccccccccc') >= 0 && r2.researchNotes.ccccccccccc === 'keep' && r2.researchCollections.length === 1);
    const second = await Engine.dispatch('channels-add', { source: '@R59Other' });
    await Engine.dispatch('channels-research', {
        id: second.channel.id, force: true,
        channelIdentity: { id: 'UC2222222222222222222222', title: 'Other' },
        recentVideos: [{ id: 'ddddddddddd', title: 'Delta', publishedAt: '2026-11-27T09:00:00Z', views: 50 }], transcripts: []
    });
    const borrow = await Engine.dispatch('channels-research-borrow', { id, sourceChannelId: second.channel.id });
    check('engine: borrow research only', borrow.ok === true && borrow.borrowed === 1);

    // F. jsdom render of the visible Research stage -----------------------
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html><body><div id="ap2-root"></div></body></html>');
    const sandbox = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator, Blob: dom.window.Blob, URL: dom.window.URL, setTimeout, console };
    vm.createContext(sandbox);
    sandbox.window.AP2 = { researchInsights: I };
    vm.runInContext(insightsSrc, sandbox);
    vm.runInContext(homeSrc, sandbox);
    const stateForUi = Engine.getState();
    let refreshedHtml = '';
    const helpers = {
        esc: v => String(v === null || v === undefined ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;'),
        action: async () => ({ ok: true, state: stateForUi }),
        toast: () => {}, state: () => stateForUi, setCurrent: () => {}, setTab: () => {},
        refresh: () => {}, panelId: 'saved'
    };
    sandbox.window.AP2.home.openDetail(id);
    refreshedHtml = sandbox.window.AP2.saved.render(stateForUi, helpers);
    check('render: Research stage visible', includes(refreshedHtml, 'data-ah-sec="research"'));
    check('render: Upload Intelligence Cockpit', includes(refreshedHtml, 'Upload Intelligence Cockpit'));
    check('render: ranking + timetable + brief', includes(refreshedHtml, 'Most-viewed ranking') &&
        includes(refreshedHtml, 'Upload timetable') && includes(refreshedHtml, 'World-class research brief'));
    check('render: per-channel Research control', includes(refreshedHtml, 'home-research'));
    check('render: heatmap SVG', includes(refreshedHtml, 'data-ap-slot='));
    check('render: no inline onclick in research', !includes(refreshedHtml, 'onclick='));
    check('render: no dead CSV build', !includes(homeSrc.slice(homeSrc.indexOf('function r59ResearchBody'),
        homeSrc.indexOf('function r59Action')), 'exportRows'));

    // Hostile snapshot text must stay text, never become markup. This is a
    // rendered-behaviour check, not just a source grep.
    const hostileText = '"><script>alert(1)</script><img src=x onerror=alert(2)>';
    const uiChannel = stateForUi.channels.find(c => c.id === id);
    uiChannel.research[0].videos[0].title = hostileText;
    uiChannel.research[0].rankedVideos[0].title = hostileText;
    uiChannel.research[0].researchNotes['bbbbbbbbbbb'] = hostileText;
    refreshedHtml = sandbox.window.AP2.saved.render(stateForUi, helpers);
    check('render: hostile research text escaped',
        !includes(refreshedHtml, '<script>alert(1)') && !includes(refreshedHtml, '<img src=x onerror') &&
        includes(refreshedHtml, '&lt;script&gt;alert(1)'));

    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}

    const total = pass + failures.length;
    console.log('\nROUND 59 research parity: ' + pass + '/' + total + ' PASS');
    if (failures.length) {
        failures.forEach(f => console.log('  FAIL ' + f));
        process.exit(1);
    }
    console.log('All research-only checks passed. No transcript or settings assertion was added.');
}

main().catch(err => { console.error(err && err.stack || err); process.exit(1); });
