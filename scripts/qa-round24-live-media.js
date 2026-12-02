'use strict';
/**
 * ROUND 26 — live keyless provider smoke test (real HTTPS, no stubs, no keys,
 * no sign-in). Reports every provider honestly; warnings are never hidden.
 *   node scripts/qa-round24-live-media.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
process.env.VIDPULSE_STOCK_USERDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-r26-live-'));

const Keyless = require(path.join(ROOT, 'src', 'engine', 'keylessMediaEngine.js'));
const Web = require(path.join(ROOT, 'src', 'engine', 'webSearchEngine.js'));

const results = [];
async function probe(name, fn) {
    const started = Date.now();
    try {
        const value = await fn();
        const count = Array.isArray(value) ? value.length
            : (Array.isArray(value && value.items) ? value.items.length : 0);
        const sample = Array.isArray(value) ? value[0] : (value && value.items && value.items[0]);
        results.push({ provider: name + (value && value.degraded ? ' (fallback)' : ''),
            ok: count > 0, count, ms: Date.now() - started,
            warning: value && Array.isArray(value.warnings) && value.warnings.length ? value.warnings.join(' | ').slice(0, 180) : undefined,
            sample: sample ? String(sample.url || sample).slice(0, 120) : null });
    } catch (e) {
        results.push({ provider: name, ok: false, count: 0, ms: Date.now() - started, error: String(e.message || e).slice(0, 160) });
    }
}
const stock = (query, kind, providers) => Keyless.searchStock({ query, kind, count: 5, providers });

(async () => {
    await probe('Bing web images', async () => {
        const r = await Web.searchBingOnce('mountain landscape', 5);
        if (r.blocked) throw new Error(String(r.blocked));
        return r.items;
    });
    await probe('Google Images (Picker)', async () => {
        const r = await Keyless.searchWeb({ query: 'mountain landscape', prefs: { web: { bing: false, google: true } }, limit: 5 });
        if (!r.ok) throw new Error(r.error || (r.warnings || []).join('; '));
        return r.items;
    });
    await probe('Google Vids stock images', async () => {
        const r = await stock('mountain sunset', 'photo', ['gvids']);
        if (!r.ok) throw new Error((r.warnings || []).join('; ') || r.error);
        return r.items;
    });
    await probe('Google Vids stock videos', async () => {
        const r = await stock('mountain sunset', 'video', ['gvids']);
        if (!r.ok) throw new Error((r.warnings || []).join('; ') || r.error);
        return r.items;
    });
    await probe('Wikimedia Commons photos', async () => {
        const r = await stock('mountain landscape', 'photo', ['commons']);
        if (!r.ok) throw new Error((r.warnings || []).join('; ') || r.error);
        return r.items;
    });
    await probe('NASA photos', async () => {
        const r = await stock('moonrise', 'photo', ['nasa']);
        if (!r.ok) throw new Error((r.warnings || []).join('; ') || r.error);
        return r.items;
    });
    await probe('Wikimedia Commons videos', async () => {
        const r = await stock('nature flight', 'video', ['commons']);
        if (!r.ok) throw new Error((r.warnings || []).join('; ') || r.error);
        return r.items;
    });
    await probe('Archive.org videos', async () => {
        const r = await stock('nature drone', 'video', ['archive']);
        if (!r.ok) throw new Error((r.warnings || []).join('; ') || r.error);
        return r.items;
    });
    for (const r of results) console.log('LIVE ' + JSON.stringify(r));
    const ok = results.filter((r) => r.ok).length;
    console.log('SUMMARY live providers ok=' + ok + '/' + results.length);
    try { fs.rmSync(process.env.VIDPULSE_STOCK_USERDATA, { recursive: true, force: true }); } catch (e) {}
})();
