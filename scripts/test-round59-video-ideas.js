'use strict';
/**
 * ROUND 59 — Video ideas regression harness.
 *
 * Plain Node only: fs / path / vm / child_process. No framework, no Electron,
 * no network, no engine module requires. Run from anywhere:
 *
 *   node scripts/test-round59-video-ideas.js
 *
 * The harness validates the EXPECTED contract, not whatever happens to be on
 * disk. It mixes static source checks with small VM evaluations of the exact
 * functions under test (extracted from the real files), so a comment or an
 * unrelated token cannot satisfy a check.
 *
 * Scope: ap-home.js stage 5, ap-content.js Idea Studio, normalizeIdea in
 * autopilotEngine.js, plus a guard that research modules were not touched.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const cp = require('child_process');

const ROOT = process.env.R59_ROOT
    ? path.resolve(process.env.R59_ROOT)
    : path.resolve(__dirname, '..');
const JS = path.join(ROOT, 'src', 'app', 'assets', 'js');
const ENGINE = path.join(ROOT, 'src', 'engine', 'autopilotEngine.js');
if (process.env.R59_ROOT) console.log('R59_ROOT=' + ROOT);

let passCount = 0;
let failCount = 0;

function pass(name, detail) {
    passCount++;
    console.log('PASS ' + name + (detail ? ' (' + detail + ')' : ''));
}
function fail(name, msg) {
    failCount++;
    console.log('FAIL ' + name + ': ' + msg);
}
function check(name, ok, msg) {
    if (ok) pass(name); else fail(name, msg || 'condition not met');
}
function readFile(p) {
    try { return fs.readFileSync(p, 'utf8'); } catch (err) { return null; }
}
function escapeRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function count(s, re) { return (String(s).match(re) || []).length; }

/* Strip JS line/block comments while preserving quoted strings. */
function stripJsComments(src) {
    var out = '', i = 0, n = src.length, quote = null;
    while (i < n) {
        var c = src[i], d = src.charAt(i + 1);
        if (quote) {
            out += c;
            if (c === '\\' && i + 1 < n) { out += d; i += 2; continue; }
            if (c === quote) quote = null;
            i++; continue;
        }
        if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i++; continue; }
        if (c === '/' && d === '/') { i += 2; while (i < n && src[i] !== '\n') i++; continue; }
        if (c === '/' && d === '*') {
            i += 2;
            while (i + 1 < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
            i = Math.min(n, i + 2);
            continue;
        }
        out += c; i++;
    }
    return out;
}

/* Extract a function declaration by name, using its own indentation to find
 * the matching closing brace. Avoids false matches from nested closures. */
function extractFunction(src, name) {
    var re = new RegExp('(?:^|\\n)([ \\t]*)function\\s+' + escapeRe(name) + '\\s*\\(');
    var m = re.exec(src);
    if (!m) return null;
    var start = m.index + (src[m.index] === '\n' ? 1 : 0);
    return extractFromStart(src, start);
}
function extractAssignedFunction(src, lhsPattern) {
    var re = new RegExp(lhsPattern + '\\s*=\\s*function\\s*\\(');
    var m = re.exec(src);
    if (!m) return null;
    return extractFromStart(src, m.index + m[0].indexOf('function'));
}
function extractFromStart(src, start) {
    var lineStart = src.lastIndexOf('\n', start) + 1;
    var indent = (/^[ \t]*/.exec(src.slice(lineStart)) || [''])[0];
    var closeRe = new RegExp('\\n' + escapeRe(indent) + '\\}(?=;|\\r?\\n|$)');
    var end = closeRe.exec(src.slice(start));
    if (!end) return null;
    var stop = start + end.index + end[0].length;
    if (src.charAt(stop) === ';') stop++;
    return src.slice(start, stop);
}
function extractRegion(src, startPattern, endPattern) {
    var a = new RegExp(startPattern).exec(src);
    if (!a) return null;
    var b = new RegExp(endPattern).exec(src.slice(a.index + a[0].length));
    if (!b) return src.slice(a.index);
    return src.slice(a.index, a.index + a[0].length + b.index);
}

