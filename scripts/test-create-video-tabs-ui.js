'use strict';
/**
 * Static contract checks for the Create Video tab fix and the Autopilot
 * button contrast fix. Runs under plain Node (no Electron required).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'src', 'app', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'src', 'app', 'assets', 'css', 'autopilot-home.css'), 'utf8');

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' ' + detail : '')); }
}

check('no-malformed-div', !/<div\s+<\/div>/.test(html));

// Minimal stack scan: records each target div's parent and ancestor ids.
function divInfo(src, ids) {
    const info = {};
    const stack = [];
    const re = /<\/?div\b[^>]*>/g;
    let m;
    while ((m = re.exec(src))) {
        if (m[0].charAt(1) === '/') { stack.pop(); continue; }
        const idMatch = m[0].match(/\bid="([^"]+)"/);
        const id = idMatch ? idMatch[1] : null;
        if (id && ids.indexOf(id) !== -1) {
            info[id] = {
                parent: stack.length ? stack[stack.length - 1] : 'body',
                ancestors: stack.slice()
            };
        }
        stack.push(id || 'anonymous');
    }
    return info;
}

const groupIds = ['group-script-input', 'group-topic-input', 'group-audio-input', 'group-avatar-input', 'group-json-input'];
const paneIds = ['wizard-step-1', 'wizard-step-2', 'wizard-step-3', 'wizard-step-4'];
const info = divInfo(html, groupIds.concat(paneIds));

check('all-group-panels-exist', groupIds.every(id => !!info[id]));
const groupParents = groupIds.map(id => info[id] && info[id].parent);
check('group-panels-share-parent',
    groupParents.every(p => !!p && p === groupParents[0]), JSON.stringify(info));

check('all-wizard-panes-exist', paneIds.every(id => !!info[id]));
const paneParents = paneIds.map(id => info[id] && info[id].parent);
check('wizard-panes-share-parent',
    paneParents.every(p => !!p && p === paneParents[0]), JSON.stringify(info));
const nested = paneIds.filter(id => info[id] &&
    info[id].ancestors.some(a => paneIds.indexOf(a) !== -1));
check('no-wizard-pane-nests-another', nested.length === 0, JSON.stringify(nested));

const modeButtons = ['mode-script-btn', 'mode-audio-btn', 'mode-avatar-btn', 'mode-json-btn'];
check('mode-buttons-exist', modeButtons.every(id => html.indexOf('id="' + id + '"') !== -1));

function ruleBlock(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
    return m ? m[1] : null;
}
const normal = ruleBlock('#ap2-root .ah-btn-primary');
const hover = ruleBlock('#ap2-root .ah-btn-primary:hover');
const focus = ruleBlock('#ap2-root .ah-btn-primary:focus-visible');
check('scoped-primary-normal-is-lime-on-graphite',
    !!normal && /color:\s*var\(--ah-accent\)/.test(normal) &&
    /background:\s*var\(--ah-surface-2\)/.test(normal));
check('scoped-primary-hover-is-lime-tinted',
    !!hover && /color:\s*var\(--primary-light/.test(hover) && /background:\s*color-mix/.test(hover));
check('scoped-primary-focus-visible-outline',
    !!focus && /color:\s*var\(--ah-accent\)/.test(focus) &&
    /outline:\s*2px solid var\(--ah-accent\)/.test(focus));

console.log('STATIC_SUMMARY pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
