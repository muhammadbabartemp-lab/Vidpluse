'use strict';
/** One-off: avoid colliding with closed ROUND 28B BUG-541..549. */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

const bugPath = path.join(ROOT, 'BUGS.md');
let bugs = fs.readFileSync(bugPath, 'utf8');
const marker = '### ROUND 29 bug ledger (opened at intake)';
const at = bugs.indexOf(marker);
if (at < 0) throw new Error('ROUND 29 bug ledger marker not found');
const head = bugs.slice(0, at);
let tail = bugs.slice(at);
for (let old = 549; old >= 541; old--) {
    const next = old + 9;
    tail = tail.split(`BUG-${old}`).join(`BUG-${next}`);
}
fs.writeFileSync(bugPath, head + tail);

const logPath = path.join(ROOT, 'LOOP_LOG.md');
let log = fs.readFileSync(logPath, 'utf8').replace('BUG-541..548', 'BUG-550..557');
fs.writeFileSync(logPath, log);

const uiPath = path.join(ROOT, 'UI_ISSUES.md');
let ui = fs.readFileSync(uiPath, 'utf8');
const noteAt = ui.indexOf('ROUND 28 closure:');
if (noteAt >= 0) {
    const noteEnd = ui.indexOf('\n', noteAt);
    const note = ui.slice(noteAt, noteEnd).replace('BUG-549', 'BUG-558');
    ui = ui.slice(0, noteAt) + note + ui.slice(noteEnd);
    fs.writeFileSync(uiPath, ui);
}
console.log('Renumbered ROUND 29 bugs to BUG-550..558');
