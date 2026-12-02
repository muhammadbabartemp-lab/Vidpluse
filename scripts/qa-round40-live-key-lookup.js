'use strict';
/* ROUND 40 lead harness: save the real YouTube Data API key with Electron
 * safeStorage and prove a public channel lookup. The raw key is read only from
 * VIDPULSE_YT_DATA_API_KEY and is never printed, logged or written to evidence.
 */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round40-autopilot-e2e');
fs.mkdirSync(OUT, { recursive: true });

const KEY = (process.env.VIDPULSE_YT_DATA_API_KEY || '').trim();
const SOURCE = process.env.VIDPULSE_CHANNEL_URL || 'https://www.youtube.com/@afterthecrown-j6q';
if (!KEY) {
    console.error('FAIL missing-key-env — set VIDPULSE_YT_DATA_API_KEY for this harness');
    process.exit(2);
}

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}

app.whenReady().then(async () => {
    const started = Date.now();
    try {
        const store = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApiKey'));
        const api = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApi'));

        const saved = store.saveKey(KEY);
        check('key-saved', saved.configured === true, 'masked=' + saved.masked);
        check('key-masked-only', !!saved.masked && saved.masked.startsWith('****') && !JSON.stringify(saved).includes(KEY));

        const readBack = store.getKey();
        check('key-readable-in-main-process', readBack === KEY);
        const file = path.join(app.getPath('userData'), 'youtube-data-key.enc');
        const raw = fs.readFileSync(file);
        check('key-encrypted-at-rest', !raw.includes(Buffer.from(KEY)), 'bytes=' + raw.length);
        check('no-plaintext-key-file', !fs.existsSync(path.join(app.getPath('userData'), 'youtube-data-key.txt')));

        const normalized = api.normalizeSource(SOURCE);
        check('channel-source-normalized', normalized.type === 'handle' && normalized.value === '@afterthecrown-j6q',
            normalized.type + ':' + normalized.value);

        const test = await api.testKey(readBack);
        check('key-test-live', test.ok === true, 'status=' + test.status + (test.ok ? '' : ' error=' + test.error));

        const lookup = await api.lookupChannel(SOURCE, readBack);
        check('channel-lookup-live', lookup.ok === true,
            lookup.ok ? 'title=' + lookup.channel.title : 'code=' + lookup.code + ' error=' + lookup.error);
        check('lookup-returns-no-key', !JSON.stringify(lookup).includes(KEY));

        const evidence = {
            at: new Date().toISOString(),
            durationMs: Date.now() - started,
            keyStatus: { configured: saved.configured, masked: saved.masked },
            source: SOURCE,
            normalized,
            keyTest: { ok: test.ok, status: test.status, error: test.error || '' },
            channel: lookup.channel || null,
            lookup: { ok: lookup.ok, code: lookup.code || '' },
            checks: { pass, fail }
        };
        const evidenceFile = path.join(OUT, 'key-lookup-evidence.json');
        check('no-secret-in-evidence', !JSON.stringify(evidence).includes(KEY));
        evidence.checks = { pass, fail };
        fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + evidenceFile);
    } catch (err) {
        fail++;
        console.log('FAIL harness-exception — ' + String((err && err.message) || err).replace(KEY, '<redacted>'));
    }
    console.log('---');
    console.log('PASS ' + pass + '\nFAIL ' + fail);
    console.log('SUMMARY ROUND40 key/lookup pass=' + pass + ' fail=' + fail);
    app.quit();
    setTimeout(() => process.exit(fail ? 1 : 0), 200);
});
