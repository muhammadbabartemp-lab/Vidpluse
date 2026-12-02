'use strict';
/**
 * ROUND 32 — one live downloaded asset from every media provider.
 *
 * Uses the shipped keyless backend with no stubs, no keys, no cookies and no
 * sign-in. Unlike the ROUND 29 harness, this proof also asserts that the
 * selected item actually came from the requested provider, so a silent
 * fallback cannot make a job look successful.
 *
 * Run: node scripts/qa-round32-one-from-all.js
 */
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const TMP_ROOT = path.join(ROOT, '.workbuddy-ai', 'tmp');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round32-one-from-all');
const FILES = path.join(OUT, 'files');
fs.mkdirSync(TMP_ROOT, { recursive: true });
fs.mkdirSync(FILES, { recursive: true });
const USERDATA = fs.mkdtempSync(path.join(TMP_ROOT, 'vp-round32-one-from-all-'));
process.env.VIDPULSE_STOCK_USERDATA = USERDATA;

const Keyless = require(path.join(ROOT, 'src', 'engine', 'keylessMediaEngine.js'));

const JOBS = [
    { id: 'web-bing', label: 'Web Images / Bing', mode: 'web', provider: 'bing', providerLabel: 'Bing', type: 'image', query: 'mountain landscape' },
    { id: 'web-google', label: 'Web Images / Google Images', mode: 'web', provider: 'google', providerLabel: 'Google Images', type: 'image', query: 'mountain landscape' },
    { id: 'photo-gvids', label: 'Stock Images / Google Vids', mode: 'stock', provider: 'gvids', providerLabel: 'Google Vids Stock', kind: 'photo', type: 'image', query: '16:9 mountain landscape wallpaper' },
    { id: 'photo-commons', label: 'Stock Images / Wikimedia Commons', mode: 'stock', provider: 'commons', providerLabel: 'Wikimedia Commons', kind: 'photo', type: 'image', query: 'mountain landscape' },
    { id: 'photo-nasa', label: 'Stock Images / NASA', mode: 'stock', provider: 'nasa', providerLabel: 'NASA', kind: 'photo', type: 'image', query: 'moonrise' },
    { id: 'video-gvids', label: 'HD Stock Videos / Google Vids', mode: 'stock', provider: 'gvids', providerLabel: 'Google Vids Stock', kind: 'video', type: 'video', query: 'nature drone' },
    { id: 'video-commons', label: 'HD Stock Videos / Wikimedia Commons', mode: 'stock', provider: 'commons', providerLabel: 'Wikimedia Commons', kind: 'video', type: 'video', query: 'nature drone' },
    { id: 'video-archive', label: 'HD Stock Videos / Archive.org', mode: 'stock', provider: 'archive', providerLabel: 'Archive.org', kind: 'video', type: 'video', query: 'nature drone' }
];

