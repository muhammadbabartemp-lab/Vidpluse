'use strict';
/**
 * Static proof for the REAL main-process batch image handler.
 *
 * The visual harness stubs IPC to avoid Google Flow, so it cannot prove what
 * main.js actually does. This suite reads the shipped source and asserts the
 * ROUND 22 contract invariants directly: validation, engine reuse, output
 * directory, unique filenames, ratio validation, response shape and the
 * preload bridge. No network, no Flow account, no app launch.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const main = read('main.js');
const preload = read('preload.js');

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' ' + detail : '')); }
}

function handlerBody(src, channel) {
    const marker = "ipcMain.handle('" + channel + "'";
    const start = src.indexOf(marker);
    if (start < 0) return '';
    const rest = src.slice(start);
    const end = rest.indexOf("\nipcMain.handle(", 1);
    return end < 0 ? rest : rest.slice(0, end);
}
const batch = handlerBody(main, 'ai-image-generate-batch');
const single = handlerBody(main, 'ai-image-generate');

check('batch-handler-exists', !!batch);
check('single-prompt-handler-unchanged', !!single && !/ai-image-generate-batch/.test(single));
check('validates-prompt-array', /Array\.isArray\([^)]*prompts\)/.test(batch) && /raw\.length/.test(batch), batch.slice(0, 120));
check('empty-prompts-error', /empty_prompts/.test(batch) && /Add at least one visual prompt\./.test(batch));
check('prompt-length-trim', /trim\(\)\.slice\(0,\s*1200\)/.test(batch));
check('output-dir-is-local-images', /config\.paths\.output,\s*'Images'/.test(batch));
check('no-renderer-workdir', !/workDir/.test(batch));
check('creates-output-dir', /mkdirSync\(outputDir,\s*\{\s*recursive:\s*true\s*\}\)/.test(batch));
check('unique-batch-filename', /batchId/.test(batch) && /Date\.now\(\)/.test(batch) && /Math\.random\(\)/.test(batch));
check('uses-real-flow-engine', /FlowImageEngine\.generate\(items/.test(batch));
check('forwards-progress', /onProgress/.test(batch) && /ai-image-batch-progress/.test(batch));
check('forwards-image-ready-index', /onImageReady/.test(batch) && /Number\(key\)/.test(batch));
check('aspect-ratio-whitelist', /\['16:9',\s*'9:16',\s*'1:1'\]/.test(batch));
check('style-coerced', /style/.test(batch) && /slice\(0,\s*400\)/.test(batch));
check('response-ok-items-outputDir', /ok:\s*true/.test(batch) && /items:/.test(batch) && /outputDir/.test(batch));
check('items-length-matches-prompts', /prompts\.map\(/.test(batch) && /res\[i\]/.test(batch));
check('per-item-error-shape', /error:/.test(batch) && /r\.path/.test(batch));
check('error-shape', /ok:\s*false/.test(batch) && /code:\s*err\.code/.test(batch) && /message:\s*err\.message/.test(batch));
check('guards-destroyed-sender', /isDestroyed\(\)/.test(batch));

check('preload-invoke', /aiImageGenerateBatch:\s*\(args\)\s*=>\s*ipcRenderer\.invoke\('ai-image-generate-batch',\s*args\)/.test(preload));
check('preload-progress-subscription', /onAiImageBatchProgress/.test(preload) && /ipcRenderer\.on\('ai-image-batch-progress'/.test(preload));
check('preload-unsubscribe', /removeListener\('ai-image-batch-progress'/.test(preload));

console.log('RESULT ' + pass + ' PASS / ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
