'use strict';
/**
 * ROUND 26 — keyless visual media regression harness.
 *   node scripts/test-stock-media.js
 *
 * No real network: global.fetch and the Bing scraper are stubbed. Proves the
 * full path: provider preferences -> parallel web search (Bing / Google Images)
 * -> per-source stock providers (Google Vids / Commons / NASA / Archive) ->
 * scene assets -> download, plus removal of the Settings API-key UI/IPC.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-keyless-media-'));
process.env.VIDPULSE_STOCK_USERDATA = TMP;

let failures = 0;
let passed = 0;
const calls = [];
function pass(name) { passed++; console.log('PASS ' + name); }
function fail(name, err) { failures++; console.log('FAIL ' + name + ': ' + String(err && err.message || err).split('\n')[0]); }
async function test(name, fn) { try { await fn(); pass(name); } catch (e) { fail(name, e); } }
function finish() {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    console.log('SUMMARY keyless-media pass=' + passed + ' fail=' + failures);
    if (failures) process.exitCode = 1;
}

const Web = require(path.join(ROOT, 'src', 'engine', 'webSearchEngine.js'));
let bingResult = { items: [], blocked: false };
Web.searchBingOnce = async (query) => { calls.push('bing:' + query); return bingResult; };

let fetchHandler = async () => { throw new Error('Unexpected fetch call'); };
global.fetch = async (url, options) => {
    calls.push('fetch:' + String(url).slice(0, 110));
    return fetchHandler(String(url), options || {});
};
function response(url, body, status = 200) {
    const isString = typeof body === 'string';
    return {
        ok: status >= 200 && status < 300, status, url,
        text: async () => (isString ? body : JSON.stringify(body)),
        json: async () => (isString ? JSON.parse(body) : body),
        arrayBuffer: async () => (Buffer.isBuffer(body) ? body : Buffer.from(isString ? body : JSON.stringify(body)))
    };
}
const pickerDown = (url) => response(url, 'picker unavailable', 503);
/** Fake image bytes with a valid PNG signature and a frame-sized IHDR. */
function imageBytes(width = 1280, height = 720) {
    const b = Buffer.alloc(4096, 7);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
    b.writeUInt32BE(width, 16);
    b.writeUInt32BE(height, 20);
    return b;
}

const Keyless = require(path.join(ROOT, 'src', 'engine', 'keylessMediaEngine.js'));
const Gvids = require(path.join(ROOT, 'src', 'engine', 'gvidsStockEngine.js'));
const Facade = require(path.join(ROOT, 'src', 'engine', 'stockMediaEngine.js'));

const GOOGLE_HTML = '<html><body>' +
    '<script>["ou","https://encrypted-tbn0.gstatic.com/images?q=tbn:AAA%3D",300,200]</script>' +
    '<script>"ou":"https://encrypted-tbn0.gstatic.com/images?q=tbn:BBB%3D"</script>' +
    '</body></html>';
const COMMONS_PHOTO = {
    query: { pages: { '101': { pageid: 101, title: 'File:Mountain landscape.jpg',
        imageinfo: [{ thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/mountain.jpg/1280px-mountain.jpg',
            thumbwidth: 1280, thumbheight: 720 }] } } }
};
const COMMONS_VIDEO = {
    query: { pages: { '202': { pageid: 202, title: 'File:Nature flight.webm',
        imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/v/v1/nature.webm',
            width: 1920, height: 1080, mime: 'video/webm' }] } } }
};
// One real Picker item node in the shape used by videosprint-final-stage-v1-main.
const GVIDS_REPLY = ")]}'" + JSON.stringify([[
    [['id', 'id-gvids-1'], 'Mountain sunset', 'image/jpeg', [2048, 2048], null, null,
        [['https://lh3.googleusercontent.com/photo.jpg', 720, 1280]]
]]]);

