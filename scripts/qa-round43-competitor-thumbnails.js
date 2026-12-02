'use strict';
/**
 * ROUND 43 evidence harness: fetch the target channel's recent public videos
 * with the saved YouTube Data API key, download their thumbnails and build a
 * contact sheet for template analysis. The raw key never leaves main process.
 *
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round43-competitor-thumbnails.js
 */
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const axios = require('axios');

const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
// ROUND 40's key harness saved the encrypted key under Electron's default
// userData; use that same profile here instead of inventing a new key.
const REAL_USERDATA = path.join(APPDATA, 'Electron');
app.setPath('userData', REAL_USERDATA);

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round43-competitor-template');
const THUMBS = path.join(OUT, 'competitor-thumbs');
fs.mkdirSync(THUMBS, { recursive: true });

const SOURCE = process.env.VIDPULSE_CHANNEL_URL || 'https://www.youtube.com/@afterthecrown-j6q';
const LIMIT = 12;
const config = require(path.join(ROOT, 'config'));
const keyStore = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApiKey'));
const api = require(path.join(ROOT, 'src', 'engine', 'youtubeDataApi'));

let pass = 0;
let fail = 0;
let key = '';
function safe(s) { return key ? String(s === undefined || s === null ? '' : s).replace(key, '<redacted>') : String(s === undefined || s === null ? '' : s); }
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
    const evidence = { at: new Date().toISOString(), source: SOURCE, outputDir: OUT, checks: { pass: 0, fail: 0 } };
    try {
        key = keyStore.getKey() || '';
        check('saved-key-available', !!key, key ? 'masked=' + '****' + key.slice(-4) : 'none');
        if (!key) throw new Error('No saved YouTube Data API key; run the ROUND 40 key harness first.');

        const listed = await api.listRecentVideos(SOURCE, key, LIMIT);
        check('recent-videos-listed', listed.ok === true, listed.ok ? 'count=' + listed.videos.length : listed.code + ': ' + listed.error);
        if (!listed.ok) throw new Error(listed.error || 'list failed');
        evidence.channel = listed.channel;
        evidence.videos = listed.videos.map((v) => ({
            id: v.id, title: v.title, publishedAt: v.publishedAt, thumbnail: v.thumbnail
        }));
        check('videos-have-thumbnails', listed.videos.length >= 3 && listed.videos.every((v) => !!v.thumbnail));

        const saved = [];
        for (let i = 0; i < listed.videos.length; i++) {
            const v = listed.videos[i];
            const file = path.join(THUMBS, String(i + 1).padStart(2, '0') + '.jpg');
            try {
                const res = await axios.get(v.thumbnail, { responseType: 'arraybuffer', timeout: 20000 });
                fs.writeFileSync(file, res.data);
                saved.push({ ...v, localPath: file, bytes: res.data.length });
            } catch (e) {
                console.log('NOTE thumbnail download failed for ' + v.id + ': ' + e.message);
            }
            await sleep(120);
        }
        check('thumbnails-downloaded', saved.length >= 3, 'count=' + saved.length);
        evidence.downloaded = saved.map((v) => ({ id: v.id, title: v.title, localPath: v.localPath, bytes: v.bytes }));

        const ffmpeg = config.ffmpeg && (config.ffmpeg.binaryPath || config.ffmpeg.ffmpegPath);
        if (ffmpeg && saved.length) {
            // Copy into a contiguous 01..NN sequence so ffmpeg's image2 demuxer can tile them.
            const seq = path.join(THUMBS, 'seq');
            fs.mkdirSync(seq, { recursive: true });
            for (const f of fs.readdirSync(seq)) fs.rmSync(path.join(seq, f), { force: true });
            saved.forEach((v, i) => fs.copyFileSync(v.localPath, path.join(seq, String(i + 1).padStart(2, '0') + '.jpg')));
            const sheet = path.join(OUT, 'competitor-contact-sheet.jpg');
            const run = cp.spawnSync(ffmpeg, [
                '-y', '-v', 'error', '-framerate', '1', '-i', path.join(seq, '%02d.jpg'),
                '-vf', 'scale=480:270,tile=4x3:padding=10:margin=10:color=0x101114',
                '-frames:v', '1', '-q:v', '2', sheet
            ], { encoding: 'utf8', timeout: 60000 });
            check('contact-sheet-built', fs.existsSync(sheet) && fs.statSync(sheet).size > 10000,
                run.stderr ? safe(run.stderr).slice(0, 160) : String(fs.existsSync(sheet) ? fs.statSync(sheet).size : 0));
            evidence.contactSheet = sheet;
        } else {
            check('contact-sheet-built', false, 'ffmpeg unavailable or no thumbnails');
        }

        const evidenceFile = path.join(OUT, 'competitor-evidence.json');
        evidence.checks = { pass, fail };
        fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
        check('no-secret-in-evidence', !key || !JSON.stringify(evidence).includes(key));
        evidence.checks = { pass, fail };
        fs.writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + evidenceFile);
    } catch (e) {
        fail++;
        console.log('FAIL harness-exception — ' + safe((e && e.message) || e));
        evidence.error = safe((e && e.message) || e);
    }
    console.log('---');
    console.log('PASS ' + pass + '\nFAIL ' + fail);
    console.log('SUMMARY ROUND43 competitor pass=' + pass + ' fail=' + fail);
    app.exit(fail ? 1 : 0);
}).catch((e) => { console.error('QA ERROR ' + safe(e && e.stack || e)); app.exit(1); });