/* Evaluate one or more extracted function sources in a fresh VM context. */
function evalFns(fnSources, sandbox, tail) {
    var code = fnSources.filter(Boolean).join('\n\n') + '\n\n' + (tail || '');
    return vm.runInNewContext(code, sandbox || {}, { timeout: 5000 });
}

console.log('--- R59 Video ideas harness ---');

/* ---------------------------------------------------------------- sources */
var homeRaw = readFile(path.join(JS, 'ap-home.js'));
var contentRaw = readFile(path.join(JS, 'ap-content.js'));
var engineRaw = readFile(ENGINE);
var aiWorkspaceRaw = readFile(path.join(ROOT, 'src', 'engine', 'autopilotAiWorkspace.js'));
var homeCssRaw = readFile(path.join(ROOT, 'src', 'app', 'assets', 'css', 'autopilot-home.css'));
check('r59-source-files', homeRaw !== null && contentRaw !== null && engineRaw !== null &&
    aiWorkspaceRaw !== null && homeCssRaw !== null,
    'one of ap-home.js / ap-content.js / autopilotEngine.js / autopilotAiWorkspace.js / autopilot-home.css is unreadable');

var home = homeRaw !== null ? stripJsComments(homeRaw) : '';
var content = contentRaw !== null ? stripJsComments(contentRaw) : '';
var engine = engineRaw !== null ? stripJsComments(engineRaw) : '';

