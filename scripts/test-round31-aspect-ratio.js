'use strict';
/**
 * ROUND 31 — chosen output aspect ratio is a media-selection contract.
 *
 *   node scripts/test-round31-aspect-ratio.js
 *
 * No real network: fetch and Bing are stubbed. Proves:
 *   - Create Video / Autopilot / main IPC / pipeline all carry aspect_ratio
 *   - strict 16:9 skips known and probed non-16:9 images/videos
 *   - unknown images are range-probed instead of silently accepted
 *   - Google Picker chooses a real 16:9 source from multiple sizes
 *   - 9:16 stays permissive for short-form scaling
 *   - no-ratio legacy searches keep the previous behaviour
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-aspect-ratio-'));
process.env.VIDPULSE_STOCK_USERDATA = TMP;

let pass = 0;
let fail = 0;
function ok(name) { pass++; console.log('PASS ' + name); }
function bad(name, e) { fail++; console.log('FAIL ' + name + ': ' + String(e && e.message || e).split('\n')[0]); }
async function test(name, fn) { try { await fn(); ok(name); } catch (e) { bad(name, e); } }
function finish() {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    console.log('SUMMARY round31 aspect-ratio pass=' + pass + ' fail=' + fail);
    if (fail) process.exitCode = 1;
}

const Web = require(path.join(ROOT, 'src', 'engine', 'webSearchEngine.js'));
let bingItems = [];
Web.searchBingOnce = async () => ({ blocked: false, items: bingItems });

let fetchHandler = async () => { throw new Error('Unexpected fetch call'); };
global.fetch = async (url, options) => fetchHandler(String(url), options || {});
function response(url, body, status = 200) {
    const isString = typeof body === 'string';
    return {
        ok: status >= 200 && status < 300, status, url,
        text: async () => (isString ? body : JSON.stringify(body)),
        json: async () => (isString ? JSON.parse(body) : body),
        arrayBuffer: async () => (Buffer.isBuffer(body) ? body : Buffer.from(isString ? body : JSON.stringify(body)))
    };
}
function png(width, height) {
    const b = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
    b.writeUInt32BE(width, 16);
    b.writeUInt32BE(height, 20);
    return b;
}
function jpeg(width, height) {
    const b = Buffer.alloc(32);
    let i = 0;
    b[i++] = 0xff; b[i++] = 0xd8;
    b[i++] = 0xff; b[i++] = 0xe0; b.writeUInt16BE(2, i); i += 2;
    b[i++] = 0xff; b[i++] = 0xc0; b.writeUInt16BE(11, i); i += 2;
    b[i++] = 8;
    b.writeUInt16BE(height, i); i += 2;
    b.writeUInt16BE(width, i); i += 2;
    b[i++] = 1; b[i++] = 0; b[i++] = 0; b[i++] = 0;
    // Keep the trailing bytes: a real JPEG header is longer than 24 bytes and
    // the parser intentionally ignores tiny buffers.
    return b;
}
function picker(nodes) { return ")]}'" + JSON.stringify(nodes); }
function pickerImage(id, title, sizes) {
    return [[['id', id], title, 'image/jpeg', [2048, 2048], null, null, sizes]];
}

const Keyless = require(path.join(ROOT, 'src', 'engine', 'keylessMediaEngine.js'));
const COMMONS_PHOTO = {
    query: { pages: { '101': { pageid: 101, title: 'File:Mountain landscape.jpg',
        imageinfo: [{ thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a9/mountain.jpg/1280px-mountain.jpg',
            thumbwidth: 1280, thumbheight: 720 }] } } }
};

(async () => {
    await test('full ratio contract is wired from both entry points to search', () => {
        const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
        const keyless = read('src/engine/keylessMediaEngine.js');
        const dash = read('src/app/assets/js/dashboard.js');
        const adapter = read('src/app/assets/js/desktop-adapter.js');
        const home = read('src/app/assets/js/ap-home.js');
        const apEngine = read('src/engine/autopilotEngine.js');
        const apStore = read('src/engine/autopilotStore.js');
        const main = read('main.js');
        const worker = read('src/engine/localPipelineWorker.js');
        assert.match(dash, /aspect_ratio: chosenRatio/);
        assert.match(adapter, /selected-aspect-ratio-input/);
        assert.match(main, /searchWeb\(\{ query, aspectRatio: ratio/);
        assert.match(main, /aspectRatio: ratio, source, prefs/);
        assert.match(worker, /aspectRatio: payload\.aspect_ratio \|\| '16:9'/);
        assert.match(home, /aspectRatio: normalizeAspectRatio\(ui\.draft\.aspectRatio\)/);
        assert.match(home, /selected-aspect-ratio-input/);
        assert.match(home, /case 'home-aspect'/);
        assert.match(apEngine, /'aspectRatio', 'aspect_ratio'/);
        assert.match(apStore, /aspectRatio: \['16:9', '9:16', '1:1'\]/);
        assert.match(keyless, /strictAspect\(aspectRatio\)/);
        assert.match(keyless, /probeImageDimensions/);
    });

    await test('image byte parser reads real PNG and JPEG dimensions', () => {
        assert.deepStrictEqual(Keyless._parseImageSize(png(1920, 1080)), { width: 1920, height: 1080 });
        assert.deepStrictEqual(Keyless._parseImageSize(jpeg(1280, 720)), { width: 1280, height: 720 });
        assert.strictEqual(Keyless._ratioMatches(854, 480, '16:9'), true);
        assert.strictEqual(Keyless._ratioMatches(960, 640, '16:9'), false);
    });

    await test('strict web search skips a known non-16:9 image', async () => {
        bingItems = [{
            url: 'https://ts1.mm.bing.net/th?id=bad',
            thumb: 'https://ts1.mm.bing.net/th?id=bad',
            type: 'image', width: 800, height: 600, title: 'four by three', provider: 'Bing'
        }];
        fetchHandler = async (url) => url.includes('docs.google.com/picker')
            ? response(url, picker(pickerImage('g1', 'widescreen',
                [['https://lh3.googleusercontent.com/good.jpg', 720, 1280]])))
            : response(url, 'unexpected');
        const result = await Keyless.searchWeb({
            query: 'frame test', aspectRatio: '16:9', limit: 4,
            prefs: { web: { bing: true, google: true } }
        });
        assert.strictEqual(result.ok, true);
        assert.ok(result.items.length >= 1);
        assert.ok(result.items.every((i) => Keyless._ratioMatches(i.width, i.height, '16:9')),
            JSON.stringify(result.items.map((i) => [i.width, i.height, i.provider])));
        assert.ok((result.warnings || []).some((w) => /Skipped 1 web image/.test(w)));
    });

    await test('unknown web image is probed and only kept when truly 16:9', async () => {
        bingItems = [{
            url: 'https://ts1.mm.bing.net/th?id=known',
            thumb: 'https://ts1.mm.bing.net/th?id=known',
            type: 'image', title: 'unknown size', provider: 'Bing'
        }];
        fetchHandler = async (url) => url.includes('id=known')
            ? response(url, png(1920, 1080))
            : response(url, 'unexpected');
        const good = await Keyless.searchWeb({ query: 'probe', aspectRatio: '16:9', limit: 2,
            prefs: { web: { bing: true, google: false } } });
        assert.strictEqual(good.ok, true);
        assert.strictEqual(good.items.length, 1);
        assert.ok(good.items[0].url.includes('id=known'));
        // The download URL is 16:9-sized, but qualification came from the
        // unsized natural thumbnail, not from the forced proxy dimensions.
        assert.match(good.items[0].url, /w=1280&h=720/);
        assert.strictEqual(good.items[0].probe_url, 'https://ts1.mm.bing.net/th?id=known');

        bingItems[0].url = 'https://ts1.mm.bing.net/th?id=wrong';
        bingItems[0].thumb = bingItems[0].url;
        fetchHandler = async (url) => url.includes('id=wrong') ? response(url, png(800, 600)) : response(url, 'unexpected');
        const wrong = await Keyless.searchWeb({ query: 'probe wrong', aspectRatio: '16:9', limit: 2,
            prefs: { web: { bing: true, google: false } } });
        // The bad Bing asset is skipped. Web search then honestly degrades to
        // keyless 16:9 stock rather than showing the rejected 4:3 picture.
        assert.strictEqual(wrong.ok, true);
        assert.ok(wrong.items.every((i) => i.provider !== 'Bing'));
        assert.ok(wrong.items.every((i) => Keyless._ratioMatches(i.width, i.height, '16:9')));
        assert.ok((wrong.warnings || []).some((w) => /Skipped 1 web image/.test(w)));
    });

    await test('9:16 stays permissive so short-form media can be scaled', async () => {
        bingItems = [{
            url: 'https://ts1.mm.bing.net/th?id=vertical',
            thumb: 'https://ts1.mm.bing.net/th?id=vertical',
            type: 'image', width: 800, height: 600, title: 'soft frame', provider: 'Bing'
        }];
        fetchHandler = async () => { throw new Error('9:16 must not probe'); };
        const result = await Keyless.searchWeb({ query: 'shorts', aspectRatio: '9:16', limit: 1,
            prefs: { web: { bing: true, google: false } } });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.items.length, 1);
    });

    await test('Google Picker chooses a real 16:9 source from multiple sizes', async () => {
        bingItems = [];
        fetchHandler = async (url) => url.includes('docs.google.com/picker')
            ? response(url, picker(pickerImage('multi', 'two shapes', [
                ['https://lh3.googleusercontent.com/four-three.jpg', 720, 1024],
                ['https://lh3.googleusercontent.com/sixteen-nine.jpg', 720, 1280]
            ])))
            : response(url, 'unexpected');
        const result = await Keyless.searchWeb({ query: 'multi size', aspectRatio: '16:9', limit: 1,
            prefs: { web: { bing: false, google: true } } });
        assert.strictEqual(result.ok, true);
        assert.match(result.items[0].url, /sixteen-nine\.jpg/);
        assert.strictEqual(result.items[0].width, 1280);
        assert.strictEqual(result.items[0].height, 720);
    });

    await test('Commons fallback index now contains only 16:9 photos', () => {
        const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'engine', 'commons-fallback-media.json'), 'utf8'));
        assert.ok(data.photos.length >= 4);
        assert.ok(data.photos.every((p) => Keyless._ratioMatches(p.width, p.height, '16:9')));
        assert.ok(data.videos.every((v) => Keyless._ratioMatches(v.width, v.height, '16:9')));
        const items = Keyless._commonsFallbackItems('rate limited', 'photo', 4);
        assert.strictEqual(items.length, 4);
        assert.ok(items.every((i) => Keyless._ratioMatches(i.width, i.height, '16:9')));
    });

    await test('strict stock search still fills count from the verified Commons index', async () => {
        fetchHandler = async (url) => response(url, 'rate limited', 503);
        const result = await Keyless.searchStock({ query: 'strict commons', kind: 'photo', count: 4,
            aspectRatio: '16:9', providers: ['commons'] });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.items.length, 4);
        assert.ok(result.items.every((i) => Keyless._ratioMatches(i.width, i.height, '16:9')));
        assert.ok((result.warnings || []).join(' ').includes('bundled verified Commons index'));
    });

    await test('strict stock video search skips square and portrait clips', async () => {
        fetchHandler = async (url) => {
            if (url.includes('advancedsearch')) return response(url,
                { response: { docs: [{ identifier: 'square-id', title: 'Square clip' }, { identifier: 'tall-id', title: 'Tall clip' }] } });
            if (url.includes('metadata/square-id')) return response(url,
                { files: [{ name: 'clip.mp4', size: 50000, width: 640, height: 640 }] });
            if (url.includes('metadata/tall-id')) return response(url,
                { files: [{ name: 'clip.mp4', size: 50000, width: 270, height: 480 }] });
            return response(url, Buffer.alloc(1024, 3));
        };
        const result = await Keyless.searchStock({ query: 'strict archive', kind: 'video', count: 2,
            aspectRatio: '16:9', providers: ['archive'] });
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.items.length, 0);
        assert.ok((result.warnings || []).join(' ').includes('did not match the selected 16:9 frame'));
    });

    await test('searches without an explicit ratio keep their legacy results', async () => {
        fetchHandler = async (url) => response(url, COMMONS_PHOTO);
        const result = await Keyless.searchStock({ query: 'legacy frame', kind: 'photo', count: 1,
            providers: ['commons'] });
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.items.length, 1);
        assert.strictEqual(result.items[0].width, 1280);
    });

    finish();
})().catch((e) => { bad('harness crashed', e); finish(); });
