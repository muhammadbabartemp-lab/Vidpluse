'use strict';
/** Syntax gate for all first-party JS files in the workspace. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['node_modules', 'dist', 'build', '.git', '.workbuddy-ai', 'screenshots']);
const files = [];
function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
        if (SKIP.has(name)) continue;
        const full = path.join(dir, name);
        let st;
        try { st = fs.statSync(full); } catch (_) { continue; }
        if (st.isDirectory()) walk(full);
        else if (name.endsWith('.js')) files.push(full);
    }
}
walk(ROOT);
let fail = 0;
for (const file of files) {
    try { execFileSync(process.execPath, ['--check', file], { stdio: 'ignore', windowsHide: true }); }
    catch (e) { fail++; console.log('SYNTAX_FAIL ' + path.relative(ROOT, file)); }
}
console.log('SYNTAX_GATE files=' + files.length + ' fail=' + fail);
if (fail) process.exitCode = 1;
