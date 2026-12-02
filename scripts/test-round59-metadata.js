'use strict';
/**
 * ROUND 59 — Metadata-only regression harness.
 *
 * Plain Node only (fs / path / vm / child_process). No Electron, no network,
 * no engine require. Run from anywhere:
 *
 *   node scripts/test-round59-metadata.js
 *
 * Scope: AP2.metadata command center, saved-channel stage 6, the metadata
 * branch of the Autopilot engine, the main-process metadata bridge, and the
 * scoped stage CSS. Research/transcripts/settings are guards only.
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const vm = require('vm');

const ROOT = process.env.R59_ROOT ? path.resolve(process.env.R59_ROOT) : path.resolve(__dirname, '..');
const JS = path.join(ROOT, 'src', 'app', 'assets', 'js');
const ENGINE = path.join(ROOT, 'src', 'engine');
const CSS = path.join(ROOT, 'src', 'app', 'assets', 'css', 'autopilot-home.css');

let passCount = 0, failCount = 0;
function pass(name, detail) { passCount++; console.log('PASS ' + name + (detail ? ' (' + detail + ')' : '')); }
function fail(name, msg) { failCount++; console.log('FAIL ' + name + ': ' + msg); }
function check(name, ok, msg) { if (ok) pass(name); else fail(name, msg || 'condition not met'); }
function readFile(p) { try { return fs.readFileSync(p, 'utf8'); } catch (err) { return null; } }
function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function region(src, startRe, endRe) {
    const a = new RegExp(startRe).exec(src);
    if (!a) return null;
    const b = new RegExp(endRe).exec(src.slice(a.index + a[0].length));
    return b ? src.slice(a.index, a.index + a[0].length + b.index) : src.slice(a.index);
}
function stripJsComments(src) {
    let out = '', i = 0, quote = null;
    while (i < src.length) {
        const c = src[i], d = src.charAt(i + 1);
        if (quote) {
            out += c;
            if (c === '\\' && i + 1 < src.length) { out += d; i += 2; continue; }
            if (c === quote) quote = null;
            i++; continue;
        }
        if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i++; continue; }
        if (c === '/' && d === '/') { i += 2; while (i < src.length && src[i] !== '\n') i++; continue; }
        if (c === '/' && d === '*') {
            i += 2;
            while (i + 1 < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
            i = Math.min(src.length, i + 2);
            continue;
        }
        out += c; i++;
    }
    return out;
}
function extractFunction(src, name) {
    const re = new RegExp('(?:^|\\n)([ \\t]*)function\\s+' + escapeRe(name) + '\\s*\\(');
    const m = re.exec(src);
    return m ? extractFromStart(src, m.index + (src[m.index] === '\n' ? 1 : 0)) : null;
}
function extractFromStart(src, start) {
    const lineStart = src.lastIndexOf('\n', start) + 1;
    const indent = (/^[ \t]*/.exec(src.slice(lineStart)) || [''])[0];
    const closeRe = new RegExp('\\n' + escapeRe(indent) + '\\}(?=;|\\r?\\n|$)');
    const end = closeRe.exec(src.slice(start));
    if (!end) return null;
    return src.slice(start, start + end.index + end[0].length);
}
function evalFns(sources, sandbox, tail) {
    return vm.runInNewContext(sources.filter(Boolean).join('\n\n') + '\n\n' + (tail || ''), sandbox || {}, { timeout: 5000 });
}

console.log('--- R59 Metadata harness ---');
const files = {
    home: path.join(JS, 'ap-home.js'),
    content: path.join(JS, 'ap-content.js'),
    engine: path.join(ENGINE, 'autopilotEngine.js'),
    aiWorkspace: path.join(ENGINE, 'autopilotAiWorkspace.js'),
    main: path.join(ROOT, 'main.js'),
    css: CSS
};
const raw = {};
Object.keys(files).forEach((k) => { raw[k] = readFile(files[k]); });
check('m-source-files', Object.keys(raw).every((k) => raw[k] !== null),
    'one or more Metadata source files are unreadable');