(async () => {
    await test('facade has no key APIs', () => {
        assert.strictEqual(typeof Facade.getKeyStatus, 'undefined');
        assert.strictEqual(typeof Facade.saveKeys, 'undefined');
        assert.strictEqual(typeof Facade.search, 'function');
        assert.strictEqual(typeof Facade.fetchSceneAssets, 'function');
        assert.strictEqual(typeof Facade.getProviderPrefs, 'function');
    });

    await test('defaults: every visual source has keyless providers on', () => {
        const prefs = Keyless.getProviderPrefs();
        assert.deepStrictEqual(prefs.web, { bing: true, google: true });
        assert.deepStrictEqual(prefs.stock_images, { gvids: true, commons: true, nasa: true });
        assert.deepStrictEqual(prefs.stock_videos, { gvids: true, commons: true, archive: true });
    });

    await test('all provider groups persist independently', () => {
        Keyless.saveProviderPrefs({
            web: { bing: true, google: true },
            stock_images: { gvids: false, commons: true, nasa: false },
            stock_videos: { gvids: true, commons: false, archive: true }
        });
        const prefs = Keyless.getProviderPrefs();
        assert.deepStrictEqual(prefs.stock_images, { gvids: false, commons: true, nasa: false });
        assert.deepStrictEqual(prefs.stock_videos, { gvids: true, commons: false, archive: true });
        Keyless.saveProviderPrefs({ web: { bing: false, google: false } });
        assert.deepStrictEqual(Keyless.getProviderPrefs().web, { bing: false, google: false });
    });

    await test('legacy bing-only preference file is migrated, not destroyed', () => {
        fs.writeFileSync(path.join(TMP, 'visual-provider-prefs.json'),
            JSON.stringify({ schemaVersion: 1, bing: true, google: false }));
        const prefs = Keyless.getProviderPrefs();
        assert.deepStrictEqual(prefs.web, { bing: true, google: false });
        assert.strictEqual(prefs.stock_images.gvids, true);
    });

    await test('both-off web search fails visibly without network calls', async () => {
        const before = calls.length;
        const result = await Keyless.searchWeb({ query: 'city lights', prefs: { web: { bing: false, google: false } } });
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, 'no-web-provider');
        assert.match(result.error, /No web image provider/);
        assert.strictEqual(calls.length, before);
    });

    await test('Bing and Google Images run in parallel when both enabled', async () => {
        bingResult = { blocked: false, items: [{
            url: 'https://encrypted-tbn0.gstatic.com/images?q=tbn=BING1',
            thumb: 'https://encrypted-tbn0.gstatic.com/images?q=tbn=BING1',
            type: 'image', width: 800, height: 600, title: 'city lights at night',
            domain: 'bing', provider: 'Bing'
        }] };
        fetchHandler = async (url) => url.includes('docs.google.com/picker') ? pickerDown(url)
            : response(url, GOOGLE_HTML);
        const result = await Keyless.searchWeb({ query: 'city lights', prefs: { web: { bing: true, google: true } }, limit: 10 });
        assert.strictEqual(result.ok, true);
        assert.deepStrictEqual(result.providers.sort(), ['bing', 'google']);
        assert.ok(calls.some((c) => c.startsWith('bing:')));
        assert.ok(calls.some((c) => c.includes('google.com/search')));
        assert.ok(result.items.length >= 2);
    });

    await test('Bing downloads use the allow-listed Bing proxy and keep sourceUrl', async () => {
        bingResult = { blocked: false, items: [{
            url: 'https://some.publisher.example/photo.jpg',
            thumb: 'https://ts2.mm.bing.net/th?id=ABC&amp;pid=15.1',
            type: 'image', title: 'proxy test', provider: 'Bing'
        }] };
        fetchHandler = async (url) => response(url, GOOGLE_HTML);
        const result = await Keyless.searchWeb({ query: 'proxy test', prefs: { web: { bing: true, google: false } }, limit: 1 });
        assert.strictEqual(result.ok, true);
        assert.match(result.items[0].url, /^https:\/\/ts2\.mm\.bing\.net\//);
        assert.match(result.items[0].url, /w=1200&h=800/);
        assert.strictEqual(result.items[0].sourceUrl, 'https://some.publisher.example/photo.jpg');
        assert.ok(Keyless.checkUrl(result.items[0].url));
    });

    await test('Google Images Picker returns real 16:9 results', async () => {
        fetchHandler = async (url) => response(url, GVIDS_REPLY);
        const result = await Keyless.searchWeb({ query: 'mountain sunset', prefs: { web: { bing: false, google: true } }, limit: 5 });
        assert.strictEqual(result.ok, true);
        assert.deepStrictEqual(result.providers, ['google']);
        assert.ok(result.items.some(i => /googleusercontent\.com/.test(i.url)));
        assert.ok(result.items.every(i => i.provider === 'Google Images'));
    });

    await test('Picker video guarantee ignores encrypted-tbn thumbnails', async () => {
        const src = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'gvidsStockEngine.js'), 'utf8');
        assert.match(src, /!u\.includes\('encrypted-tbn'\) && is169\(w, h, 0\.06\)/);
        const videoUrl = 'https://redirector.googlevideo.com/videoplayback?id=clip1';
        const reply = (id, sizeUrl) => ")]}'" + JSON.stringify([[
            [['id', id], id, 'video/mp4', [2048, 2048], null, null,
                [[sizeUrl, 720, 1280]], videoUrl]
        ]]);
        // The only 16:9 tuple is an encrypted-tbn thumbnail, which pickUrl()
        // excludes. The playable videoplayback URL was never 16:9-validated.
        fetchHandler = async () => response('https://docs.google.com/picker',
            reply('thumb-only', 'https://encrypted-tbn0.gstatic.com/images?q=tbn:VIDEO169'));
        const thumbOnly = await Gvids.search('drone', 'videos', 5, '16:9');
        assert.strictEqual(thumbOnly.ok, true);
        assert.strictEqual(thumbOnly.items.length, 1);
        assert.match(thumbOnly.items[0].url, /\/videoplayback/);
        assert.strictEqual(thumbOnly.items[0].aspect_ratio_guaranteed, false,
            'an encrypted-tbn thumbnail must not prove a 16:9 video frame');

        // A genuine non-thumbnail 16:9 size tuple still earns the guarantee.
        fetchHandler = async () => response('https://docs.google.com/picker',
            reply('real-frame', 'https://lh3.googleusercontent.com/frame16x9.jpg'));
        const realFrame = await Gvids.search('drone', 'videos', 5, '16:9');
        assert.strictEqual(realFrame.ok, true);
        assert.strictEqual(realFrame.items.length, 1);
        assert.strictEqual(realFrame.items[0].aspect_ratio_guaranteed, true);

        // A 9:16 request must never inherit the 16:9 guarantee either.
        fetchHandler = async () => response('https://docs.google.com/picker',
            reply('real-frame', 'https://lh3.googleusercontent.com/frame16x9.jpg'));
        const vertical = await Gvids.search('drone', 'videos', 5, '9:16');
        assert.strictEqual(vertical.ok, true);
        assert.strictEqual(vertical.items[0].aspect_ratio_guaranteed, false);
    });

    await test('Google HTML fallback works when Picker is unavailable', async () => {
        fetchHandler = async (url) => url.includes('docs.google.com/picker') ? pickerDown(url)
            : response(url, GOOGLE_HTML);
        const result = await Keyless.searchWeb({ query: 'clouds', prefs: { web: { bing: false, google: true } }, limit: 5 });
        assert.strictEqual(result.ok, true);
        assert.deepStrictEqual(result.providers, ['google']);
    });

    await test('Google anti-bot page becomes a warning, not fake results', async () => {
        fetchHandler = async (url) => url.includes('docs.google.com/picker') ? pickerDown(url)
            : response(url, '<html><body>enablejs</body></html>');
        const result = await Keyless.searchWeb({ query: 'blocked', prefs: { web: { bing: false, google: true } } });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.degraded, true);
        assert.ok((result.warnings || []).some((w) => /Google Images/.test(w)));
        assert.ok((result.warnings || []).some((w) => /stock photos/.test(w)));
    });

    await test('failed web providers degrade to keyless stock with a warning', async () => {
        bingResult = { items: [], blocked: false };
        fetchHandler = async (url) => {
            if (url.includes('google.com') || url.includes('bing')) return response(url, '<html>enablejs</html>');
            return response(url, COMMONS_PHOTO);
        };
        const result = await Keyless.searchWeb({ query: 'mountain landscape', prefs: { web: { bing: true, google: true } }, limit: 5 });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.degraded, true);
        assert.ok((result.warnings || []).some((w) => /stock photos/.test(w)));
        assert.ok(result.items[0].url.startsWith('https://upload.wikimedia.org/'));
    });

    await test('stock photos use Google Vids when selected', async () => {
        fetchHandler = async (url) => response(url, GVIDS_REPLY);
        const result = await Keyless.searchStock({ query: 'mountain sunset', kind: 'photo', count: 3,
            providers: ['gvids'] });
        assert.strictEqual(result.ok, true);
        assert.deepStrictEqual(result.providers, ['gvids']);
        assert.match(result.items[0].url, /^https:\/\/lh3\.googleusercontent\.com\//);
    });

    await test('stock photos use Wikimedia Commons and cache the result', async () => {
        fetchHandler = async (url) => url.includes('docs.google.com/picker') ? pickerDown(url)
            : response(url, COMMONS_PHOTO);
        const opts = { query: 'mountain landscape', kind: 'photo', count: 3, providers: ['commons'] };
        const first = await Keyless.searchStock(opts);
        assert.strictEqual(first.ok, true);
        assert.deepStrictEqual(first.providers, ['commons']);
        assert.match(first.items[0].url, /^https:\/\/upload\.wikimedia\.org\//);
        const before = calls.length;
        const second = await Keyless.searchStock(opts);
        assert.strictEqual(second.cached, true);
        assert.strictEqual(calls.length, before);
    });

    await test('Commons API gateway returns a downloadable 960px photo', async () => {
        const gateway = { pages: [{ id: 11, key: 'File:Gateway_Photo.jpg', title: 'File:Gateway Photo.jpg',
            thumbnail: { mimetype: 'image/jpeg', width: 60, height: 40,
                url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a9/Gateway_Photo.jpg/60px-Gateway_Photo.jpg?utm=1' } }] };
        fetchHandler = async (url) => response(url, gateway);
        const result = await Keyless.searchStock({ query: 'gateway photo', kind: 'photo', count: 1, providers: ['commons'] });
        assert.strictEqual(result.ok, true);
        assert.match(result.items[0].url, /\/960px-Gateway_Photo\.jpg$/);
        assert.strictEqual(result.items[0].provider, 'Wikimedia Commons');
    });

    await test('Commons API gateway returns a playable 480p transcode', async () => {
        const gateway = { pages: [{ id: 12, key: 'File:Gateway_Clip.webm', title: 'File:Gateway Clip.webm',
            thumbnail: { mimetype: 'video/webm', width: 60, height: 34,
                url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a9/Gateway_Clip.webm/60px-Gateway_Clip.webm.jpg' } }] };
        fetchHandler = async (url) => response(url, gateway);
        const result = await Keyless.searchStock({ query: 'gateway clip', kind: 'video', count: 1, providers: ['commons'] });
        assert.strictEqual(result.ok, true);
        assert.match(result.items[0].url,
            /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/transcoded\/a\/a9\/Gateway_Clip\.webm\/Gateway_Clip\.webm\.480p\.vp9\.webm$/);
        assert.strictEqual(result.items[0].type, 'video');
    });

    await test('Commons fallback index provides verified CDN files with a warning', async () => {
        const photos = Keyless._commonsFallbackItems('rate limited', 'photo', 4);
        const videos = Keyless._commonsFallbackItems('rate limited', 'video', 2);
        assert.strictEqual(photos.length, 4);
        assert.strictEqual(videos.length, 2);
        assert.ok(photos.every((i) => /^https:\/\/thumb\.wikimedia\.org\//.test(i.url)));
        assert.ok(videos.every((i) => /^https:\/\/upload\.wikimedia\.org\//.test(i.url)));
        assert.ok((photos.warnings || []).join(' ').includes('bundled verified Commons index'));
    });

    await test('Commons fallback normalizes URLs and honours strict 16:9', () => {
        const src = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'keylessMediaEngine.js'), 'utf8');
        assert.match(src, /function commonsFallbackItems\(query, kind, limit, aspectRatio\)/);
        assert.match(src, /const url = checkUrl\(entry\.url\);\s*\n\s*if \(!url\) return null;/);
        assert.match(src, /thumbnail: checkUrl\(entry\.thumbnail \|\| entry\.url\) \|\| url/);
        assert.match(src, /if \(strict && !ratioMatches\(entry\.width, entry\.height, '16:9'\)\) return null;/);
        assert.match(src, /commonsFallbackItems\(query, kind, limit, aspectRatio\);/);
        assert.match(src, /commons: \(query, kind, count, aspectRatio\) => commonsSearch\(/);
        const strict = Keyless._commonsFallbackItems('rate limited', 'photo', 4, '16:9');
        assert.strictEqual(strict.length, 4);
        assert.ok(strict.every((i) => Keyless._ratioMatches(i.width, i.height, '16:9')));
        assert.ok(strict.every((i) => Keyless.checkUrl(i.url)));
    });

    await test('a 429 from a provider retries instead of failing immediately', async () => {
        let attempts = 0;
        fetchHandler = async (url) => {
            attempts++;
            return attempts === 1 ? response(url, 'rate limited', 429) : response(url, COMMONS_PHOTO);
        };
        const result = await Keyless.searchStock({ query: 'retry proof', kind: 'photo', count: 1, providers: ['commons'] });
        assert.strictEqual(result.ok, true);
        assert.ok(attempts >= 2, 'expected at least one retry');
    });

    await test('stock photos fall back to NASA keyless API', async () => {
        const nasaUrl = 'https://images-assets.nasa.gov/image/PIA123/PIA123~orig.jpg';
        fetchHandler = async (url) => {
            if (url.includes('commons.wikimedia.org')) return response(url, { query: { pages: {} } });
            return response(url, { collection: { items: [{ data: [{ nasa_id: 'PIA123', title: 'Moonrise' }],
                links: [{ href: nasaUrl }] }] } });
        };
        const result = await Keyless.searchStock({ query: 'moonrise', kind: 'photo', count: 2, providers: ['nasa'] });
        assert.strictEqual(result.ok, true);
        assert.deepStrictEqual(result.providers, ['nasa']);
        assert.strictEqual(result.items[0].url, nasaUrl);
    });

    await test('disabled providers are never called', async () => {
        const before = calls.length;
        fetchHandler = async () => response('https://unused', COMMONS_PHOTO);
        const result = await Keyless.searchStock({ query: 'unused provider', kind: 'photo', count: 2,
            providers: ['gvids', 'nasa'] });
        assert.strictEqual(result.ok, false);
        assert.ok(!calls.slice(before).some(c => c.includes('commons.wikimedia.org')));
    });

    await test('stock videos use Wikimedia Commons', async () => {
        fetchHandler = async (url) => response(url, COMMONS_VIDEO);
        const result = await Facade.search({ query: 'nature flight', kind: 'video', count: 2, providers: ['commons'] });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.items[0].type, 'video');
        assert.match(result.items[0].url, /\.webm$/);
    });

    await test('Archive filters unreachable mirrors with a ranged probe', async () => {
        fetchHandler = async (url) => {
            if (url.includes('advancedsearch')) return response(url,
                { response: { docs: [{ identifier: 'good-id', title: 'Good clip' }, { identifier: 'bad-id', title: 'Bad clip' }] } });
            if (url.includes('metadata/good-id')) return response(url,
                { files: [{ name: 'big.mp4', size: 90000000 }, { name: 'good.mp4', size: 50000 }] });
            if (url.includes('metadata/bad-id')) return response(url,
                { files: [{ name: 'bad.mp4', size: 50000 }] });
            if (url.includes('download/good-id')) return response(url, Buffer.alloc(1024, 3));
            return response(url, 'blocked', 403);
        };
        const result = await Keyless.searchStock({ query: 'archive reachability', kind: 'video', count: 1, providers: ['archive'] });
        assert.strictEqual(result.ok, true);
        assert.match(result.items[0].url, /good-id\/good\.mp4/);
        assert.strictEqual(result.items[0].size, 50000);
    });

    await test('scene assets carry keyless URLs and search terms', async () => {
        fetchHandler = async (url) => url.includes('docs.google.com/picker') ? pickerDown(url)
            : response(url, COMMONS_PHOTO);
        const result = await Facade.fetchSceneAssets({
            scenes: [{ scene_number: 1, type: 'image', search_terms: ['mountain landscape'] }], topic: 'nature',
            providers: ['commons']
        });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.assets.length, 1);
        assert.match(result.assets[0].url, /^https:\/\//);
        assert.deepStrictEqual(result.assets[0].search_terms, ['mountain landscape']);
    });

    await test('download writes only into app-owned folders with attribution', async () => {
        const dest = path.join(TMP, 'temp', 'keyless-image.jpg');
        const url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/mountain.jpg/1280px-mountain.jpg';
        fetchHandler = async () => response(url, imageBytes());
        const result = await Facade.download({ url, dest, type: 'image',
            attribution: 'Mountain landscape', provider: 'Wikimedia Commons' });
        assert.strictEqual(result.ok, true);
        assert.ok(fs.existsSync(dest));
        assert.ok(fs.existsSync(path.join(path.dirname(dest), 'attribution.json')));
    });

    await test('image download retries HTTP 429 with bounded backoff', async () => {
        const dest = path.join(TMP, 'temp', 'retry-429.jpg');
        const url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/mountain.jpg/1280px-mountain.jpg';
        let attempts = 0;
        const fetched = [];
        fetchHandler = async (u) => {
            attempts++;
            fetched.push(u);
            return attempts === 1 ? response(u, 'rate limited', 429) : response(u, imageBytes());
        };
        const result = await Facade.download({ url, dest, type: 'image', provider: 'Wikimedia Commons' });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(attempts, 2);
        assert.match(fetched[0], /^https:\/\/upload\.wikimedia\.org\//);
        assert.match(fetched[1], /^https:\/\/thumb\.wikimedia\.org\//);
        assert.ok(fs.existsSync(dest));
    });

    await test('download rejects an HTML/text body declared as an image', async () => {
        const dest = path.join(TMP, 'temp', 'text-as-image.jpg');
        const url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/mountain.jpg/1280px-mountain.jpg';
        fetchHandler = async () => response(url, '<html><body>not an image ' + 'x'.repeat(4096) + '</body></html>');
        const result = await Facade.download({ url, dest, type: 'image' });
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, 'wrong-media-type');
        assert.match(result.error, /not a valid image/);
        assert.strictEqual(fs.existsSync(dest), false);
    });

    await test('download leaves type-less behaviour unchanged', async () => {
        const dest = path.join(TMP, 'temp', 'untyped.bin');
        const url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/mountain.jpg/1280px-mountain.jpg';
        fetchHandler = async () => response(url, Buffer.alloc(4096, 7));
        const result = await Facade.download({ url, dest });
        assert.strictEqual(result.ok, true);
        assert.ok(fs.existsSync(dest));
    });

    await test('video downloads use a 60s timeout, images 30s', () => {
        const src = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'keylessMediaEngine.js'), 'utf8');
        assert.match(src, /downloadTimeout = opts\.type === 'video' \? 60000 : 30000/);
    });

    await test('production download validates the container signature', () => {
        const src = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'keylessMediaEngine.js'), 'utf8');
        assert.match(src, /function magicByteKind\(buf\)/);
        assert.match(src, /magicByteKind\(buffer\) !== want/);
        assert.match(src, /code: 'wrong-media-type'/);
        assert.match(src, /opts\.type === 'image' \|\| opts\.type === 'photo'/);
    });

    await test('download rejects a non-allow-listed host', async () => {
        const result = await Facade.download({ url: 'https://evil.example.com/a.jpg', dest: path.join(TMP, 'temp', 'bad.jpg') });
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, 'invalid-url');
    });

    await test('download rejects a redirect to a non-allow-listed host', async () => {
        const dest = path.join(TMP, 'temp', 'redirect.jpg');
        fetchHandler = async (url) => ({
            ok: true, status: 200, url: 'https://evil.example.com/a.jpg',
            text: async () => '', json: async () => ({}),
            arrayBuffer: async () => Buffer.alloc(4096, 7)
        });
        const result = await Facade.download({ url: 'https://upload.wikimedia.org/a.jpg', dest, type: 'image' });
        assert.strictEqual(result.ok, false);
        assert.match(result.error, /Redirect host blocked/);
    });

    await test('failed live download runs never overwrite canonical evidence', () => {
        const harness = fs.readFileSync(path.join(ROOT, 'scripts', 'qa-round29-live-downloads.js'), 'utf8');
        // The canonical file is gated on the FULL job plan and an all-green
        // run, so a passing VP_ROUND29_JOBS subset cannot overwrite it.
        assert.match(harness, /VP_ROUND29_JOBS/);
        assert.match(harness, /PLAN\.length === ALL_JOBS\.length/);
        assert.match(harness, /fullPlan && evidence\.allOk\s*\n\s*\? 'evidence\.json'\s*\n\s*: 'evidence-partial-/);
        assert.match(harness, /canonical evidence\.json was left untouched/);
        const oneFromAll = fs.readFileSync(path.join(ROOT, 'scripts', 'qa-round32-one-from-all.js'), 'utf8');
        assert.match(oneFromAll, /provider mismatch: requested/);
        assert.match(oneFromAll, /search result was cached, not a live provider response/);
        assert.match(oneFromAll, /canonical evidence\.json was left untouched/);
    });

    await test('UI and IPC no longer expose stock API keys', () => {
        const html = fs.readFileSync(path.join(ROOT, 'src', 'app', 'index.html'), 'utf8');
        const preload = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
        const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
        const dash = fs.readFileSync(path.join(ROOT, 'src', 'app', 'assets', 'js', 'dashboard.js'), 'utf8');
        assert.ok(!html.includes('stock-keys-pexels') && !html.includes('stock-keys-pixabay'));
        assert.ok(html.includes('id="web-source-providers"'));
        assert.ok(html.includes('id="stock-source-providers"'));
        assert.ok(html.includes('id="video-source-providers"'));
        assert.ok(!preload.includes('stockMediaKeysGet') && !preload.includes('stock-media-keys-get'));
        assert.ok(!main.includes("ipcMain.handle('stock-media-keys-get'"));
        assert.ok(!dash.includes('stockMediaKeysGet'));
        assert.ok(preload.includes('visualProviderPrefsGet') && main.includes("ipcMain.handle('visual-provider-prefs-get'"));
    });

    await test('Autopilot uses the live five-source module, not the dead one', () => {
        const home = fs.readFileSync(path.join(ROOT, 'src', 'app', 'assets', 'js', 'ap-home.js'), 'utf8');
        const engine = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'autopilotEngine.js'), 'utf8');
        const html = fs.readFileSync(path.join(ROOT, 'src', 'app', 'index.html'), 'utf8');
        for (const source of ['web', 'stock_images', 'videos', 'ai_images', 'ai_videos']) {
            assert.ok(home.includes("['" + source + "'"), 'home missing ' + source);
        }
        assert.ok(home.includes('data-ap2-visual-source'), 'home must render the boxes the harness checks');
        assert.ok(!html.includes('ap-variety.js'), 'dead module must not be counted as live UI');
        assert.ok(/v === 'stock_videos' \|\| v === 'video'/.test(engine), 'legacy stock_videos alias missing');
    });

    finish();
})().catch((e) => { fail('harness crashed', e); finish(); });
