'use strict';
/** One-off: reconcile stale harness counts found by auditor C. */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const files = ['BUGS.md', 'CHANGES.md', 'LOOP_LOG.md', 'QA_REPORT.md', '.workbuddy-ai/memory/MEMORY.md'];
const subs = [
    ['test-round29-groq-captions.js` 31/0', 'test-round29-groq-captions.js` 35/0'],
    ['test-round29-groq-captions.js` 30/0', 'test-round29-groq-captions.js` 35/0'],
    ['**30/0**', '**35/0**'],
    ['test-round29-gpu-policy.js` 17/0', 'test-round29-gpu-policy.js` 18/0'],
    ['**17/0**', '**18/0**'],
    ['171 JS files', '173 JS files'],
    ['171/0', '173/0'],
    ['15 PASS / 0 FAIL', '18 PASS / 0 FAIL']
];
for (const rel of files) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    let text = fs.readFileSync(file, 'utf8');
    let changed = false;
    for (const [from, to] of subs) {
        if (text.includes(from)) { text = text.split(from).join(to); changed = true; }
    }
    if (changed) { fs.writeFileSync(file, text); console.log('updated ' + rel); }
}