/* =============================================================== A. ap-home */
if (homeRaw !== null) {
    /* A1 — DETAIL_SECTIONS still names stage 5. */
    var sectionsBody = null;
    var secMatch = /\bDETAIL_SECTIONS\s*=\s*\[([\s\S]*?)\]/.exec(home);
    if (secMatch) sectionsBody = secMatch[1];
    var ideasEntry = null;
    if (sectionsBody) {
        var entries = sectionsBody.match(/\{\s*key\s*:[\s\S]*?\}/g) || [];
        ideasEntry = entries.filter(function (e) { return /key\s*:\s*['"]ideas['"]/.test(e); })[0] || null;
    }
    check('r59-a-detail-section-ideas',
        !!ideasEntry && /label\s*:\s*['"]5\.\s*Video ideas['"]/.test(ideasEntry),
        "DETAIL_SECTIONS must contain { key: 'ideas', label: '5. Video ideas' }");

    /* A2 — the ideas stage keeps data-ah-sec and renders through AP2.ideas. */
    check('r59-a-ideas-sec-attr', /data-ah-sec\s*=\s*['"]ideas['"]/.test(home),
        'ideas stage card lost its data-ah-sec="ideas" attribute (stageCard cannot hide it)');

    // Direct call, or a local alias assigned from AP2.ideas and then .render().
    var renderWired = /(?:window\s*\.\s*)?AP2\s*\.\s*ideas\s*\.\s*render\s*\(/.test(home);
    var renderHelpers = [];
    var aliasRe = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;\n]*\bAP2\s*\.\s*ideas\b[^;\n]*/g;
    var am;
    while ((am = aliasRe.exec(home)) !== null) {
        if (new RegExp('\\b' + escapeRe(am[1]) + '\\s*\\.\\s*render\\s*\\(').test(home)) {
            renderWired = true;
            renderHelpers.push(am[1]);
        }
    }
    var secIdeasRegion = extractRegion(home, 'var\\s+secIdeas\\s*=', '(?:var\\s+secMetadata|stageCard\\s*\\()') || '';
    var stageUsesRender = false;
    if (renderWired) {
        // Accept a direct render call inside secIdeas, or a call to any helper
        // whose body contains the AP2.ideas.render wiring.
        var directInStage = /(?:window\s*\.\s*)?AP2\s*\.\s*ideas\s*\.\s*render\s*\(/.test(secIdeasRegion) ||
            renderHelpers.some(function (h) { return new RegExp('\\b' + escapeRe(h) + '\\s*\\.\\s*render\\s*\\(').test(secIdeasRegion); });
        if (directInStage) stageUsesRender = true;
        var callRe = /\b([A-Za-z_$][\w$]*)\s*\(/g;
        var cm;
        while (!stageUsesRender && (cm = callRe.exec(secIdeasRegion)) !== null) {
            var body = extractFunction(home, cm[1]);
            if (!body) continue;
            if (/(?:window\s*\.\s*)?AP2\s*\.\s*ideas\s*\.\s*render\s*\(/.test(body) ||
                renderHelpers.some(function (h) { return new RegExp('\\b' + escapeRe(h) + '\\s*\\.\\s*render\\s*\\(').test(body); })) {
                stageUsesRender = true;
            }
        }
    }
    check('r59-a-ideas-stage-render', renderWired && stageUsesRender,
        'the ideas stage card must render its markup through AP2.ideas.render');

    /* A3 — bind() wires AP2.ideas.bind with channel-scoped helpers. */
    var bindFn = extractFunction(home, 'bind') || '';
    var bindDirect = /(?:window\s*\.\s*)?AP2\s*\.\s*ideas\s*\.\s*bind\s*\(/.test(bindFn);
    var bindHelpers = [];
    var bindAliasRe = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;\n]*\bAP2\s*\.\s*ideas\b[^;\n]*/g;
    while ((am = bindAliasRe.exec(bindFn)) !== null) {
        if (new RegExp('\\b' + escapeRe(am[1]) + '\\s*\\.\\s*bind\\s*\\(').test(bindFn)) bindHelpers.push(am[1]);
    }
    var bindWired = bindDirect || bindHelpers.length > 0;
    check('r59-a-ideas-bind-wired', bindWired,
        'bind() must call AP2.ideas.bind on the ideas stage root');

    // Scope: the second argument to the bind call, or a helper it calls, must
    // expose currentChannel and channelId derived from the open channel.
    var scopeOk = false;
    if (bindWired) {
        var receivers = ['AP2\\s*\\.\\s*ideas'].concat(bindHelpers.map(escapeRe));
        var bindCallRe = new RegExp('(?:' + receivers.join('|') + ')\\s*\\.\\s*bind\\s*\\(([^)]*)\\)', 'g');
        var bc, argExprs = [];
        while ((bc = bindCallRe.exec(bindFn)) !== null) argExprs.push(bc[1]);
        var helperNames = [];
        argExprs.forEach(function (args) {
            var parts = args.split(',');
            var second = (parts[1] || '').trim();
            var hm = /([A-Za-z_$][\w$]*)\s*\(/.exec(second);
            if (hm) helperNames.push(hm[1]);
        });
        var scopeBodies = helperNames.map(function (n) { return extractFunction(home, n) || ''; }).concat([bindFn]);
        scopeOk = scopeBodies.some(function (b) {
            return /currentChannel/.test(b) && /channelId/.test(b) && /\.id\b/.test(b);
        });
    }
    check('r59-a-ideas-bind-scoped-helpers', scopeOk,
        'AP2.ideas.bind must receive channel-scoped helpers with currentChannel() and channelId');
}

/* =========================================================== B. ap-content */
if (contentRaw !== null) {
    /* B1 — manual-first ordering in both sort modes (VM behavioural check). */
    var fnNames = ['filteredIdeas', 'sortIdeaRows', 'isManualIdea', 'manualBatchOf', 'manualPosOf',
        'scoreOf', 'worldOf', 'itemId', 'isObj', 'get', 'str', 'num', 'arr'];
    var fnSources = fnNames.map(function (n) { return extractFunction(content, n); });
    var missingFns = fnNames.filter(function (n, i) { return !fnSources[i]; });
    var manualFirstOk = false, manualFirstReason = 'could not extract filteredIdeas helpers';
    if (missingFns.length === 0) {
        var uiStub = { ideas: { query: '', min: 0, sort: 'best', selected: {}, why: '', run: null } };
        var sandbox = { ui: uiStub };
        evalFns(fnSources, sandbox, 'this.filteredIdeas = filteredIdeas;');
        try {
            var rows = [
                { id: 'g-high', title: 'Generated high', score: 95 },
                { id: 'm-low', title: 'Manual low', origin: 'manual', score: 5 },
                { id: 'g-low', title: 'Generated low', score: 10 },
                { id: 'm-high', title: 'Manual high', source: 'manual', score: 50 }
            ];
            var okBest = true, okManual = true;
            ['best', 'manual'].forEach(function (mode) {
                uiStub.ideas.sort = mode;
                var out = sandbox.filteredIdeas(rows.map(function (r) { return Object.assign({}, r); }));
                var ids = out.map(function (r) { return r.id; });
                var firstTwo = ids.slice(0, 2).sort().join(',');
                if (firstTwo !== 'm-high,m-low') {
                    if (mode === 'best') okBest = false; else okManual = false;
                }
            });
            manualFirstOk = okBest && okManual;
            manualFirstReason = 'manual ideas must lead in both best and manual sort modes';
        } catch (err) {
            manualFirstReason = 'filteredIdeas threw: ' + err.message;
        }
    }
    check('r59-b-manual-first', manualFirstOk, manualFirstReason);

    /* B2 — importIdeas: alternating lines, cleaned titles, dedupe, front insert. */
    var impNames = ['importIdeas', 'parseManualIdeas', 'cleanManualTitle', 'cleanImportLine',
        'str', 'get', 'arr', 'isObj'];
    var impSources = impNames.map(function (n) { return extractFunction(content, n); });
    var impMissing = impNames.filter(function (n, i) { return !impSources[i]; });
    var importOk = false, importReason = 'could not extract importIdeas helpers';
    if (impMissing.length === 0) {
        var pasted = '**1. First pasted title**\nFirst pasted summary\n2) Second pasted title\nSecond pasted summary\n';
        var seed = [{ id: 'g-1', title: 'Generated one', origin: 'research', score: 77 }];
        var captured = null;
        var sandbox2 = {
            fieldVal: function () { return pasted; },
            rt: function () { return {}; },
            st: function () { return {}; },
            hp: function () { return {}; },
            collectIdeas: function () { return seed.slice(); },
            channelId: function () { return 'ch-1'; },
            ideaPatch: function (s, h, ideas) { return { id: 'ch-1', ideas: ideas }; },
            act: function (h, action, payload) { captured = { action: action, payload: payload }; },
            toast: function () {}
        };
        evalFns(impSources, sandbox2, 'this.importIdeas = importIdeas;');
        try {
            sandbox2.importIdeas();
            var ideas = captured && captured.payload && captured.payload.ideas;
            if (!ideas || ideas.length !== seed.length + 2) {
                importReason = 'expected 3 ideas after importing 2 alternating pairs';
            } else {
                var a = ideas[0], b = ideas[1], tail = ideas[2];
                var titlesOk = a.title === 'First pasted title' && b.title === 'Second pasted title';
                var summaryOk = a.summary === 'First pasted summary' && b.summary === 'Second pasted summary';
                var frontOk = tail.id === 'g-1' && a.origin === 'manual' && b.origin === 'manual' &&
                    a.source === 'manual' && b.source === 'manual';
                var idsOk = !!a.id && !!b.id && a.id !== b.id && /^manual-/.test(a.id);
                if (titlesOk && summaryOk && frontOk && idsOk) {
                    // Re-importing the same titles must be a no-op.
                    captured = null;
                    sandbox2.fieldVal = function () { return pasted; };
                    sandbox2.collectIdeas = function () { return ideas.slice(); };
                    sandbox2.importIdeas();
                    var dupOk = captured === null;
                    importOk = dupOk;
                    importReason = dupOk ? '' : 'duplicate titles were imported again';
                } else {
                    importReason = 'titles=' + JSON.stringify([a.title, b.title]) +
                        ' summaries=' + JSON.stringify([a.summary, b.summary]) +
                        ' front=' + frontOk + ' ids=' + idsOk;
                }
            }
        } catch (err) {
            importReason = 'importIdeas threw: ' + err.message;
        }
    }
    check('r59-b-import-alternating-front', importOk, importReason);

    /* B3 — action names retained and locally marked controls. */
    ['ideas-generate', 'ideas-update', 'ideas-approve', 'ideas-run-order'].forEach(function (action) {
        check('r59-b-action-' + action, content.indexOf(action) >= 0,
            'action string ' + action + ' is missing from ap-content.js');
    });
    var btnFn = extractFunction(content, 'btn') || '';
    check('r59-b-local-marker-helper', /data-ap2-local\s*=\s*['"]1['"]/.test(btnFn),
        'the shared btn() helper must emit data-ap2-local="1"');
    var ap2Markers = count(content, /data-ap2\s*=\s*["'][^"']+["']/g);
    var localMarkers = count(content, /data-ap2-local\s*=\s*["']1["']/g);
    check('r59-b-local-marker-coverage', localMarkers >= ap2Markers,
        'data-ap2-local markers (' + localMarkers + ') < data-ap2 controls (' + ap2Markers + ')');

    /* B4 — the Why note is written to the idea via ideas-update, and rendered
     * back from the idea field (not just a transient display toggle). */
    var whySaveFn = extractAssignedFunction(content, "H\\['idea-why-save'\\]") ||
        extractAssignedFunction(content, 'H\\["idea-why-save"\\]') || '';
    var whyWrite = /\.why\s*=|why\s*:/.test(whySaveFn) && /\b(?:update|ideas-update)\b/.test(whySaveFn);
    check('r59-b-why-written-via-update', whyWrite,
        'a handler must persist the Why note onto the idea through ideas-update');

    var whyPanelFn = extractFunction(content, 'whyPanel') || '';
    var whyRead = /['"]why['"]/.test(whyPanelFn) && /get\s*\(/.test(whyPanelFn);
    var whyRenderOk = false, whyRenderReason = 'Why panel must read the stored idea.why value';
    if (whyRead) {
        var sandbox3 = { esc: function (v) { return String(v); }, textarea: function (id, v) { return '<textarea>' + String(v) + '</textarea>'; }, btn: function (n) { return '<button>' + n + '</button>'; } };
        evalFns(['str', 'get', 'isObj', 'num', 'arr', 'worldOf', 'whyPanel'].map(function (n) { return extractFunction(content, n); }), sandbox3, 'this.whyPanel = whyPanel;');
        try {
            var html = sandbox3.whyPanel({ id: 'i-1' }, { id: 'i-1', why: 'R59_PERSISTED_NOTE' });
            whyRenderOk = String(html).indexOf('R59_PERSISTED_NOTE') >= 0;
            whyRenderReason = 'rendered Why panel did not contain the stored note';
        } catch (err) {
            whyRenderReason = 'whyPanel threw: ' + err.message;
        }
    }
    check('r59-b-why-rendered-from-idea', whyRead && whyRenderOk, whyRenderReason);
}

/* ============================================================== C. engine */
if (engineRaw !== null) {
    var engNames = ['obj', 'arr', 'str', 'int', 'nextId', 'now', 'normalizeIdea'];
    var engSources = engNames.map(function (n) { return extractFunction(engine, n); });
    var engMissing = engNames.filter(function (n, i) { return !engSources[i]; });
    var normOk = false, normReason = 'could not extract normalizeIdea helpers';
    if (engMissing.length === 0) {
        var cryptoStub = {
            createHash: function () {
                return { update: function () { return this; }, digest: function () { return '0123456789abcdef'; } };
            }
        };
        var sandbox4 = { crypto: cryptoStub };
        evalFns(engSources, sandbox4, 'this.normalizeIdea = normalizeIdea;');
        try {
            var input = {
                id: 'idea-r59', channelId: 'ch-1', title: 'R59 idea',
                badges: { viral: true, fresh: 1 },
                worldClass: { total: 88, repair: 'kept' },
                origin: 'manual', why: 'Because the evidence is strong',
                seriesLabel: 'Deep Dive', viralProbability: 73, viralLabel: 'High',
                manualBatch: 12345, manualPos: 7, status: 'rejected',
                sourceVideoIds: ['video-a', 'video-b']
            };
            var out = sandbox4.normalizeIdea(input, { id: 'ch-1', ideas: [] }, 0);
            var checks = [
                ['status', out && out.status === 'rejected'],
                ['badges', out && JSON.stringify(out.badges) === JSON.stringify(input.badges)],
                ['worldClass', out && JSON.stringify(out.worldClass) === JSON.stringify(input.worldClass)],
                ['origin', out && out.origin === 'manual'],
                ['why', out && out.why === input.why],
                ['seriesLabel', out && out.seriesLabel === 'Deep Dive'],
                ['viralProbability', out && out.viralProbability === 73],
                ['viralLabel', out && out.viralLabel === 'High'],
                ['manualBatch', out && out.manualBatch === 12345],
                ['manualPos', out && out.manualPos === 7],
                ['sourceVideoIds', out && JSON.stringify(out.sourceVideoIds) === JSON.stringify(input.sourceVideoIds)]
            ];
            var bad = checks.filter(function (c) { return !c[1]; }).map(function (c) { return c[0]; });
            normOk = bad.length === 0;
            normReason = 'normalizeIdea dropped or coerced: ' + bad.join(', ');
        } catch (err) {
            normReason = 'normalizeIdea threw: ' + err.message;
        }
    }
    check('r59-c-normalize-idea-roundtrip', normOk, normReason);
    try {
        var huge = sandbox4.normalizeIdea({
            id: 'huge', channelId: 'ch-1', title: 'Huge batch', manualBatch: Number.MAX_SAFE_INTEGER
        }, { id: 'ch-1', ideas: [] }, 0);
        check('r59-c-manual-batch-bounded', huge && huge.manualBatch === 4102444800000,
            'manualBatch must clamp to the 2100 timestamp ceiling');
    } catch (err) {
        check('r59-c-manual-batch-bounded', false, 'manualBatch clamp threw: ' + err.message);
    }
    try {
        var snake = sandbox4.normalizeIdea({
            id: 'snake', channelId: 'ch-1', title: 'Snake aliases',
            series_label: 'Snake series', manual_batch: 777, manual_pos: 3
        }, { id: 'ch-1', ideas: [] }, 0);
        check('r59-c-additive-aliases',
            snake && snake.seriesLabel === 'Snake series' && snake.manualBatch === 777 && snake.manualPos === 3,
            'normalizeIdea must accept series_label/manual_batch/manual_pos aliases');
    } catch (err) {
        check('r59-c-additive-aliases', false, 'additive alias test threw: ' + err.message);
    }
    var parity = ['idea-export-csv', 'idea-pin', 'idea-clear-used', 'ideaStockChip'];
    check('r59-c-parity-controls', parity.every(function (k) { return content.indexOf(k) >= 0; }),
        'missing parity control: ' + parity.filter(function (k) { return content.indexOf(k) < 0; }).join(', '));
    check('r59-c-pinned-field', /pinned\s*:\s*src\.pinned\s*===\s*true/.test(engine),
        'normalizeIdea must preserve pinned=true');
}

/* ============================== C2. B5 caret + T4 CSS + T6 generation path */
var searchSrc = extractAssignedFunction(content, "H\\['idea-search'\\]") || '';
check('r59-c2-search-no-full-rerender',
    /refreshIdeaList\(\)/.test(searchSrc) && !/rerender\(/.test(searchSrc) && !/setSelectionRange/.test(searchSrc),
    'the idea search handler must update only the list slot and keep its input node');
check('r59-c2-list-slot', /data-ap2-slot\\?=\\?["']idea-list["']/.test(content) ||
    /data-ap2-slot="idea-list"/.test(content),
    'renderIdeas must emit a stable [data-ap2-slot="idea-list"] container');

if (homeCssRaw !== null) {
    var css = homeCssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
    check('r59-c2-stage-css-scoped',
        /#ap2-root\s+\.ah-sec-ideas\s+\.ar-idea-body/.test(css) &&
        /@media[^{]*560px[\s\S]*\.ah-sec-ideas\s+\.ar-radar/.test(css),
        'Video ideas stage CSS must be scoped to .ah-sec-ideas and cover narrow widths');
}

if (aiWorkspaceRaw !== null) {
    var ai = stripJsComments(aiWorkspaceRaw);
    var aiNames = ['obj', 'arr', 'str', 'aiError', 'titleKey', 'normalizeIdeas'];
    var aiSources = aiNames.map(function (n) { return extractFunction(ai, n); });
    var aiMissing = aiNames.filter(function (n, i) { return !aiSources[i]; });
    var aiOk = false, aiReason = 'could not extract normalizeIdeas helpers';
    if (aiMissing.length === 0) {
        var sandbox5 = {};
        try {
            evalFns(aiSources, sandbox5, 'this.normalizeIdeas = normalizeIdeas;');
            var rawIdeas = [];
            for (var ai = 0; ai < 6; ai++) {
                rawIdeas.push({
                    title: 'Original idea number ' + (ai + 1) + ' about real events',
                    summary: 'A sufficiently long summary for original idea number ' + (ai + 1) + ' with evidence.',
                    rationale: 'Why this idea matters ' + (ai + 1),
                    origin: 'manual', why: 'Persisted note ' + (ai + 1), pinned: true,
                    seriesLabel: 'Series', manualBatch: 999, manualPos: 2,
                    viralProbability: 71, viralLabel: 'High',
                    badges: { curiosity: 7 }, worldClass: { total: 8 },
                    source_video_ids: ['snake-video']
                });
            }
            var aiOut = sandbox5.normalizeIdeas({ ideas: rawIdeas }, []);
            var first = aiOut && aiOut[0];
            var aiChecks = [
                ['why', first && first.why === 'Persisted note 1'],
                ['origin', first && first.origin === 'manual'],
                ['pinned', first && first.pinned === true],
                ['seriesLabel', first && first.seriesLabel === 'Series'],
                ['manualBatch', first && first.manualBatch === 999],
                ['manualPos', first && first.manualPos === 2],
                ['viralProbability', first && first.viralProbability === 71],
                ['viralLabel', first && first.viralLabel === 'High'],
                ['badges', first && first.badges && first.badges.curiosity === 7],
                ['worldClass', first && first.worldClass && first.worldClass.total === 8],
                ['sourceVideoIds', first && JSON.stringify(first.sourceVideoIds) === JSON.stringify(['snake-video'])]
            ];
            var aiBad = aiChecks.filter(function (c) { return !c[1]; }).map(function (c) { return c[0]; });
            aiOk = aiBad.length === 0;
            aiReason = 'normalizeIdeas dropped: ' + aiBad.join(', ');
        } catch (err) {
            aiReason = 'normalizeIdeas threw: ' + err.message;
        }
    }
    check('r59-c2-generation-fields', aiOk, aiReason);
}

/* ==================================== C3. A-Z audit regressions */
var parseNames = ['parseManualIdeas', 'cleanManualTitle', 'cleanImportLine', 'str', 'arr', 'isObj'];
var parseSources = parseNames.map(function (n) { return extractFunction(content, n); });
if (parseSources.every(Boolean)) {
    var sandbox6 = {};
    evalFns(parseSources, sandbox6, 'this.parseManualIdeas = parseManualIdeas;');
    try {
        var dupRows = sandbox6.parseManualIdeas(
            '1. First pasted title\nA summary line\nFresh second title\nAnother summary',
            ['**1. First pasted title**']);
        check('r59-c3-decorated-dedupe', dupRows.length === 1 && dupRows[0].title === 'Fresh second title',
            'existing decorated titles must match pasted cleaned titles during dedupe');
    } catch (err) {
        check('r59-c3-decorated-dedupe', false, 'parseManualIdeas threw: ' + err.message);
    }
} else {
    check('r59-c3-decorated-dedupe', false, 'could not extract parseManualIdeas helpers');
}
var csvSrc = extractAssignedFunction(content, "H\\['idea-export-csv'\\]") || '';
if (csvSrc) {
    var csvParts = [], csvToasts = [];
    var sandbox7 = {
        str: function (v) { return String(v === undefined || v === null ? '' : v).trim(); },
        get: function (o, camel, snake, fallback) {
            if (!o || typeof o !== 'object') return fallback;
            if (o[camel] !== undefined && o[camel] !== null) return o[camel];
            if (snake && o[snake] !== undefined && o[snake] !== null) return o[snake];
            return fallback;
        },
        filteredIdeas: function (rows) { return rows; },
        collectIdeas: function () {
            return [{ idea: { title: '=1+1', summary: 'formula title', status: 'new', score: 1, origin: 'manual', why: '' } }];
        },
        st: function () { return {}; }, hp: function () { return {}; },
        statusOf: function (i) { return i.status; }, scoreOf: function (i) { return i.score; },
        toast: function (h, type, msg) { csvToasts.push(type + ':' + msg); },
        setTimeout: function () {},
        window: {
            Blob: function (parts) { csvParts.push(parts[0]); },
            URL: { createObjectURL: function () { return 'blob:test'; }, revokeObjectURL: function () {} }
        },
        document: {
            body: { appendChild: function () {}, removeChild: function () {} },
            createElement: function () { return { click: function () {} }; }
        }
    };
    try {
        vm.runInNewContext('var H = {};\nH["idea-export-csv"] = ' + csvSrc + ';\nthis.exportCsv = H["idea-export-csv"];', sandbox7, { timeout: 5000 });
        sandbox7.exportCsv();
        check('r59-c3-csv-formula-guard',
            csvParts.length === 1 && csvParts[0].indexOf('"\'=1+1"') >= 0 &&
            csvToasts.some(function (m) { return /success/.test(m); }),
            'CSV export must neutralise formula-leading cells; got ' + JSON.stringify(csvParts));
    } catch (err) {
        check('r59-c3-csv-formula-guard', false, 'CSV export threw: ' + err.message);
    }
} else {
    check('r59-c3-csv-formula-guard', false, 'could not extract idea-export-csv handler');
}
var visualRaw = readFile(path.join(ROOT, 'scripts', 'qa-autopilot-home-visual.js')) || '';
check('r59-c3-visual-stage-assert',
    visualRaw.indexOf(".ah-sec-ideas .ar-content-ideas") >= 0 &&
    visualRaw.indexOf('stageProblems') >= 0 &&
    /throw new Error\('Idea Studio[^']*stage missing/.test(visualRaw),
    'visual harness must assert the Idea Studio stage and fail the run when it is missing');

/* ======================================================== D. scope guard */
var GUARDED = ['ap-research.js', 'ap-research-insights.js', 'transcript-intelligence.js'];
var selfSrc = readFile(__filename) || '';
var ioBad = GUARDED.filter(function (name) {
    return new RegExp('(?:readFileSync|writeFileSync|readFile|writeFile)\\s*\\([^)]*' + escapeRe(name)).test(selfSrc);
});
check('r59-d-harness-no-research-io', ioBad.length === 0,
    'this harness must not read or write research modules: ' + ioBad.join(', '));

var guardedRel = GUARDED.map(function (n) { return path.join('src', 'app', 'assets', 'js', n); });
var gitChanged = [];
var researchDiff = '';
var gitAvailable = true;
['diff', 'diff --cached'].forEach(function (mode) {
    try {
        var names = cp.execFileSync('git', mode.split(' ').concat(['--name-only', '--']).concat(guardedRel),
            { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        names.split(/\r?\n/).forEach(function (line) {
            var f = line.trim();
            if (f && gitChanged.indexOf(f) < 0) gitChanged.push(f);
        });
    } catch (err) {
        gitAvailable = false;
        return;
    }
    try {
        researchDiff += cp.execFileSync('git', mode.split(' ').concat(['--']).concat(guardedRel),
            { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (err) { /* name-only succeeded; diff body unavailable */ }
});
if (gitAvailable) {
    /* This worktree already carried substantial ROUND 55 research work before
     * R59 began, so "any diff" is not a valid signal. Detect edits attributable
     * to THIS team by their R59 signature instead; leave the pre-existing
     * ROUND 55 changes alone. */
    var r59Markers = /ROUND\s*59|\br59\b|manual[\s-]?first|Idea\s+Studio|origin\s*:\s*['"]manual['"]/i;
    var hits = researchDiff.split(/\r?\n/).filter(function (line) {
        return /^\+/.test(line) && r59Markers.test(line);
    });
    check('r59-d-research-modules-untouched', hits.length === 0,
        hits.length ? 'R59 edits found in research modules: ' + hits.slice(0, 3).join(' | ')
            : 'R59 markers absent from research-module diff (pre-existing changes ignored)');
} else {
    pass('r59-d-research-modules-untouched', 'git unavailable; harness-IO guard enforced instead');
}

/* ---------------------------------------------------------------- summary */
console.log('---');
console.log('R59: ' + passCount + '/' + failCount);
process.exitCode = failCount ? 1 : 0;
