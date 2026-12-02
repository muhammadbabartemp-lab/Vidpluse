'use strict';
/** Final one-off ledger corrections after the verification sweep. */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const files = ['CHANGES.md', 'LOOP_LOG.md', '.workbuddy-ai/memory/MEMORY.md', '.workbuddy-ai/memory/2026-11-29.md'];
const subs = [
    ['22 findings', '23 findings'],
    ['open before: 22 (BUG-621..643) | fixed: 22', 'open before: 23 (BUG-621..643) | fixed: 23'],
    ['syntax 180 JS files', 'syntax 183 JS files'],
    ['a separate ROUND 30 audit opened BUG-568..589', 'a concurrent bug-ID reservation used BUG-568..589'],
    ['ROUND 30 BUG-578 was also closed', 'the partial-evidence issue later recorded as BUG-631 was also closed']
];
for (const rel of files) {
    const file = path.join(ROOT, rel);
    let text = fs.readFileSync(file, 'utf8');
    let changed = false;
    for (const [from, to] of subs) {
        if (text.includes(from)) { text = text.split(from).join(to); changed = true; }
    }
    if (changed) { fs.writeFileSync(file, text); console.log('updated ' + rel); }
}