function sniff(buf, type) {
    const b = Buffer.isBuffer(buf) ? buf : Buffer.alloc(0);
    if (b.length >= 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
    if (b.length >= 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
    if (b.length >= 12 && b.toString('ascii', 0, 6) === 'GIF87a') return 'gif';
    if (b.length >= 12 && b.toString('ascii', 0, 6) === 'GIF89a') return 'gif';
    if (type === 'video') {
        if (b.length >= 12 && b.toString('ascii', 4, 8) === 'ftyp') return 'mp4';
        if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
        if (b.length >= 4 && b.toString('ascii', 0, 4) === 'OggS') return 'ogg';
    }
    return 'unknown';
}

function accepted(kind, format) {
    if (kind === 'video') return ['mp4', 'webm', 'ogg'].includes(format);
    return ['jpeg', 'png', 'webp', 'gif'].includes(format);
}

function providerMatches(job, item) {
    const actual = String((item && item.provider) || '');
    if (actual === job.providerLabel) return true;
    // Bing items coming through the safe proxy keep the publisher item label
    // only in sourceUrl; the engine itself still tags them "Bing".
    return job.provider === 'bing' && actual === 'Bing';
}

async function searchFor(job) {
    if (job.mode === 'web') {
        const web = {};
        web[job.provider] = true;
        web[job.provider === 'bing' ? 'google' : 'bing'] = false;
        return Keyless.searchWeb({ query: job.query, limit: 1, prefs: { web } });
    }
    return Keyless.searchStock({ query: job.query, kind: job.kind, count: 1, providers: [job.provider] });
}

async function runJob(job) {
    const started = Date.now();
    const record = Object.assign({}, job, {
        startedAt: new Date().toISOString(), downloads: [], warnings: [], ok: false
    });
    const dir = path.join(USERDATA, 'temp', job.id);
    const copyDir = path.join(FILES, job.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(copyDir, { recursive: true });
    try {
        const search = await searchFor(job);
        record.search = {
            ok: !!search.ok,
            cached: !!search.cached,
            count: Array.isArray(search.items) ? search.items.length : 0,
            providers: search.providers || [],
            provider: search.provider || '',
            error: search.error || '',
            warnings: search.warnings || []
        };
        if (search.warnings && search.warnings.length) record.warnings = record.warnings.concat(search.warnings);
        if (!search.ok || !Array.isArray(search.items) || search.items.length < 1) {
            throw new Error('search returned ' + record.search.count + '/1 items: ' +
                (search.error || (search.warnings || []).join('; ') || 'no results'));
        }
        if (search.cached) throw new Error('search result was cached, not a live provider response');
        const item = search.items[0];
        if (!providerMatches(job, item)) {
            throw new Error('provider mismatch: requested ' + job.providerLabel + ', got ' + String(item.provider || '(none)'));
        }
        const dest = path.join(dir, 'asset.bin');
        const result = await Keyless.download({
            url: item.url,
            dest,
            type: job.type,
            attribution: item.attribution || item.title || job.label,
            license: item.license || '',
            provider: item.provider || job.label
        });
        if (!result.ok) throw new Error('download failed: ' + result.error);
        const bytes = fs.readFileSync(dest);
        const format = sniff(bytes, job.type);
        if (!accepted(job.type, format)) throw new Error('downloaded unknown ' + job.type + ' bytes');
        const size = job.type === 'image' ? Keyless._parseImageSize(bytes) : null;
        const ext = format === 'jpeg' ? 'jpg' : format;
        const destCopy = path.join(copyDir, 'asset.' + ext);
        fs.copyFileSync(dest, destCopy);
        record.download = {
            url: String(item.url).slice(0, 300),
            sourceUrl: item.sourceUrl ? String(item.sourceUrl).slice(0, 300) : undefined,
            itemProvider: item.provider || '',
            expectedProvider: job.providerLabel,
            bytes: bytes.length,
            format,
            width: size ? size.width : undefined,
            height: size ? size.height : undefined,
            savedAs: path.relative(ROOT, destCopy).replace(/\\/g, '/')
        };
        record.ok = true;
    } catch (e) {
        record.error = String((e && e.message) || e).slice(0, 400);
    }
    record.ms = Date.now() - started;
    return record;
}

(async () => {
    const results = [];
    for (const job of JOBS) {
        const record = await runJob(job);
        results.push(record);
        console.log((record.ok ? 'PASS ' : 'FAIL ') + job.label + ' provider=' +
            (record.download ? record.download.itemProvider : '-') +
            ' bytes=' + (record.download ? record.download.bytes : 0) +
            ' ms=' + record.ms + (record.error ? ' error=' + record.error : ''));
        if (record.warnings.length) console.log('WARN ' + job.id + ': ' + record.warnings.join(' | ').slice(0, 300));
    }
    const passed = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);
    const evidence = {
        schemaVersion: 1,
        runAt: new Date().toISOString(),
        contract: 'one live keyless asset from each of 8 providers',
        expectedJobs: JOBS.length,
        passedJobs: passed.length,
        failedJobs: failed.length,
        allOk: failed.length === 0,
        providers: JOBS.map((j) => j.providerLabel),
        results
    };
    // A failed live run must never replace the canonical all-green evidence.
    const evidenceName = evidence.allOk
        ? 'evidence.json'
        : 'evidence-partial-' + Date.now() + '.json';
    fs.writeFileSync(path.join(OUT, evidenceName), JSON.stringify(evidence, null, 2) + '\n');
    console.log('EVIDENCE ' + path.join(OUT, evidenceName));
    console.log('SUMMARY round32 one-from-all jobs=' + evidence.passedJobs + '/' + evidence.expectedJobs +
        ' files=' + passed.length + '/' + JOBS.length);
    if (!evidence.allOk) {
        console.log('PARTIAL RUN: canonical evidence.json was left untouched.');
        process.exitCode = 1;
    }
})();
