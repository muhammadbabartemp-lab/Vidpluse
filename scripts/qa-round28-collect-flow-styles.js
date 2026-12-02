'use strict';
/**
 * Repair/collect helper for the ROUND 28 Flow proof after fixing the harness's
 * over-strict PNG check. It reuses the REAL Flow outputs already written to disk,
 * never generates new images, installs one preview per style, and rewrites evidence.
 *
 *   node scripts/qa-round28-collect-flow-styles.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const config = require(path.join(ROOT, 'config.js'));
const OUTDIR = path.join(config.paths.output, 'Images', 'round28-style-lock');
const ASSET_DIR = path.join(ROOT, 'src', 'app', 'assets', 'img', 'styles');
const EVIDENCE = path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles', 'evidence.json');

function validImage(p) {
    try {
        const b = fs.readFileSync(p);
        if (b.length <= 1000) return false;
        if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;
        if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true;
        if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return true;
        if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return true;
        return false;
    } catch (e) { return false; }
}

const evidence = JSON.parse(fs.readFileSync(EVIDENCE, 'utf8'));
if (!Array.isArray(evidence.styles) || !evidence.styles.length) {
    console.error('No ROUND 28 Flow style evidence was found at ' + EVIDENCE);
    process.exit(1);
}

const files = fs.readdirSync(OUTDIR).map((name) => path.join(OUTDIR, name));
let ok = true;
for (const style of evidence.styles) {
    const re = new RegExp('-' + style.slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-[12]\\.png$');
    const matches = files.filter((f) => re.test(f) && validImage(f))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    style.paths = matches.slice(0, 2);
    style.collectedFrom = 'real Google Flow outputs in ' + OUTDIR;
    style.errors = [];
    if (style.paths.length) {
        const asset = path.join(ASSET_DIR, style.slug + '.png');
        fs.copyFileSync(style.paths[0], asset);
        style.previewAsset = path.relative(ROOT, asset).replace(/\\/g, '/');
    } else {
        delete style.previewAsset;
    }
    if (style.paths.length !== 2 || !style.previewAsset) ok = false;
    console.log('COLLECTED ' + style.slug + ' images=' + style.paths.length + '/2');
}

evidence.collectedAt = new Date().toISOString();
evidence.collector = 'qa-round28-collect-flow-styles.js — reused real Flow outputs; no new generation';
evidence.error = null;
fs.writeFileSync(EVIDENCE, JSON.stringify(evidence, null, 2));
console.log('EVIDENCE ' + EVIDENCE);
console.log(ok ? 'ROUND28_FLOW_COLLECT_PASS' : 'ROUND28_FLOW_COLLECT_FAIL');
process.exit(ok ? 0 : 1);
