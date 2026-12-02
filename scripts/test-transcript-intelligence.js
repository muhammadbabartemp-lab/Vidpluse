/* Static/jsdom contract for the Transcripts Intelligence workspace.
 * Scope: saved-channel "2. Transcripts" stage only. Research is not asserted
 * beyond a guard that its stage markup stays present and unchanged.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const textA = 'How do hidden secrets change everything? First, the data tells a story. ' +
    'Stay tuned for the second part. Actually, the data tells a story again. ' +
    'Why does this matter? The answer is simpler than you think.';
const state = {
    channels: [{
        id: 'c1', name: 'Test Channel', handle: '@test', url: 'https://www.youtube.com/@test',
        status: 'complete',
        selectedTranscripts: ['tr-AAAaaaaaaaa'],
        transcripts: [
            { id: 'tr-AAAaaaaaaaa', videoId: 'AAAaaaaaaaa', title: 'Video A', status: 'ready', source: 'yt-dlp-vtt', text: textA },
            { id: 'tr-BBBbbbbbbbb', videoId: 'BBBbbbbbbbb', title: 'Video B', status: 'ready', source: 'yt-dlp-vtt', text: textA.replace('hidden secrets', 'public facts') },
            { id: 'tr-CCCcccccccc', videoId: 'CCCcccccccc', title: 'Video C', status: 'rate-limited', source: '', text: '', error: 'HTTP 429' }
        ],
        research: [{
            videos: [
                { id: 'AAAaaaaaaaa', title: 'Video A', duration_seconds: 60, view_count: 1200 },
                { id: 'BBBbbbbbbbb', title: 'Video B', duration_seconds: 70, view_count: 800 },
                { id: 'CCCcccccccc', title: 'Video C', duration_seconds: 30, view_count: 400 }
            ],
            insights: {
                source: 'antigravity',
                transcript_patterns: { average_words_per_minute: 100, transcripts_measured: 2 },
                word_target: 900
            }
        }],
        ideas: [], metadata: {}, automation: { status: 'complete' }
    }]
};

const dom = new JSDOM('<!doctype html><html><body><div id="ap2-root"></div></body></html>', { runScripts: 'outside-only' });
const { window } = dom;
const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.message || e.error)));
const actions = [];
const toasts = [];
let refreshes = 0;
const helpers = {
    esc: (v) => String(v === null || v === undefined ? '' : v)
        .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c])),
    action: async (name, payload) => {
        actions.push({ name, payload });
        // Mirror the engine's add/delete semantics so exclusion is provable.
        if (name === 'transcripts-select') {
            const set = new Set(state.channels[0].selectedTranscripts || []);
            for (const id of payload.transcriptIds || []) {
                if (payload.use) set.add(String(id)); else set.delete(String(id));
            }
            state.channels[0].selectedTranscripts = [...set];
        }
        return { ok: true };
    },
    state: () => state,
    refresh: () => { refreshes++; },
    toast: {
        success: (m) => toasts.push(['success', m]),
        error: (m) => toasts.push(['error', m]),
        info: (m) => toasts.push(['info', m])
    },
    setCurrent: () => {}
};

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) pass++; else { fail++; console.log('FAIL ' + name); } }
function evalFile(rel) {
    window.eval(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

evalFile('src/app/assets/js/transcript-intelligence.js');
evalFile('src/app/assets/js/ap-home.js');
const TI = window.TranscriptIntelligence;
const home = window.AP2.home;
ok('module loaded', !!TI && !!home);
// Reference apV43CompareHtml rounds the WPM delta to a whole number.
// 36 words in 60s vs 70s produces 5.1 before rounding, 5 after.
ok('module compare rounds WPM delta', Number.isInteger(TI.compare(
    { text: textA }, { text: textA }, { durationA: 60, durationB: 70 }).wpmDelta));

home.openDetail('c1');
const markup = home.renderView('saved', state, helpers);
const root = window.document.getElementById('ap2-root');
root.innerHTML = markup;
home.bind(root, helpers);
const q = (s) => root.querySelector(s);
const qa = (s) => Array.from(root.querySelectorAll(s));

ok('transcripts stage present', !!q('.ah-sec-transcripts'));
ok('research stage still present', !!q('.ah-sec-research'));
ok('workspace title', markup.indexOf('Transcript Intelligence Workspace') >= 0);
ok('six KPIs', qa('.ah-ti-kpi').length === 6);
ok('kpi names', ['Coverage of top videos', 'Median WPM', 'Channel target', 'Words to aim for', 'Hooks that work', 'Hook diversity']
    .every((n) => markup.indexOf(n) >= 0));
ok('ready chip', qa('.ah-sec-transcripts .ah-chip-status').some((el) => /2 \/ 3 ready/.test(el.textContent)));
ok('filter chips', qa('[data-ap2-action="home-tr-filter"]').length === 6);
ok('sort options', qa('[data-ap2-action="home-tr-sort"] option').map((o) => o.value).join(',') === 'rank,words,wpm,views');
ok('search input', !!q('#ap2-home-transcript-search'));
ok('search placeholder', q('#ap2-home-transcript-search').getAttribute('placeholder') === 'Search all transcript text…');
ok('three cards', qa('.ah-ti-card').length === 3);
ok('card rank/title', /#1 — Video A/.test(qa('.ah-ti-card')[0].textContent));
ok('state chip', /Ready/.test(qa('.ah-ti-card')[0].textContent) && /Rate limited/.test(qa('.ah-ti-card')[2].textContent));
ok('rate limited chip not mislabeled', !/Unavailable/.test(qa('.ah-ti-card')[2].textContent));
ok('non-ready card hides zeroed metrics', !/0 words|WPM n\/a|needs a stronger hook/.test(qa('.ah-ti-card')[2].textContent));
ok('non-ready card shows reason', /HTTP 429/.test(qa('.ah-ti-card')[2].textContent));
ok('wpm badge', /WPM/.test(qa('.ah-ti-card')[0].textContent));
ok('hook badge', /first 30s is a hook|needs a stronger hook/.test(qa('.ah-ti-card')[0].textContent));
ok('fillers badge', /fillers/.test(qa('.ah-ti-card')[0].textContent));
ok('open loops badge', /open loops/.test(qa('.ah-ti-card')[0].textContent));
ok('no false repeated runs badge', !/repeated runs:/.test(qa('.ah-ti-card')[0].textContent));
ok('full text details', qa('.ah-ti-details').length === 2);
ok('full text summary label', /Full text & search/.test(qa('.ah-ti-details')[0].textContent));
ok('copy button', qa('[data-ap2-action="home-tr-copy"]').length === 3);
ok('download button', qa('[data-ap2-action="home-tr-download"]').length === 3);
ok('use/exclude button', qa('[data-ap2-action="home-tr-use"],[data-ap2-action="home-tr-exclude"]').length === 2);
ok('retry button', qa('[data-ap2-action="home-tr-retry"]').length === 1);
ok('retry label matches research-only action', /Retry research/.test(
    qa('[data-ap2-action="home-tr-retry"]')[0].textContent));
ok('select top 3', !!q('[data-ap2-action="home-tr-select-top"]'));
ok('refresh research', !!q('[data-ap2-action="channels-research"][data-force="true"]'));
ok('report csv', !!q('[data-ap2-action="home-tr-csv"]'));
ok('all txt', !!q('[data-ap2-action="home-tr-bundle"]'));
ok('hooks panel', markup.indexOf('🪝 Hooks &amp; pacing') >= 0);
ok('hooks rows', qa('#ap2-home-tr-hooks .ah-ti-hook').length === 2);
ok('sparkline svg', qa('#ap2-home-tr-hooks svg').length === 2);
ok('compare panel', markup.indexOf('🔍 Compare two transcripts') >= 0);
ok('compare selects', qa('[data-ap2-action="home-tr-compare"]').length === 2);
ok('compare empty', /Pick two ready transcripts to compare/.test(q('#ap2-home-tr-compare').textContent));

// Filter, sort, search and compare are local repaints (no full refresh).
const before = refreshes;
const filterChip = qa('[data-ap2-action="home-tr-filter"]')[1];
home.onAction('home-tr-filter', filterChip, helpers, { value: filterChip.getAttribute('data-value') });
ok('filter applied', qa('.ah-ti-card').length === 2);
ok('filter aria-pressed', qa('[data-ap2-action="home-tr-filter"]')[1].getAttribute('aria-pressed') === 'true');
ok('local repaint no full refresh', refreshes === before);

const sortSelect = q('[data-ap2-action="home-tr-sort"]');
sortSelect.value = 'wpm';
home.onAction('home-tr-sort', sortSelect, helpers, {});
ok('sort wpm', qa('.ah-ti-card')[0].getAttribute('data-tid') === 'tr-AAAaaaaaaaa');

const search = q('#ap2-home-transcript-search');
search.value = 'public facts';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
ok('search filters cards', qa('.ah-ti-card').length === 1);
ok('search highlights', !!q('.ah-ti-preview mark'));
ok('search keeps input', !!q('#ap2-home-transcript-search'));

search.value = '';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
const cmp = qa('[data-ap2-action="home-tr-compare"]');
cmp[0].value = 'tr-AAAaaaaaaaa';
home.onAction('home-tr-compare', cmp[0], helpers, { side: '0' });
var cmp2 = qa('[data-ap2-action="home-tr-compare"]')[1];
cmp2.value = 'tr-BBBbbbbbbbb';
home.onAction('home-tr-compare', cmp2, helpers, { side: '1' });
ok('compare stats', /Shared vocabulary %/.test(q('#ap2-home-tr-compare').textContent));
ok('compare verdict', /Vocabulary overlap looks healthy|High overlap/.test(q('#ap2-home-tr-compare').textContent));
const renderedDelta = q('#ap2-home-tr-compare').textContent.match(/WPM delta\s*(-?\d+(?:\.\d+)?)/);
ok('rendered WPM delta is a whole number', !!renderedDelta && !/\./.test(renderedDelta[1]));

// Per-card .txt must carry the reference title/source/status header.
const txtBlobs = [];
const TxtBlob = window.Blob;
window.Blob = function (parts, opts) { txtBlobs.push(String(parts && parts[0] || '')); return new TxtBlob(parts, opts); };
const dlBtn = q('[data-ap2-action="home-tr-download"]');
home.onAction('home-tr-download', dlBtn, helpers, { tid: dlBtn.getAttribute('data-tid') });
const singleTxt = txtBlobs[txtBlobs.length - 1] || '';
ok('single .txt header', /^title: /m.test(singleTxt) && /^source: /m.test(singleTxt) && /^status: /m.test(singleTxt));
window.Blob = TxtBlob;

// "All .txt" must export the current filtered rows, not every transcript.
const blobs = [];
const NativeBlob = window.Blob;
window.Blob = function (parts, opts) { blobs.push(String(parts && parts[0] || '')); return new NativeBlob(parts, opts); };
home.onAction('home-tr-bundle', q('[data-ap2-action="home-tr-bundle"]'), helpers, {});
const bundleText = blobs[blobs.length - 1] || '';
ok('bundle respects active filter', /Video A/.test(bundleText) && /Video B/.test(bundleText) &&
    !/Video C/.test(bundleText));
window.Blob = NativeBlob;

// Engine-backed actions.
const useBtn = q('[data-ap2-action="home-tr-use"]');
if (useBtn) home.onAction('home-tr-use', useBtn, helpers, { tid: useBtn.getAttribute('data-tid') });
const excludeBtn = q('[data-ap2-action="home-tr-exclude"]');
if (excludeBtn) home.onAction('home-tr-exclude', excludeBtn, helpers, { tid: excludeBtn.getAttribute('data-tid') });
ok('selection action', actions.some((a) => a.name === 'transcripts-select' && Array.isArray(a.payload.transcriptIds)));
ok('exclude sends use:false for one id', actions.some((a) =>
    a.name === 'transcripts-select' && a.payload.use === false && a.payload.transcriptIds.length === 1));
ok('exclude actually removes selection', !state.channels[0].selectedTranscripts.includes('tr-AAAaaaaaaaa'));
ok('use actually adds selection', state.channels[0].selectedTranscripts.includes('tr-BBBbbbbbbbb'));
const topBtn = q('[data-ap2-action="home-tr-select-top"]');
home.onAction('home-tr-select-top', topBtn, helpers, {});
ok('top 3 uses local transcript ids', actions.some((a) =>
    a.name === 'transcripts-select' && a.payload.transcriptIds.every((id) => /^tr-/.test(id))));

// A transcript with real repetition must surface the badge.
const repeatedText = 'the same long sentence again and again. the same long sentence again and again. ' +
    'the same long sentence again and again.';
home.openDetail('c3');
const repeatedMarkup = home.renderView('saved', {
    channels: [{
        id: 'c3', name: 'Repeats', automation: { status: 'complete' },
        transcripts: [
            { id: 'tr-RRRrrrrrrr', videoId: 'RRRrrrrrrr', title: 'Repeats', status: 'complete',
                source: 'yt-dlp-vtt', text: repeatedText },
            { id: 'tr-SSSsssssss', videoId: 'SSSsssssss', title: 'Other', status: 'ready',
                source: 'yt-dlp-vtt', text: 'Another different transcript with enough words to compare.' }
        ],
        research: [{ videos: [{ id: 'RRRrrrrrrr', duration_seconds: 30 },
            { id: 'SSSsssssss', duration_seconds: 30 }], insights: {} }]
    }]
}, helpers);
ok('repeated runs badge when present', /repeated runs: [1-9]/.test(repeatedMarkup));
ok('complete status included in compare options', /<option value="tr-RRRrrrrrrr"/.test(repeatedMarkup));

// A transcript stored with only its raw YouTube id must still resolve the
// research-video duration used by the module-backed compare panel.
const rawState = { channels: [{
    id: 'c4', name: 'Raw ids', automation: { status: 'complete' },
    transcripts: [
        { id: 'JJJjjjjjjjj', title: 'Raw A', status: 'ready', source: 'yt-dlp-vtt', text: textA },
        { id: 'tr-KKKkkkkkkk', videoId: 'KKKkkkkkkkk', title: 'Normal B', status: 'ready',
            source: 'yt-dlp-vtt', text: textA }
    ],
    research: [{ videos: [{ id: 'JJJjjjjjjjj', duration_seconds: 60 },
        { id: 'KKKkkkkkkkk', duration_seconds: 70 }], insights: {} }]
}] };
home.openDetail('c4');
root.innerHTML = home.renderView('saved', rawState, helpers);
home.bind(root, helpers);
const rawCmp = qa('[data-ap2-action="home-tr-compare"]');
rawCmp[0].value = 'JJJjjjjjjjj';
home.onAction('home-tr-compare', rawCmp[0], helpers, { side: '0' });
const rawCmp2 = qa('[data-ap2-action="home-tr-compare"]')[1];
rawCmp2.value = 'tr-KKKkkkkkkk';
home.onAction('home-tr-compare', rawCmp2, helpers, { side: '1' });
const rawDelta = q('#ap2-home-tr-compare').textContent.match(/WPM delta\s*(-?\d+(?:\.\d+)?)/);
ok('raw-id compare resolves research duration', !!rawDelta && Number(rawDelta[1]) === 5,
    q('#ap2-home-tr-compare').textContent);

// Empty state.
home.openDetail('c2');
const emptyState = home.renderView('saved', {
    channels: [{ id: 'c2', name: 'Empty', research: [{}], transcripts: [], automation: {} }]
}, helpers);
ok('empty state wording', emptyState.indexOf('Research this channel to collect transcripts') >= 0);

// Fallback path: ap-home.js must stay usable if transcript-intelligence.js is
// missing. Canonical status taxonomy and compare-two must still work.
const fbDom = new JSDOM('<!doctype html><html><body><div id="ap2-root"></div></body></html>', { runScripts: 'outside-only' });
const fbw = fbDom.window;
const fbErrors = [];
const fbToasts = [];
fbw.addEventListener('error', (e) => fbErrors.push(String(e.message || e.error)));
const fbState = {
    channels: [{
        id: 'fb', name: 'Fallback', status: 'complete', automation: { status: 'complete' },
        transcripts: [
            { id: 'tr-FFFaaaaaaaa', videoId: 'FFFaaaaaaaa', title: 'Fallback, "A"', status: 'ready', source: 'yt-dlp-vtt', text: textA },
            { id: 'tr-GGGbbbbbbbb', videoId: 'GGGbbbbbbbb', title: 'Fallback B', status: 'ready', source: 'yt-dlp-vtt', text: textA },
            { id: 'tr-HHHcccccccc', videoId: 'HHHcccccccc', title: 'Fallback rate', status: 'rate_limited', text: '', error: '429' }
        ],
        selectedTranscripts: [],
        research: [{ videos: [
            { id: 'FFFaaaaaaaa', duration_seconds: 60 },             { id: 'GGGbbbbbbbb', duration_seconds: 70 },
            { id: 'HHHcccccccc', duration_seconds: 30 }
        ], insights: {} }]
    }]
};
const fbHelpers = {
    esc: helpers.esc,
    action: async () => ({ ok: true }),
    state: () => fbState,
    refresh: () => {},
    toast: {
        success: (m) => fbToasts.push(['success', m]),
        error: (m) => fbToasts.push(['error', m]),
        info: (m) => fbToasts.push(['info', m])
    },
    setCurrent() {}
};
fbw.eval(fs.readFileSync(path.join(ROOT, 'src/app/assets/js/ap-home.js'), 'utf8'));
fbw.AP2.home.openDetail('fb');
const fbRoot = fbw.document.getElementById('ap2-root');
fbRoot.innerHTML = fbw.AP2.home.renderView('saved', fbState, fbHelpers);
fbw.AP2.home.bind(fbRoot, fbHelpers);
const fbqa = (s) => Array.from(fbRoot.querySelectorAll(s));
ok('fallback renders three cards', fbqa('.ah-ti-card').length === 3);
ok('fallback canonical rate chip', /Rate limited/.test(fbqa('.ah-ti-card')[2].textContent));
const fbFilter = fbqa('[data-ap2-action="home-tr-filter"]').find((x) => x.dataset.value === 'rate-limited');
fbw.AP2.home.onAction('home-tr-filter', fbFilter, fbHelpers, { value: 'rate-limited' });
ok('fallback rate filter works', fbqa('.ah-ti-card').length === 1);
const fbAll = fbqa('[data-ap2-action="home-tr-filter"]').find((x) => x.dataset.value === 'all');
fbw.AP2.home.onAction('home-tr-filter', fbAll, fbHelpers, { value: 'all' });
const fbCmp = fbqa('[data-ap2-action="home-tr-compare"]');
fbCmp[0].value = 'tr-FFFaaaaaaaa';
fbw.AP2.home.onAction('home-tr-compare', fbCmp[0], fbHelpers, { side: '0' });
const fbCmp2 = fbqa('[data-ap2-action="home-tr-compare"]')[1];
fbCmp2.value = 'tr-GGGbbbbbbbb';
fbw.AP2.home.onAction('home-tr-compare', fbCmp2, fbHelpers, { side: '1' });
ok('fallback compare produces stats', /Shared vocabulary %/.test(fbRoot.querySelector('#ap2-home-tr-compare').textContent));
const fbRenderedDelta = fbRoot.querySelector('#ap2-home-tr-compare').textContent
    .match(/WPM delta\s*(-?\d+(?:\.\d+)?)/);
ok('fallback rendered WPM delta is a whole number', !!fbRenderedDelta && !/\./.test(fbRenderedDelta[1]));

const fbKpiText = fbqa('.ah-ti-kpi').map((x) => x.textContent).join('|');
ok('fallback median WPM KPI is computed', /Median WPM33\.5/.test(fbKpiText), fbKpiText);
ok('fallback hook KPIs are computed', /Hooks that work2/.test(fbKpiText) &&
    /Hook diversity1/.test(fbKpiText), fbKpiText);
const fbFirstCard = fbqa('.ah-ti-card')[0].textContent;
ok('fallback ready card has real badge metrics', /longest [1-9]/.test(fbFirstCard) &&
    /[1-9] fillers/.test(fbFirstCard) && /[1-9] open loops/.test(fbFirstCard), fbFirstCard);

const fbBlobs = [];
const FbNativeBlob = fbw.Blob;
fbw.Blob = function (parts, opts) { fbBlobs.push(String(parts && parts[0] || '')); return new FbNativeBlob(parts, opts); };
fbw.AP2.home.onAction('home-tr-csv', null, fbHelpers, {});
fbw.Blob = FbNativeBlob;
const fbCsv = fbBlobs[fbBlobs.length - 1] || '';
ok('fallback CSV has reference header', /^rank,video_id,title,status,source,words,wpm,wpm_delta,/.test(fbCsv), fbCsv);
ok('fallback CSV escapes hostile title', fbCsv.indexOf('"Fallback, ""A"""') >= 0, fbCsv);

fbw.document.execCommand = function () { return true; };
try { Object.defineProperty(fbw.navigator, 'clipboard', { value: undefined, configurable: true }); } catch (_) {}
fbw.AP2.home.onAction('home-tr-copy', null, fbHelpers, { tid: 'tr-FFFaaaaaaaa' });
ok('fallback copy works without Clipboard API', fbToasts.some((t) =>
    t[0] === 'success' && /Transcript copied/.test(t[1])), JSON.stringify(fbToasts));

ok('fallback no runtime errors', fbErrors.length === 0, JSON.stringify(fbErrors));
ok('no runtime errors', errors.length === 0);

console.log('Transcript Intelligence jsdom: ' + pass + '/' + (pass + fail) + ' checks passed.');
console.log('actions=' + JSON.stringify(actions.map((a) => a.name)) + ' errors=' + JSON.stringify(errors));
process.exit(fail ? 1 : 0);
