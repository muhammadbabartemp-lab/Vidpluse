'use strict';
/**
 * ROUND 29 — real end-to-end media download proof.
 *
 * Uses the shipped keyless backend (no stubs, no keys, no cookies, no sign-in)
 * and downloads the exact counts requested by the user:
 *   Web Images    -> 4 Bing + 4 Google Images
 *   Stock Images  -> 4 Google Vids + 4 Wikimedia Commons + 4 NASA
 *   HD Stock Videos -> 2 Google Vids + 2 Wikimedia Commons + 2 Archive.org
 *
 * Run: node scripts/qa-round29-live-downloads.js
 */
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const TMP_ROOT = path.join(ROOT, '.workbuddy-ai', 'tmp');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round29-live-downloads');
const FILES = path.join(OUT, 'files');
fs.mkdirSync(TMP_ROOT, { recursive: true });
fs.mkdirSync(FILES, { recursive: true });
const USERDATA = fs.mkdtempSync(path.join(TMP_ROOT, 'vp-round29-downloads-'));
process.env.VIDPULSE_STOCK_USERDATA = USERDATA;

const Keyless = require(path.join(ROOT, 'src', 'engine', 'keylessMediaEngine.js'));

const ALL_JOBS = [
    { id: 'web-bing', label: 'Web Images / Bing', mode: 'web', provider: 'bing', type: 'image', count: 4, query: 'mountain landscape' },
    { id: 'web-google', label: 'Web Images / Google Images', mode: 'web', provider: 'google', type: 'image', count: 4, query: 'mountain landscape' },
    { id: 'photo-gvids', label: 'Stock Images / Google Vids', mode: 'stock', provider: 'gvids', kind: 'photo', type: 'image', count: 4, query: 'mountain sunset' },
    { id: 'photo-commons', label: 'Stock Images / Wikimedia Commons', mode: 'stock', provider: 'commons', kind: 'photo', type: 'image', count: 4, query: 'mountain landscape' },
    { id: 'photo-nasa', label: 'Stock Images / NASA', mode: 'stock', provider: 'nasa', kind: 'photo', type: 'image', count: 4, query: 'moonrise' },
    { id: 'video-gvids', label: 'HD Stock Videos / Google Vids', mode: 'stock', provider: 'gvids', kind: 'video', type: 'video', count: 2, query: 'nature drone' },
    { id: 'video-commons', label: 'HD Stock Videos / Wikimedia Commons', mode: 'stock', provider: 'commons', kind: 'video', type: 'video', count: 2, query: 'nature drone' },
    { id: 'video-archive', label: 'HD Stock Videos / Archive.org', mode: 'stock', provider: 'archive', kind: 'video', type: 'video', count: 2, query: 'nature drone' }
];
const ONLY = (process.env.VP_ROUND29_JOBS || '').split(',').map((s) => s.trim()).filter(Boolean);
const PLAN = ONLY.length ? ALL_JOBS.filter((job) => ONLY.includes(job.id)) : ALL_JOBS;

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

async function searchFor(job) {
    if (job.mode === 'web') {
        const web = {};
        web[job.provider] = true;
        web[job.provider === 'bing' ? 'google' : 'bing'] = false;
        return Keyless.searchWeb({ query: job.query, limit: job.count, prefs: { web } });
    }
    return Keyless.searchStock({ query: job.query, kind: job.kind, count: job.count, providers: [job.provider] });
}

