'use strict';
/**
 * ROUND 57b quota probe — the numbers must be honest, screenshot after every step.
 *
 * What this proves, against the real accounts:
 *   1. Nine model rows no longer imply nine separate budgets: each account renders
 *      one row per Google quota GROUP, with the weekly window (not the always-full
 *      5h window) as the number.
 *   2. Every model still appears, as a chip carrying its own state — including a
 *      model Google has really exhausted, which reads "out of quota · resets in …".
 *   3. The all-accounts-exhausted banner still renders.
 *
 *   Remove-Item Env:ELECTRON_RUN_AS_NODE
 *   node_modules\.bin\electron.cmd scripts\e2e\quota-probe-57b.js
 *
 * Output: screenshots/after/round57b-quota/*.png + probe.json
 */
if (process.env.ELECTRON_RUN_AS_NODE) {
    console.error('probe requires real Electron: unset ELECTRON_RUN_AS_NODE.');
    process.exit(1);
}
const { app } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round57b-quota');
const REAL_PROFILE = path.join(app.getPath('appData'), 'vidpulse-ai-studio');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r57b-quota-'));
const USERDATA = path.join(TMP, 'userdata');
fs.mkdirSync(USERDATA, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const steps = [];
const problems = [];
function note(name, detail) {
    steps.push({ step: name, at: new Date().toISOString(), detail: detail || '' });
    console.log(`[quota57b] ${name}${detail ? ' :: ' + String(detail).slice(0, 400) : ''}`);
}
function problem(text) {
    problems.push(String(text));
    console.log(`[quota57b] PROBLEM ${text}`);
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

for (const name of ['Local State', 'antigravity_settings.json']) {
    const from = path.join(REAL_PROFILE, name);
    try { if (fs.existsSync(from)) fs.copyFileSync(from, path.join(USERDATA, name)); } catch (_) {}
}
app.setPath('userData', USERDATA);

let win = null;
app.on('browser-window-created', (event, created) => {
    try {
        if (!win && created && created.webContents && created.webContents.getType() === 'window') win = created;
    } catch (_) {}
});
require(path.join(ROOT, 'bootstrap.js'));

async function js(code) {
    if (!win || win.isDestroyed()) throw new Error('window destroyed');
    return win.webContents.executeJavaScript(`(function(){ try { return (${code}); } catch (e) { return '__ERR__' + e.message; } }())`, true);
}
async function waitFor(expression, timeoutMs, label) {
    const deadline = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < deadline) {
        try {
            const value = await js(expression);
            last = value;
            if (value && value !== '__ERR__' && String(value).indexOf('__ERR__') !== 0) return value;
        } catch (err) { last = err.message; }
        await sleep(200);
    }
    throw new Error(`timeout waiting for ${label}; last=${JSON.stringify(last).slice(0, 180)}`);
}
async function shot(name, width, height, scrollTop) {
    try { win.setMinimumSize(200, 200); } catch (_) {}
    try { if (win.isMaximized()) win.unmaximize(); } catch (_) {}
    win.setContentSize(width, height);
    await sleep(300);
    const want = Number(scrollTop) || 0;
    await js("(function(){var y=" + want + ";document.documentElement.style.scrollBehavior='auto';if(document.body)document.body.style.scrollBehavior='auto';" +
        "var buds=[document.scrollingElement,document.documentElement,document.body,document.getElementById('view-antigravity')];" +
        "for(var i=0;i<buds.length;i++){var el=buds[i];if(!el)continue;el.scrollTop=y;}" +
        "window.scrollTo(0,y);return 'ok';})()");
    await sleep(420);
    const at = Number(await js("(function(){var el=document.getElementById('view-antigravity');return Math.round(window.scrollY||(el?el.scrollTop:0)||0);})()"));
    if (Math.abs(at - want) > 6) note(`scroll drift ${at} != ${want}`, 'shot ' + name);
    const image = await win.webContents.capturePage();
    const png = image.toPNG();
    const size = image.getSize();
    const file = path.join(OUT, `${name}-${width}.png`);
    fs.writeFileSync(file, png);
    note(`shot ${name} @${width}`, `${size.width}x${size.height} ${png.length}B`);
    return { file: path.basename(file), width: size.width, height: size.height, sha256: crypto.createHash('sha256').update(png).digest('hex') };
}

const DOM_READER = `(function(){
    var blocks=Array.prototype.map.call(document.querySelectorAll('[id^="ag-quota-"]'),function(el){
        if(!/^ag-quota-\\d+$/.test(el.id)) return null;
        var groups=Array.prototype.map.call(el.querySelectorAll('.ag-quota-row'),function(r){
            return {
                name:((r.querySelector('.ag-quota-name')||{}).textContent||'').trim(),
                pct:((r.querySelector('.ag-quota-pct')||{}).textContent||'').trim(),
                reset:((r.querySelector('.ag-quota-reset')||{}).textContent||'').trim(),
                sub:((r.querySelector('.ag-quota-group-sub')||{}).textContent||'').replace(/\\s+/g,' ').trim(),
                width:(r.querySelector('.ag-quota-fill')||{}).style ? r.querySelector('.ag-quota-fill').style.width : '',
                chips:Array.prototype.map.call(r.querySelectorAll('.ag-quota-chip'),function(c){
                    return {
                        model:c.getAttribute('data-model'),
                        tone:c.getAttribute('data-tone'),
                        state:((c.querySelector('.ag-quota-chip-state')||{}).textContent||'').trim()
                    };
                })
            };
        });
        return {
            id:el.id,
            email:el.getAttribute('data-email'),
            avg:((el.querySelector('.ag-quota-avg')||{}).textContent||'').trim(),
            count:((el.querySelector('.ag-quota-count')||{}).textContent||'').trim(),
            badges:Array.prototype.map.call(el.querySelectorAll('.sa-badge'),function(b){return b.textContent.trim();}),
            tier:((el.querySelector('.ag-quota-tier')||{}).textContent||'').trim(),
            groups:groups,
            sharedNote:((el.querySelector('.ag-quota-shared')||{}).textContent||'').replace(/\\s+/g,' ').trim()
        };
    }).filter(Boolean);
    return JSON.stringify({
        summary:(document.getElementById('ag-quota-summary')||{}).textContent||'',
        blocks:blocks,
        autoToggle:!!document.getElementById('ag-quota-auto'),
        autoChecked:!!(document.getElementById('ag-quota-auto')||{}).checked,
        bannerVisible:!!(document.getElementById('ag-quota-banner')||{}).offsetParent
    });})()`;

async function run() {
    await app.whenReady();
    note('electron ready', app.getVersion());
    const deadline = Date.now() + 60000;
    while (!win && Date.now() < deadline) await sleep(200);
    if (!win) throw new Error('no window');

    await waitFor("!!(window.electronAPI && window.AntigravityUI)", 45000, 'renderer globals');
    note('globals ready');

    /* 1 — real IPC read */
    const payload = await js(`window.electronAPI.antigravityQuota({ force: true }).then(function(r){
        return JSON.stringify({
            ok:r.ok, error:r.error||'', fetchedAt:r.quota&&r.quota.fetchedAt,
            accounts:(r.quota&&r.quota.accounts||[]).map(function(a){return {
                email:a.email, tier:a.tier, ok:a.ok, status:a.status,
                models:a.models.length, overall:a.overallPercent,
                groups:(function(){var m={};a.models.forEach(function(x){var k=x.groupName||x.family;if(!m[k])m[k]={exact:x.percentExact,window:x.window,models:[]};if(x.percentExact<m[k].exact)m[k].exact=x.percentExact;m[k].models.push(x.id);});return m;})(),
                windows:(a.groups||[]).map(function(g){return {name:g.displayName,buckets:g.buckets};}),
                top:a.models.slice(0,4).map(function(m){return {id:m.id,exact:m.percentExact,window:m.window,cooling:m.cooling||''};})
            };}),
            cooldowns:r.quota&&r.quota.cooldowns,
            preferred:r.quota&&r.quota.preferredEmail,
            blocked:r.quota&&r.quota.blocked
        });})`);
    const live = JSON.parse(payload);
    note('live quota', JSON.stringify({ accounts: live.accounts.map(a => a.email + ':' + a.models + ' models avg ' + a.overall), cooldowns: Object.keys(live.cooldowns || {}).length }));
    if (!live.ok) problem('quota IPC failed: ' + live.error);
    if ((live.accounts || []).length < 2) problem('expected 2 accounts, got ' + (live.accounts || []).length);
    for (const acc of live.accounts || []) {
        if (!acc.ok) problem('account unreadable: ' + acc.email + ' (' + acc.status + ')');
        if (!acc.tier) problem('no tier for ' + acc.email);
        if (!acc.models) problem('no models for ' + acc.email);
        const g = Object.values(acc.groups || {});
        if (g.length !== 1) problem(acc.email + ' should report one shared Gemini group, got ' + g.length);
        if (g.length === 1 && g[0].window !== 'weekly') problem(acc.email + ' limiting window should be weekly, got ' + g[0].window);
    }
    if (live.blocked) problem('unexpected blocked verdict while accounts still have quota');

    /* 2 — open the view, wait for the strip */
    await js("(function(){ if(typeof window.showView==='function') window.showView('antigravity'); return 'ok';})()");
    await waitFor("!!document.getElementById('ag-quota-bar')", 20000, 'quota strip');
    await waitFor("document.querySelectorAll('.ag-quota-row').length > 0", 40000, 'quota rows');
    await waitFor("document.querySelectorAll('.ag-quota-chip').length > 0", 20000, 'model chips');
    const dom = JSON.parse(await js(DOM_READER));
    note('quota DOM', JSON.stringify(dom));

    if (dom.blocks.length !== (live.accounts || []).length) problem('rendered blocks ' + dom.blocks.length + ' != accounts ' + (live.accounts || []).length);
    if (!dom.autoToggle) problem('Auto-switch toggle missing');
    if (!/accounts/.test(dom.summary)) problem('summary does not mention accounts: ' + dom.summary);
    if (dom.bannerVisible) problem('banner visible without an exhausted quota');

    for (const block of dom.blocks) {
        const liveAcc = (live.accounts || []).find(a => a.email === block.email) || {};
        if (!block.groups.length) problem(block.email + ' has no group row');
        const names = block.groups.map(g => g.name);
        if (new Set(names).size !== names.length) problem(block.email + ' repeats a group name: ' + names.join('|'));
        const chips = block.groups.reduce((n, g) => n + g.chips.length, 0);
        if (chips !== liveAcc.models) problem(block.email + ' shows ' + chips + ' model chips for ' + liveAcc.models + ' models');
        if (!block.tier) problem(block.email + ' is missing the tier chip');
        if (!block.sharedNote) problem(block.email + ' is missing the shared-budget note');
        for (const g of block.groups) {
            if (!g.sub) problem(block.email + ' group "' + g.name + '" has no weekly/5h detail line');
        }
    }
    const cooled = dom.blocks.reduce((n, b) => n + b.groups.reduce((m, g) => m + g.chips.filter(c => c.tone === 'cooled').length, 0), 0);
    note('cooled chips', String(cooled));
    if (cooled && !/out of quota/.test(dom.summary)) problem('summary omits the cooled models: ' + dom.summary);

    await shot('01-quota', 1440, 1100);
    await shot('02-quota-groups', 1440, 1100, 470);
    await shot('03-quota', 768, 1100);
    await shot('04-quota', 375, 900);
    await shot('04b-quota-chips', 375, 900, 760);

    /* 3 — exhausted state: repaint with an all-empty payload (same shape as the engine) */
    const fake = JSON.parse(await js(`(function(){
        var q=JSON.parse(${JSON.stringify(JSON.stringify(live))});
        var now=Date.now(), reset=new Date(now+6*24*3600*1000).toISOString();
        var accounts=(q.accounts||[]).map(function(a,i){return {
            email:a.email,file:'antigravity-'+a.email+'.json',ok:true,forbidden:false,tier:a.tier||'FREE',
            overallPercent:0,usableModels:0,exhausted:true,paused:i===0,pauseUntil:reset,pauseModel:'gemini-3-flash',
            status:i===0?'paused':'ready',
            models:[{id:'gemini-3-flash',name:'Gemini 3 Flash',percent:0,percentExact:0,resetAt:reset,family:'gemini',groupName:'Gemini Models',window:'weekly',shared:true},
                    {id:'gemini-3.5-flash-lite',name:'Gemini 3.5 Flash Lite',percent:0,percentExact:0,resetAt:reset,family:'gemini',groupName:'Gemini Models',window:'weekly',shared:true}]
        };});
        return JSON.stringify({ok:true,fetchedAt:now,cached:false,autoSwitch:true,activeEmail:q.accounts[0].email,
            preferredEmail:'',accounts:accounts,models:[{id:'gemini-3-flash',name:'Gemini 3 Flash',best:0,bestEmail:'',accounts:{}}],
            blocked:{code:'AG_NO_ACCOUNT',model:'gemini-3-flash',resetAt:reset,
                message:'No other Antigravity account has quota left for gemini-3-flash — all '+accounts.length+' connected accounts are used up. Quota resets in 6d 0h. Add another Google account in Connect Accounts, or wait for the reset.'}});})()`));
    await js(`window.AntigravityUI.paintQuota(${JSON.stringify(fake)})`);
    await sleep(400);
    const exhaustedDom = JSON.parse(await js(`(function(){
        var banner=document.getElementById('ag-quota-banner');
        return JSON.stringify({
            bannerVisible:!!banner.offsetParent,
            bannerText:(banner.textContent||'').trim(),
            badges:Array.prototype.map.call(document.querySelectorAll('[id^="ag-quota-"] .sa-badge'),function(b){return b.textContent.trim();}),
            chipStates:Array.prototype.map.call(document.querySelectorAll('.ag-quota-chip-state'),function(c){return c.textContent.trim();}),
            summary:(document.getElementById('ag-quota-summary')||{}).textContent||''
        });})()`));
    note('exhausted DOM', JSON.stringify(exhaustedDom));
    if (!exhaustedDom.bannerVisible) problem('no-account banner did not render');
    if (!/No other Antigravity account has quota left/.test(exhaustedDom.bannerText)) problem('banner text wrong: ' + exhaustedDom.bannerText);
    if (exhaustedDom.badges.indexOf('No quota left') < 0) problem('missing "No quota left" chip; badges=' + exhaustedDom.badges.join('|'));
    if (!exhaustedDom.badges.some(b => /^Paused/.test(b))) problem('missing Paused chip');
    if (exhaustedDom.chipStates.indexOf('no quota left') < 0) problem('model chips do not report "no quota left": ' + exhaustedDom.chipStates.join('|'));
    await shot('05-quota-exhausted', 1440, 1100);
    await shot('06-quota-exhausted', 375, 900);

    /* 4 — restore the live strip so the run ends on real data */
    await js("window.AntigravityUI.loadQuota(false)");
    await sleep(1500);
    await shot('07-quota-restored', 1440, 1100);

    const evidence = {
        at: new Date().toISOString(),
        electron: app.getVersion(),
        live,
        dom,
        cooledChips: cooled,
        exhaustedDom,
        problems,
        steps
    };
    fs.writeFileSync(path.join(OUT, 'probe.json'), JSON.stringify(evidence, null, 2));
    console.log('\n[quota57b] problems: ' + problems.length);
    if (problems.length) console.log(problems.join('\n'));
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
    app.exit(problems.length ? 1 : 0);
}

run().catch((err) => {
    console.error('[quota57b] FATAL', err && err.stack || err);
    try { fs.writeFileSync(path.join(OUT, 'probe.json'), JSON.stringify({ error: String(err && err.message || err), problems, steps }, null, 2)); } catch (_) {}
    app.exit(2);
});
