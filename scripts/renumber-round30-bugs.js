'use strict';
/** One-off: ROUND 30 audit bug IDs must not collide with the earlier BUG-585. */
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'BUGS.md');
let text = fs.readFileSync(file, 'utf8');
const marker = '### ROUND 30 fresh A–Z audit';
const at = text.indexOf(marker);
if (at < 0) throw new Error('ROUND 30 audit marker not found');
const head = text.slice(0, at);
let tail = text.slice(at);
for (let old = 589; old >= 568; old--) tail = tail.split(`BUG-${old}`).join(`BUG-${old + 22}`);
fs.writeFileSync(file, head + tail);
console.log('Renumbered ROUND 30 audit bugs to BUG-590..611');