async function runJob(job) {
    const started = Date.now();
    const record = Object.assign({}, job, { startedAt: new Date().toISOString(), downloads: [], warnings: [], ok: false });
    const dir = path.join(USERDATA, 'temp', job.id);
    const copyDir = path.join(FILES, job.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(copyDir, { recursive: true });
    try {
        const search = await searchFor(job);
        record.search = {
            ok: !!search.ok,
            count: Array.isArray(search.items) ? search.items.length : 0,
            providers: search.providers || [],
            error: search.error || '',
            warnings: search.warnings || []
        };
        if (search.warnings && search.warnings.length) record.warnings = record.warnings.concat(search.warnings);
        if (!search.ok || !Array.isArray(search.items) || search.items.length < job.count) {
            throw new Error('search returned ' + record.search.count + '/' + job.count + ' items: ' +
                (search.error || (search.warnings || []).join('; ') || 'no results'));
        }
        for (let i = 0; i < job.count; i++) {
            const item = search.items[i];
            const dest = path.join(dir, 'media-' + (i + 1) + '.bin');
            const result = await Keyless.download({
                url: item.url,
                dest,
                type: job.type,
                attribution: item.attribution || item.title || job.label,
                license: item.license || '',
                provider: item.provider || job.label
            });
            if (!result.ok) throw new Error('download ' + (i + 1) + ' failed: ' + result.error);
            const bytes = fs.readFileSync(dest);
            const format = sniff(bytes, job.type);
            if (!accepted(job.type, format)) throw new Error('download ' + (i + 1) + ' had unknown ' + job.type + ' bytes');
            const destCopy = path.join(copyDir, 'media-' + (i + 1) + '.' + (format === 'jpeg' ? 'jpg' : format));
            fs.copyFileSync(dest, destCopy);
            record.downloads.push({
                index: i + 1,
                url: String(item.url).slice(0, 300),
                sourceUrl: item.sourceUrl ? String(item.sourceUrl).slice(0, 300) : undefined,
                itemProvider: item.provider || '',
                declaredBytes: item.size || undefined,
                bytes: bytes.length,
                format,
                savedAs: path.relative(ROOT, destCopy).replace(/\\/g, '/')
            });
        }
        record.ok = record.downloads.length === job.count;
        if (!record.ok) throw new Error('saved ' + record.downloads.length + '/' + job.count + ' files');
    } catch (e) {
        record.error = String((e && e.message) || e).slice(0, 400);
    }
    record.ms = Date.now() - started;
    return record;
}

(async () => {
    const results = [];
    for (const job of PLAN) {
        const record = await runJob(job);
        results.push(record);
        console.log((record.ok ? 'PASS ' : 'FAIL ') + job.label + ' downloaded=' + record.downloads.length + '/' + job.count +
            ' ms=' + record.ms + (record.error ? ' error=' + record.error : ''));
        if (record.warnings.length) console.log('WARN ' + job.id + ': ' + record.warnings.join(' | ').slice(0, 300));
    }
    const expectedTotal = PLAN.reduce((n, j) => n + j.count, 0);
    const savedTotal = results.reduce((n, r) => n + r.downloads.length, 0);
    const failed = results.filter((r) => !r.ok);
    const evidence = {
        schemaVersion: 1,
        runAt: new Date().toISOString(),
        contract: 'bing4+google4 images; gvids4+commons4+nasa4 photos; gvids2+commons2+archive2 videos',
        expectedTotal,
        savedTotal,
        passedJobs: results.length - failed.length,
        totalJobs: results.length,
        allOk: failed.length === 0,
        results
    };
    // Only a full, all-green job plan may replace the canonical evidence.
    // A passing subset (VP_ROUND29_JOBS) is not the full contract and must
    // never overwrite evidence.json either.
    const fullPlan = PLAN.length === ALL_JOBS.length;
    const evidenceName = fullPlan && evidence.allOk
        ? 'evidence.json'
        : 'evidence-partial-' + Date.now() + '.json';
    fs.writeFileSync(path.join(OUT, evidenceName), JSON.stringify(evidence, null, 2) + '\n');
    console.log('EVIDENCE ' + path.join(OUT, evidenceName));
    console.log('SUMMARY round29 live downloads jobs=' + evidence.passedJobs + '/' + evidence.totalJobs +
        ' files=' + savedTotal + '/' + expectedTotal);
    if (!fullPlan || !evidence.allOk) {
        console.log('PARTIAL RUN (' + (fullPlan ? 'failed jobs' : 'subset run') +
            '): canonical evidence.json was left untouched.');
        process.exitCode = 1;
    }
})();
