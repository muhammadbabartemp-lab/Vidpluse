'use strict';
/** One-off: separate ROUND 30 audit IDs from concurrent ROUND 27B/29C IDs. */
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'BUGS.md');
let text = fs.readFileSync(file, 'utf8');
text = text.replace(' Closed together with ROUND 29C BUG-590..601.', '');
text = text.replace(
    'IDs were renumbered to BUG-590..601 because a separate ROUND 30 audit opened BUG-590..589 while this workstream was running; ROUND 30 BUG-600 was also closed by the partial-evidence fix below.',
    'IDs BUG-590..601 belong to this concurrent proof workstream; the fresh A–Z audit below uses the separate BUG-621..643 range.'
);
const start = text.indexOf('### ROUND 30 fresh A–Z audit');
const end = text.indexOf('## ROUND 27B — real Google Chrome profiles A–Z bug sweep');
if (start < 0 || end < 0 || end < start) throw new Error('ROUND 30 section bounds not found');
let section = text.slice(start, end);
for (let old = 612; old >= 590; old--) section = section.split(`BUG-${old}`).join(`BUG-${old + 31}`);
text = text.slice(0, start) + section + text.slice(end);
fs.writeFileSync(file, text);
console.log('ROUND 30 audit IDs now BUG-621..643');
