/**
 * Quality audit for MOTION-EXAMPLES-NICHES.json. Static Node, no network.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
const d = require(path.join(ROOT, 'MOTION-EXAMPLES-NICHES.json'));
const MP = require(path.join(ROOT, 'src', 'app', 'assets', 'js', 'motion-profiles.js'));

const VIEWER = /(viewer|gamer sitting|person at a computer desk|someone playing|watching a screen|living room bathed)/i;
const ABSTRACT = /(symbolic of|metaphor for|represents the concept|concept of)/i;
const FILLER_ANCHOR = /\b(from|of|the|a|an|and|to|in|on|with|for|about|as|at|by|went|became|made|created)\b\s*$/i;
let issues = 0;

(d.niches || []).forEach(n => {
    console.log('\n=== ' + n.niche + ' (' + n.id + ') ===');
    console.log('topic: ' + n.topic + ' | words: ' + n.wordCount + ' | anchor: ' + JSON.stringify(n.anchor) + ' | scenes: ' + n.scenes.length);
    if (FILLER_ANCHOR.test(n.anchor)) { console.log('  !! ANCHOR_ENDS_WITH_FILLER: ' + n.anchor); issues++; }
    if (/:/.test(n.anchor)) { console.log('  !! ANCHOR_HAS_COLON: ' + n.anchor); issues++; }
    n.scenes.forEach((s, i) => {
        const found = [];
        const terms = s.search_terms || [];
        const ip = s.image_prompt || '';
        const ipWords = ip.trim().split(/\s+/).length;
        if (s.scene_number !== i + 1) found.push('SCENE_NUMBER');
        if (n.script.replace(/\s+/g, ' ').indexOf(s.narration.replace(/\s+/g, ' ').trim()) < 0) found.push('NARRATION_NOT_VERBATIM');
        if (terms.length < 2) found.push('TOO_FEW_TERMS');
        terms.forEach(t => {
            const wc = String(t).trim().split(/\s+/).length;
            if (wc < 2 || wc > 5) found.push('TERM_LEN=' + wc);
            if (/:/.test(t)) found.push('TERM_COLON');
            if (FILLER_ANCHOR.test(t)) found.push('TERM_TRAILING_FILLER');
        });
        if (n.anchor && !terms.some(t => String(t).toLowerCase().indexOf(n.anchor.toLowerCase()) >= 0) &&
            !/^(sushi|bitcoin|nvidia|moon|apollo)/i.test(n.anchor)) found.push('ANCHOR_NOT_IN_TERMS');
        if (ipWords < 30 || ipWords > 55) found.push('PROMPT_WORDS=' + ipWords);
        if (!/16:9|9:16|1:1/.test(ip)) found.push('NO_ASPECT');
        if (!/no text|no watermarks/i.test(ip)) found.push('NO_TEXT_SUFFIX');
        if (VIEWER.test(ip)) found.push('VIEWER_META');
        if (ABSTRACT.test(ip)) found.push('ABSTRACT');
        if (MP.normalize(s.motion).length !== 1) found.push('BAD_MOTION');
        if (['template', 'ai', 'manual'].indexOf(s.motion_source) < 0) found.push('BAD_MOTION_SOURCE');
        if (!s.motion_cue || s.motion_cue.length > 200) found.push('BAD_CUE');
        issues += found.length;
        console.log('  ' + (i + 1) + '. ' + (found.length ? 'ISSUES: ' + found.join(',') : 'OK') +
            ' | terms=' + JSON.stringify(terms) + ' | prompt=' + ipWords + 'w | motion=' + s.motion + '/' + s.motion_source);
    });
});
console.log('\nTOTAL_ISSUES=' + issues);
process.exit(issues ? 1 : 0);