if (Object.keys(raw).some((k) => raw[k] === null)) process.exit(1);
const src = {};
Object.keys(raw).forEach((k) => { src[k] = stripJsComments(raw[k]); });
const home = src.home, content = src.content, engine = src.engine, aiWorkspace = src.aiWorkspace;
const main = src.main, css = raw.css;

/* ---------------------------------------------------------------- A. stage */
const sections = /DETAIL_SECTIONS\s*=\s*\[([\s\S]*?)\]/.exec(home);
check('m-stage-label', !!sections && /key\s*:\s*['"]metadata['"][\s\S]{0,160}label\s*:\s*['"]6\. Metadata['"]/.test(sections[1]),
    'stage 6 must still be labelled 6. Metadata');
const secMetadata = region(home, 'var secMetadata\\s*=', 'var secThumbnail\\s*=');
check('m-stage-data-channel', !!secMetadata && /data-ah-sec\s*=\s*["']metadata["']/.test(secMetadata) &&
    /data-channel\s*=/.test(secMetadata),
    'the Metadata stage must carry data-ah-sec and data-channel');
check('m-stage-render', !!secMetadata && (/AP2\.metadata\s*\.\s*render/.test(secMetadata) ||
    /[A-Za-z]+MetadataMarkup\s*\(/.test(secMetadata)),
    'the Metadata stage must call the real AP2.metadata renderer (with a fallback)');
const bindRegion = region(home, 'function bind\\s*\\(root, helpers\\)', 'function [A-Za-z_]+\\s*\\(') || home;
check('m-stage-bind', /\.ah-sec-metadata/.test(bindRegion) && /AP2\.metadata\s*\.\s*bind/.test(bindRegion),
    'bind() must host AP2.metadata on .ah-sec-metadata');
check('m-research-guard', /r59ResearchBody/.test(home) && /secResearch/.test(home),
    'research stage helpers must remain intact');

/* --------------------------------------------------------------- B. panel */
check('m-panel-render', /ar-content-metadata/.test(content) &&
    /Custom video|one-off metadata/.test(content) && /REQUIRED_PLACEHOLDERS/.test(content),
    'the Metadata command center must render prompt, validation and one-off card');
const oneOffHandler = region(content, "H\\['metadata-oneoff'\\]\\s*=\\s*function", "H\\['[^']+'\\]\\s*=\\s*function|return H;");
check('m-panel-oneoff-action', !!oneOffHandler && /act\(hp\(\),\s*['"]metadata-oneoff['"]/.test(oneOffHandler) &&
    !/generateWithAi\(['"]metadata['"]/.test(oneOffHandler),
    'one-off must call the real metadata-oneoff action, not the full Analyze chain');
check('m-panel-custom-result', /metadata\.custom|get\(m,\s*['"]custom['"]/.test(content) &&
    /Copy all metadata/i.test(content),
    'the one-off card must render the saved custom result and offer Copy all metadata');
const saveResultHandler = region(content, "H\\['metadata-save-result'\\]\\s*=\\s*function", "H\\['[^']+'\\]\\s*=\\s*function|return H;");
check('m-panel-save-result', !!saveResultHandler &&
    /title\s*:/.test(saveResultHandler) && /description\s*:/.test(saveResultHandler) && /tags\s*:/.test(saveResultHandler),
    'Save result must write top-level title/description/tags as well as generated');
const generateHandler = region(content, "H\\['metadata-generate'\\]\\s*=\\s*function", "H\\['[^']+'\\]\\s*=\\s*function|return H;");
check('m-panel-generate-order', !!generateHandler &&
    /var\s+p\s*=\s*patch\(\);[\s\S]*setRun\(['"]metadata['"],\s*['"]busy['"]/.test(generateHandler),
    'generate must capture the edited prompt before the busy state/save path');
const toastFn = extractFunction(content, 'toast');
check('m-panel-toast-object', !!toastFn && /helpers\.toast/.test(toastFn) && /T\[kind\]/.test(toastFn),
    'Metadata toasts must route through helpers.toast object methods');
const saveHandler = region(content, "H\\['metadata-save'\\]\\s*=\\s*function", "H\\['[^']+'\\]\\s*=\\s*function|return H;");
const sharedSaveFn = extractFunction(content, 'blockInvalidSave');
const savePayloadFn = extractFunction(content, 'savePayload');
check('m-panel-shared-save-validation', !!sharedSaveFn && !!savePayloadFn &&
    [saveHandler, generateHandler].every(function (h) { return h && /blockInvalidSave\(/.test(h); }) &&
    [oneOffHandler, saveResultHandler].every(function (h) { return h && !/blockInvalidSave\(/.test(h) && /savePayload\(/.test(h); }),
    'template save/generate must validate; one-off and result saves must use minimal channel-scoped payloads');
const tagListFn = extractFunction(content, 'tagList');
const tooManyTagsFn = extractFunction(content, 'tooManyTags');
check('m-panel-tag-cap-source', !!tagListFn && !!tooManyTagsFn && /slice\(0,\s*limit\)/.test(tagListFn),
    'save boundary must cap tags to the documented 15 maximum');
if (tagListFn && tooManyTagsFn) {
    const ctx = {};
    evalFns(['function str(v,max){var s=String(v==null?"":v);return max?s.slice(0,max):s;}', tagListFn, tooManyTagsFn], ctx,
        'globalThis.__tags = ' + 'Array.from({length:16},(_,i)=>"t"+i).join(",")' + ';' +
        'globalThis.__capped = tagList(__tags, 15);' +
        'globalThis.__tooMany = tooManyTags(__tags);');
    check('m-panel-tag-cap-behavior', ctx.__capped && ctx.__capped.length === 15 && ctx.__tooMany === true,
        '16 hand-edited tags must be rejected/capped before save');
} else {
    fail('m-panel-tag-cap-behavior', 'tagList()/tooManyTags() could not be extracted');
}
const validationFn = extractFunction(content, 'validationItems');
check('m-panel-validation-source', !!validationFn && /desc\.indexOf\(p\)/.test(validationFn) &&
    /unknownPlaceholders/.test(validationFn),
    'required placeholders must be checked against the description/prompt only');

/* -------------------------------------------------------------- C. engine */
const metadataChain = region(engine, "currentStage\\s*=\\s*['\"]metadata['\"]", "currentStage\\s*=\\s*['\"]thumbnail_template['\"]");
check('m-engine-merge', !!metadataChain && /channel\.metadata/.test(metadataChain) &&
    /Object\.assign|merge[A-Za-z]*\(/.test(metadataChain),
    'regeneration must merge into existing metadata instead of replacing it');
const normalizeFn = extractFunction(aiWorkspace, 'normalizeMetadata');
check('m-engine-normalize-source', !!normalizeFn && /promptInstructions|descriptionTemplate/.test(normalizeFn) &&
    /oneOff|generated/.test(normalizeFn),
    'normalizeMetadata must preserve the editable Metadata fields');
check('m-engine-custom-export', /generateCustomMetadata/.test(aiWorkspace) &&
    /module\.exports[\s\S]*generateCustomMetadata/.test(aiWorkspace),
    'autopilotAiWorkspace must export generateCustomMetadata');
check('m-engine-custom-prompt', /strict JSON|valid JSON/i.test(aiWorkspace) &&
    /15.{0,12}25/.test(aiWorkspace),
    'one-off generator must require strict JSON and 15-25 tags');

/* --------------------------------------------------------------- D. main */
check('m-main-oneoff', /name\s*===\s*['"]metadata-oneoff['"]/.test(main) &&
    /generateCustomMetadata\s*\(/.test(main) && /metadata-save/.test(main),
    'main.js must serve metadata-oneoff through a real AI call plus additive save');
check('m-main-brief', /context\.metadataBrief\s*=/.test(main) &&
    /metadataBrief/.test(aiWorkspace),
    'the saved metadata brief must reach the AI workspace');
const briefBridge = region(raw.main, 'let briefChannel\\s*=', 'const generated = await autopilotAiWorkspace\\.generateAiWorkspace');
const sourceKeyFn = extractFunction(raw.main, 'metadataSourceKey');
check('m-main-analyze-brief-lookup', !!briefBridge && /metadataSourceKey\(source\)/.test(briefBridge) &&
    /savedIdentity\.id/.test(briefBridge) && /row\.children/.test(briefBridge),
    'Home Analyze source-only calls must still find the saved channel metadata brief');
check('m-main-source-key-source', !!sourceKeyFn,
    'main.js must expose the canonical source key used to match saved channels');

/* ---------------------------------------------------------------- E. CSS */
check('m-css-scope', /#ap2-root\s+\.ah-sec-metadata\s+\.ar-content-metadata/.test(css) &&
    /@media\s*\(max-width:\s*560px\)/.test(css),
    'stage 6 must have scoped responsive Metadata CSS');

/* ---------------------------------------------------------- F. syntax */
const checkTargets = ['home', 'content', 'engine', 'aiWorkspace', 'main'];
let syntaxOk = true;
checkTargets.forEach((k) => {
    try { cp.execFileSync(process.execPath, ['--check', files[k]], { stdio: 'ignore' }); }
    catch (err) { syntaxOk = false; console.log('  syntax fail: ' + k); }
});
check('m-syntax', syntaxOk, 'node --check failed on one or more Metadata files');

/* ------------------------------------------------------- G. VM behaviour */
const strStub = 'function str(v,max){var s=String(v==null?"":v);return max?s.slice(0,max):s;}';
const chipStub = 'function chip(t,c){return "<span class=\\""+c+"\\">"+t+"</span>";}';
if (validationFn) {
    const ctx = {};
    evalFns([chipStub, strStub,
        "var REQUIRED_PLACEHOLDERS=['{VIDEO_TITLE}','{VIDEO_SUMMARY}'];",
        "var OPTIONAL_PLACEHOLDERS=['{SPECIFIC_QUOTATIONS}'];",
        "var PLACEHOLDERS=REQUIRED_PLACEHOLDERS.concat(OPTIONAL_PLACEHOLDERS);",
        "var PLACEHOLDER_LABELS={'{VIDEO_TITLE}':'video title','{VIDEO_SUMMARY}':'video summary'};",
        extractFunction(content, 'unknownPlaceholders'), validationFn], ctx,
        'globalThis.__items = validationItems("{VIDEO_TITLE} {VIDEO_SUMMARY}", "", "tag1, tag2");' +
        'globalThis.__unknown = unknownPlaceholders("{VIDEO_TITLE} {VIDEO_SUMMARY} {BOGUS}");' +
        'globalThis.__tagUnknown = validationItems("{VIDEO_TITLE} {VIDEO_SUMMARY} {BOGUS}", "{VIDEO_TITLE} {VIDEO_SUMMARY}", "tag1");');
    const required = (ctx.__items || []).filter((it) => /VIDEO_TITLE|VIDEO_SUMMARY/.test(it.text));
    check('m-validate-required-in-desc', required.length === 2 && required.every((it) => it.ok === false),
        'placeholders pasted into tags/rules must not satisfy the description requirement');
    check('m-validate-unknown', Array.isArray(ctx.__unknown) && ctx.__unknown.indexOf('{BOGUS}') >= 0,
        'unknown placeholders must be reported');
    const tagUnknown = (ctx.__tagUnknown || []).filter((it) => /Unknown placeholders/.test(it.text));
    check('m-validate-unknown-in-tags', tagUnknown.length === 1 && tagUnknown[0].ok === false,
        'an unknown placeholder pasted into tags must still be reported as an error');
} else {
    fail('m-validate-required-in-desc', 'validationItems() could not be extracted');
    fail('m-validate-unknown', 'unknownPlaceholders() could not be extracted');
    fail('m-validate-unknown-in-tags', 'validationItems() could not be extracted');
}
if (normalizeFn) {
    const ctx = {};
    evalFns([
        strStub,
        'function arr(v){return Array.isArray(v)?v:[];}',
        'function obj(v){return v&&typeof v==="object"?v:{};}',
        'function aiError(code,message){var e=new Error(message);e.code=code;return e;}',
        'function stringList(v,min,max,label){var a=Array.isArray(v)?v:String(v||"").split(",");' +
            'a=a.map(function(x){return String(x).trim();}).filter(Boolean);' +
            'if(a.length<min||a.length>max)throw aiError("ai-stage-invalid",label);' +
            'return a.slice(0,max).map(function(x){return x.slice(0,120);});}',
        normalizeFn
    ], ctx,
        'globalThis.__meta = normalizeMetadata({' +
        'title:"A genuine long enough title",description:"' + 'x'.repeat(80) + '",' +
        'tags:["a","b","c","d","e"],promptInstructions:"KEEP {VIDEO_TITLE}",' +
        'descriptionTemplate:"DESC {VIDEO_SUMMARY}",formattingRules:"Rules",' +
        'generated:{title:"Refined",description:"Refined description"},' +
        'oneOff:{title:"One video",summary:"A script"},quality:{score:100}});');
    const out = ctx.__meta || {};
    check('m-normalize-additive', out.promptInstructions === 'KEEP {VIDEO_TITLE}' &&
        out.descriptionTemplate === 'DESC {VIDEO_SUMMARY}' && out.formattingRules === 'Rules' &&
        !!out.generated && !!out.oneOff && !!out.quality,
        'generated/normalized metadata must keep editable prompt, result and one-off fields');
} else {
    fail('m-normalize-additive', 'normalizeMetadata() could not be extracted');
}

if (sharedSaveFn) {
    const ctx = {};
    evalFns([
        strStub,
        'function promptOf(root){return root.prompt;}',
        'function fieldVal(root,id){return root[id]||"";}',
        'function tooManyTags(v){return String(v||"").split(",").filter(Boolean).length>15;}',
        'function toast(h,k,m){globalThis.__toast=m;}',
        'function hp(){return {};}',
        'function validationHtml(){return "";}',
        'function icons(){}',
        "var REQUIRED_PLACEHOLDERS=['{VIDEO_TITLE}','{VIDEO_SUMMARY}'];",
        "var PLACEHOLDER_LABELS={'{VIDEO_TITLE}':'video title','{VIDEO_SUMMARY}':'video summary'};",
        sharedSaveFn
    ], ctx, [
        'globalThis.__blockedMissing = blockInvalidSave({prompt:"no placeholders", "meta-tags":"a,b", querySelector:function(){return null;}});',
        'globalThis.__blockedTags = blockInvalidSave({prompt:"{VIDEO_TITLE} and {VIDEO_SUMMARY}", "meta-tags":"__TAGS16__", querySelector:function(){return null;}});',
        'globalThis.__allowed = blockInvalidSave({prompt:"{VIDEO_TITLE} and {VIDEO_SUMMARY}", "meta-tags":"a,b,c", querySelector:function(){return null;}});'
    ].join('\n').replace('__TAGS16__', 't1,t2,t3,t4,t5,t6,t7,t8,t9,t10,t11,t12,t13,t14,t15,t16'));
    check('m-panel-shared-save-validation-behavior', ctx.__blockedMissing === true && ctx.__blockedTags === true && ctx.__allowed === false,
        'shared save validation must block missing placeholders and 16+ tags, and allow valid input');
} else {
    fail('m-panel-shared-save-validation-behavior', 'blockInvalidSave() could not be extracted');
}
if (sourceKeyFn) {
    const ctx = {};
    evalFns([sourceKeyFn], ctx,
        "globalThis.__keyUrl = metadataSourceKey('https://www.youtube.com/@Jack/');" +
        "globalThis.__keyHandle = metadataSourceKey('@JACK');");
    check('m-main-source-key-behavior', ctx.__keyUrl === '@jack' && ctx.__keyHandle === '@jack',
        'canonical source key must match the same channel handle in URL and @handle form');
} else {
    fail('m-main-source-key-behavior', 'metadataSourceKey() could not be extracted');
}
console.log('\nRESULT ' + passCount + ' pass / ' + failCount + ' fail');
process.exit(failCount ? 1 : 0);
