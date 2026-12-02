/* ROUND 57b — live proof: the numbers are Google's, and the cascade survives
   a model that is genuinely out of quota. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const ROOT = path.resolve(__dirname, '..');
const Quota = require(path.join(ROOT, 'src/engine/antigravityQuota.js'));
const Manager = require(path.join(ROOT, 'src/engine/antigravityManager.js'));

const out = { at: new Date().toISOString(), accounts: [], cascade: [], cooldowns: {} };
const say = (s) => { console.log(s); };

(async () => {
    const matrix = await Quota.getMatrix({ force: true });
    say('=== ACCOUNTS ===');
    for (const acc of matrix.accounts) {
        const groups = new Map();
        for (const m of acc.models) {
            const key = m.groupName || m.family;
            if (!groups.has(key)) groups.set(key, { percentExact: m.percentExact, window: m.window, windows: m.windows, models: [] });
            const g = groups.get(key);
            if (m.percentExact < g.percentExact) { g.percentExact = m.percentExact; g.window = m.window; g.windows = m.windows; }
            g.models.push(m);
        }
        const row = {
            email: acc.email,
            tier: acc.tier,
            ok: acc.ok,
            usableModels: acc.usableModels,
            overall: acc.overallPercent,
            groups: []
        };
        say(`\n${acc.email}  tier=${acc.tier}  ok=${acc.ok}  avg=${acc.overallPercent}%  usable=${acc.usableModels}/${acc.models.length}`);
        for (const [name, g] of groups) {
            const w = g.windows && g.windows.weekly;
            const f = g.windows && g.windows.fiveHour;
            say(`  ${name.padEnd(22)} ${g.percentExact}%  (limiting ${g.window})  weekly=${w ? w.exact : '-'}${w && w.resetAt ? ' reset ' + w.resetAt : ''}  5h=${f ? f.exact : '-'}  models=${g.models.length}`);
            row.groups.push({
                name, percentExact: g.percentExact, window: g.window,
                weekly: w ? { exact: w.exact, resetAt: w.resetAt } : null,
                fiveHour: f ? f.exact : null,
                models: g.models.map(m => ({ id: m.id, cooling: m.cooling || '', percent: m.percentExact }))
            });
        }
        out.accounts.push(row);
    }

    const ranked = Quota.rankCandidates(matrix, await Manager.fetchModelIds().catch(() => []), {});
    say('\n=== CANDIDATE ORDER (proxy-advertised ∩ Google-available) ===');
    say('  ' + ranked.ranked.join('  >  '));
    say('  cooling: ' + (ranked.cooling.map(c => c.id + '(' + c.reason + ')').join(', ') || 'none'));
    out.ranked = ranked;

    // 1. A model Google says is out of quota: the run must still answer, on another model.
    say('\n=== CASCADE: request the exhausted image model ===');
    const t0 = Date.now();
    try {
        const r = await Manager.chatCompletion({
            messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
            model: 'gemini-3.1-flash-image',
            temperature: 0,
            max_tokens: 8
        });
        say(`  answered by ${r.model} in ${Date.now() - t0}ms: ${JSON.stringify(String(r.content || '').trim().slice(0, 40))}`);
        out.cascade.push({ asked: 'gemini-3.1-flash-image', servedBy: r.model, ms: Date.now() - t0, ok: true });
    } catch (err) {
        say(`  FAILED after ${Date.now() - t0}ms: ${err.code} ${err.message}`);
        out.cascade.push({ asked: 'gemini-3.1-flash-image', ok: false, code: err.code, message: err.message, ms: Date.now() - t0 });
    }

    // 2. The plain path: the primary model on its own.
    say('\n=== CASCADE: request gemini-3-flash ===');
    const t1 = Date.now();
    try {
        const r = await Manager.chatCompletion({
            messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
            model: 'gemini-3-flash',
            temperature: 0,
            max_tokens: 8
        });
        say(`  answered by ${r.model} in ${Date.now() - t1}ms: ${JSON.stringify(String(r.content || '').trim().slice(0, 40))}`);
        out.cascade.push({ asked: 'gemini-3-flash', servedBy: r.model, ms: Date.now() - t1, ok: true });
    } catch (err) {
        say(`  FAILED after ${Date.now() - t1}ms: ${err.code} ${err.message}`);
        out.cascade.push({ asked: 'gemini-3-flash', ok: false, code: err.code, message: err.message, ms: Date.now() - t1 });
    }

    out.cooldowns = Quota.getCooldowns();
    say('\n=== COOLDOWNS (learned from provider answers) ===');
    const keys = Object.keys(out.cooldowns);
    if (!keys.length) say('  none');
    for (const k of keys) {
        const c = out.cooldowns[k];
        say(`  ${k}  reason=${c.reason}  until=${new Date(c.until).toISOString()}  (${((c.until - Date.now()) / 3600000).toFixed(1)}h)`);
    }

    const overview = await Manager.getQuotaOverview({});
    out.blocked = overview.blocked;
    say('\n=== QUOTA VERDICT (default model) ===');
    say('  ' + (overview.blocked ? overview.blocked.message : 'no block: at least one account can serve it'));

    const outDir = path.join(ROOT, 'screenshots', 'after', 'round57b-quota');
    fs.mkdirSync(outDir, { recursive: true });   // audit fix: mkdir BEFORE the write, and write once
    fs.writeFileSync(path.join(outDir, 'live.json'), JSON.stringify(out, null, 2));
    say('\nsaved screenshots/after/round57b-quota/live.json');
})();
