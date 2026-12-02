'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// Repo location is derived from this script. The supplied videosprint source
// tree is overridable so regeneration does not depend on one hard-coded drive.
const dst = path.resolve(__dirname, '..');
const src = process.env.VIDPULSE_SOURCE_TREE
    ? path.resolve(process.env.VIDPULSE_SOURCE_TREE)
    : path.resolve('D:/Downloads/videosprint-final-stage-v1-main (1)/videosprint-final-stage-v1-main');
const esbuild = require(path.join(src, 'node_modules', 'esbuild'));

function build(entry, outfile, options) {
    esbuild.buildSync(Object.assign({
        entryPoints: [entry],
        outfile,
        bundle: true,
        alias: { '@': path.join(src, 'src') },
        nodePaths: [path.join(src, 'node_modules')]
    }, options));
}

console.log('=== source logic ===');
build(
    path.join(dst, 'scripts/template-bridge-logic.ts'),
    path.join(dst, 'src/engine/vendor/source-templates.cjs'),
    { platform: 'node', format: 'cjs' }
);

execFileSync(process.execPath, [path.join(dst, 'scripts/generate-source-template-data.js')], { cwd: dst, stdio: 'inherit' });

// Discover the emitted stylesheet instead of pinning one content-hashed name.
const cssDir = path.join(src, '.output', 'public', 'assets');
const cssFile = fs.readdirSync(cssDir).filter((name) => /^styles-.*\.css$/.test(name)).sort()[0];
if (!cssFile) throw new Error('compiled source stylesheet not found in ' + cssDir);
const css = fs.readFileSync(path.join(cssDir, cssFile), 'utf8');

// Preserve the compiled source stylesheet verbatim. Its /fonts URLs are not
// resolvable under file://, but that is harmless: Chromium falls back to the
// app font stack and tall captures rasterize correctly. The earlier attempt to
// strip/rewrite these rules was a false fix for stale QA Electron processes.
if (!/@keyframes rs-/.test(css)) throw new Error('compiled source CSS missing source keyframes');
fs.writeFileSync(
    path.join(dst, 'src/app/assets/js/source-templates.styles.js'),
    'window.__VP_SOURCE_TEMPLATES_CSS__ = ' + JSON.stringify(css) + ';\n'
);

console.log('=== gallery bundle ===');
build(
    path.join(dst, 'scripts/template-bridge-entry.tsx'),
    path.join(dst, 'src/app/assets/js/source-template-gallery.bundle.js'),
    { format: 'iife', platform: 'browser', jsx: 'automatic' }
);

const logic = require(path.join(dst, 'src/engine/vendor/source-templates.cjs'));
const raw = fs.readFileSync(path.join(dst, 'src/app/assets/js/source-templates.data.js'), 'utf8');
const data = JSON.parse(raw.slice(raw.indexOf('=') + 1).replace(/;\s*$/, ''));
console.log('LOGIC_TOTAL', logic.TEMPLATE_TOTAL, 'DATA_TOTAL', data.total, data.templates.length);
if (logic.TEMPLATE_TOTAL !== 1348 || data.total !== 1348 || data.templates.length !== 1348) {
    throw new Error('template catalogue count mismatch');
}
console.log('SOURCE_TEMPLATE_BRIDGE_OK');
