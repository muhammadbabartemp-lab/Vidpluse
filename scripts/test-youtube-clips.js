'use strict';
/**
 * ROUND 66 / R66-7 — deterministic static harness for the YouTube source-clips
 * workflow. Plain Node: every yt-dlp / ffmpeg / ffprobe / Antigravity call goes
 * through youtubeClipEngine.setTestHooks(). No network, no binaries, no app data.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeClipEngine.js'));

const SOURCE_URL = 'https://www.youtube.com/@phdotnet888/videos';
const CHANNEL_URL = 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv/videos';
const FIXED_NOW = () => Date.parse('2026-12-02T10:00:00Z');
const roots = [];
let pass = 0;
let fail = 0;

function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name); }
    else { fail++; console.log(`FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}
function freshRoot(tag) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `vp-r66-clips-${tag}-`));
    roots.push(root);
    return root;
}
function statePath(root) { return path.join(root, 'youtube-channel-clips', 'state.json'); }
function readState(root) { return JSON.parse(fs.readFileSync(statePath(root), 'utf8')); }
function writeState(root, state) {
    fs.mkdirSync(path.dirname(statePath(root)), { recursive: true });
    fs.writeFileSync(statePath(root), JSON.stringify(state, null, 2), 'utf8');
}
function urlFor(id) { return `https://www.youtube.com/watch?v=${id}`; }
function catalog(specs) {
    const entries = [];
    const infos = {};
    for (const spec of specs) {
        const url = spec.url || urlFor(spec.id);
        const title = spec.title || `Video ${spec.id}`;
        const entry = { id: spec.id, title, url, duration: spec.duration || 600 };
        entries.push(entry);
        if (spec.skipInfo || Object.prototype.hasOwnProperty.call(infos, url)) continue;
        infos[url] = {
            id: spec.id, title, url, duration: spec.duration || 600,
            width: spec.width === undefined ? 1920 : spec.width,
            height: spec.height === undefined ? 1080 : spec.height,
            availability: spec.availability || 'public',
            live_status: spec.liveStatus || ''
        };
    }
    return { entries, infos };
}
function makeRunner(entries, infos, calls) {
    return async function runCommand(exe, args, opts) {
        calls.push({ exe: String(exe), args: args.map(String), opts: opts || {} });
        const joined = args.map(String).join(' ');
        if (joined.includes('--flat-playlist')) {
            return { stdout: entries.map((e) => JSON.stringify(e)).join('\n'), code: 0 };
        }
        if (joined.includes('--dump-single-json')) {
            const url = args[args.length - 1];
            return { stdout: JSON.stringify(infos[url] || {}), code: 0 };
        }
        return { stdout: '', stderr: '', code: 0 };
    };
}
async function setupClips(tag, specs, options) {
    const opts = options || {};
    const root = freshRoot(tag);
    const { entries, infos } = catalog(specs);
    const calls = [];
    engine.setTestHooks(null);
    engine.setTestHooks({
        root,
        now: FIXED_NOW,
        random: opts.random || (() => 0),
        runCommand: makeRunner(entries, infos, calls),
        probe: opts.probe || (async () => ({
            duration: opts.probeDuration || (specs[0] && specs[0].duration) || 600,
            width: 1280, height: 720, hasAudio: true
        })),
        antigravity: opts.antigravity || (async () => '{}')
    });
    const saved = engine.sourceSave({ url: opts.sourceUrl || SOURCE_URL });
    if (!saved.ok) throw new Error(`sourceSave failed: ${JSON.stringify(saved)}`);
    if (opts.seen && opts.seen.length) {
        const state = readState(root);
        state.seenVideos.push(...opts.seen);
        writeState(root, state);
    }
    const prepared = await engine.ensureClips();
    return { root, calls, entries, infos, prepared, saved };
}
function inspectUrls(calls) {
    return calls.filter((c) => c.args.includes('--dump-single-json')).map((c) => c.args[c.args.length - 1]);
}
function downloadUrls(calls) {
    return calls.filter((c) => c.args.includes('--merge-output-format')).map((c) => c.args[c.args.length - 1]);
}
function ffmpegCalls(calls) { return calls.filter((c) => c.exe === 'ffmpeg'); }
function englishTitle(value) {
    return typeof value === 'string' && value.length >= 60 && value.length <= 70 &&
        !/[\u0400-\u04ff\u3000-\u9fff\uac00-\ud7af]/.test(value) &&
        !/(https?:\/\/|www\.|youtube\.com|youtu\.be)/i.test(value);
}
function twoCleanLines(value) {
    if (typeof value !== 'string') return false;
    const lines = value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return lines.length === 2 && !/(https?:\/\/|www\.|youtube\.com|youtu\.be|@[a-z0-9._-]+)/i.test(value) &&
        !/\b(credit|credits|credited|source:|courtesy)\b/i.test(value);
}

async function sourceValidation() {
    const root = freshRoot('urls');
    engine.setTestHooks(null);
    engine.setTestHooks({ root, now: FIXED_NOW, runCommand: async () => ({ stdout: '', code: 0 }) });
    const handle = engine.sourceSave({ url: 'https://www.youtube.com/@phdotnet888/videos/' });
    check('source-handle-accepted', handle.ok === true && handle.sourceUrl === SOURCE_URL, JSON.stringify(handle));
    check('source-storage-path', handle.ok === true && /youtube-channel-clips$/.test(handle.storagePath), handle.storagePath);
    const channel = engine.sourceSave('https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv/videos?view=0');
    check('source-channel-id-accepted', channel.ok === true && channel.sourceUrl === CHANNEL_URL, JSON.stringify(channel));
    const rejects = [
        'https://youtube.com/@phdotnet888/videos',
        'http://www.youtube.com/@phdotnet888/videos',
        'https://www.youtube.com/@phdotnet888',
        'https://www.youtube.com/watch?v=abcdefghijk',
        'https://www.youtube.com/@ab/videos',
        'not-a-url',
        ''
    ];
    for (let i = 0; i < rejects.length; i++) {
        const result = engine.sourceSave({ url: rejects[i] });
        check(`source-reject-${i}`, result.ok === false && result.code === 'invalid-source-url', JSON.stringify(result));
    }
    check('source-unchanged-after-reject', engine.state().sourceUrl === CHANNEL_URL, engine.state().sourceUrl);
}

async function selectionAndPlan() {
    const specs = [
        { id: 'vid-seen', title: 'Already downloaded video' },
        { id: 'vid-short', title: 'A Short', url: 'https://www.youtube.com/shorts/vid-short', skipInfo: true },
        { id: 'vid-live', title: 'Live now', liveStatus: 'is_live' },
        { id: 'vid-private', title: 'Private video', availability: 'private' },
        { id: 'vid-vertical', title: 'Vertical clip', width: 1080, height: 1920 },
        { id: 'vid-brief', title: 'Too brief', duration: 150 },
        { id: 'vid-new', title: 'Nine Minutes Of Ocean Robotics', duration: 1000 },
        { id: 'vid-new', title: 'Duplicate id entry' },
        { id: 'vid-dup-title', title: 'Nine Minutes Of Ocean Robotics' },
        { id: 'vid-dup-url', title: 'Duplicate URL entry', url: urlFor('vid-new') }
    ];
    const seq = [0.25, 0.75, 0.5, 0.2, 0.9, 0.4, 0.6, 0.1];
    let cursor = 0;
    const random = () => { const value = seq[cursor % seq.length]; cursor++; return value; };
    const ctx = await setupClips('selection', specs, {
        random, probeDuration: 1000,
        seen: [{ id: 'vid-seen', url: urlFor('vid-seen'), title: 'Already downloaded video' }]
    });
    const expectedInspect = [
        'https://www.youtube.com/shorts/vid-short', urlFor('vid-live'), urlFor('vid-private'),
        urlFor('vid-vertical'), urlFor('vid-brief'), urlFor('vid-new')
    ];
    check('newest-unseen-selected', ctx.prepared.ok === true && ctx.prepared.currentVideo.id === 'vid-new', JSON.stringify(ctx.prepared));
    check('skip-shorts-live-private-vertical-brief',
        JSON.stringify(inspectUrls(ctx.calls)) === JSON.stringify(expectedInspect), JSON.stringify(inspectUrls(ctx.calls)));
    check('video-id-dedupe', inspectUrls(ctx.calls).filter((u) => u === urlFor('vid-new')).length === 1);
    check('download-newest-url', downloadUrls(ctx.calls).length === 1 && downloadUrls(ctx.calls)[0] === urlFor('vid-new'), JSON.stringify(downloadUrls(ctx.calls)));

    const state = readState(ctx.root);
    const clips = state.clips;
    check('clips-created', clips.length >= 4 && state.currentVideo.id === 'vid-new', `count=${clips.length}`);
    let cursorStart = 0;
    let lengthsOk = true;
    let sequential = true;
    for (const clip of clips) {
        if (!(clip.duration >= 180 && clip.duration <= 240)) lengthsOk = false;
        if (Math.abs(clip.start - cursorStart) > 0.001) sequential = false;
        cursorStart += clip.duration;
    }
    check('clip-lengths-180-240', lengthsOk, clips.map((c) => c.duration).join(','));
    check('clips-sequential-non-overlapping', sequential, clips.map((c) => `${c.start}+${c.duration}`).join(' '));
    check('clips-within-source-duration', cursorStart <= 1000 + 0.001, `end=${cursorStart}`);
    check('seen-video-id-recorded', state.seenVideos.some((v) => v.id === 'vid-new'), JSON.stringify(state.seenVideos));
    const ff = ffmpegCalls(ctx.calls);
    check('ffmpeg-one-call-per-clip', ff.length === clips.length, `${ff.length}/${clips.length}`);
    check('ffmpeg-original-audio', ff.every((c) => c.args.includes('0:a?') && c.args.includes('aac') && c.args.includes('128k')));
    check('ffmpeg-720p-scale', ff.every((c) => c.args.some((a) => a.includes('scale=1280:720')) && c.args.some((a) => a.includes('1280:720'))));
    check('ffmpeg-uses-clip-plan', ff.every((c, i) => c.args.includes(String(clips[i].start)) && c.args.includes(String(clips[i].duration))));
}

async function metadataOnDemand() {
    const sourceTitle = 'Quantum Physics Lecture Highlights';
    const goodTitle = 'Seven Secret Signals Found Beneath The Frozen Arctic Ocean Tonight';
    check('fixture-title-valid', englishTitle(goodTitle), `${goodTitle.length}: ${goodTitle}`);
    const goodDescription = 'A research team mapped an unexpected ridge under the ice.\nDivers recovered samples that change the accepted timeline.';
    const chatCalls = [];
    const ctx = await setupClips('metadata', [{ id: 'vid-meta', title: sourceTitle, duration: 200 }], {
        antigravity: async (options) => {
            chatCalls.push(options);
            const repair = /Fix the metadata/i.test(options.messages[0].content);
            return repair
                ? JSON.stringify({ title: goodTitle, description: goodDescription })
                : JSON.stringify({ title: 'Too Short', description: 'One line only with credit: Source Channel' });
        }
    });
    const first = await engine.metadataFor('clip-001');
    check('metadata-generated-on-demand', first.ok === true && first.cached === false, JSON.stringify(first));
    check('metadata-title-60-70-english', englishTitle(first.title), `${first.title.length}: ${first.title}`);
    check('metadata-two-lines-no-credit-link', twoCleanLines(first.description), JSON.stringify(first.description));
    check('metadata-repair-called-once', chatCalls.length === 2, `calls=${chatCalls.length}`);
    const cached = await engine.metadataFor('clip-001');
    check('metadata-cached-per-clip', cached.ok === true && cached.cached === true && cached.title === first.title, JSON.stringify(cached));
    check('metadata-cache-no-extra-ai', chatCalls.length === 2, `calls=${chatCalls.length}`);
    const picked = await engine.pickClip();
    check('pick-uses-cached-metadata', picked.ok === true && picked.title === first.title && chatCalls.length === 2, JSON.stringify(picked));

    const fallbackRoot = freshRoot('fallback');
    engine.setTestHooks(null);
    const fallbackEntries = catalog([{ id: 'vid-fallback', title: 'Deep Sea Robotics', duration: 200 }]);
    const fallbackCalls = [];
    engine.setTestHooks({
        root: fallbackRoot, now: FIXED_NOW, random: () => 0,
        runCommand: makeRunner(fallbackEntries.entries, fallbackEntries.infos, fallbackCalls),
        probe: async () => ({ duration: 200, width: 1280, height: 720, hasAudio: true }),
        antigravity: async () => JSON.stringify({ title: 'nope', description: 'only one line' })
    });
    engine.sourceSave({ url: SOURCE_URL });
    await engine.ensureClips();
    const fallback = await engine.metadataFor('clip-001');
    check('metadata-fallback-conforms', fallback.ok === true && englishTitle(fallback.title) && twoCleanLines(fallback.description),
        `${fallback.title && fallback.title.length}: ${JSON.stringify(fallback)}`);
    check('metadata-fallback-after-one-repair', fallback.ok === true, JSON.stringify(fallback));

    const busyCtx = await setupClips('agbusy', [{ id: 'vid-busy', title: sourceTitle, duration: 200 }], {
        antigravity: async () => ({ ok: false, code: 'AG_BUSY', error: 'engine is busy' })
    });
    const busy = await engine.metadataFor('clip-001');
    check('ag-busy-passthrough', busy.ok === false && busy.code === 'AG_BUSY' && /busy/i.test(busy.error), JSON.stringify(busy));
    const busyPick = await engine.pickClip();
    check('pick-releases-reservation-on-metadata-error', busyPick.ok === false && busyPick.code === 'AG_BUSY' &&
        readState(busyCtx.root).clips[0].reserved === false, JSON.stringify(busyPick));
}

async function globalDuplicateAndPrivacy() {
    const ctx = await setupClips('duplicates', [{ id: 'vid-dup', title: 'One Clip Source', duration: 200 }]);
    const picked = await engine.pickClip();
    check('duplicate-setup-pick', picked.ok === true && picked.clipId === 'clip-001', JSON.stringify(picked));
    const path1 = picked.videoPath;
    const authorized = await engine.authorizeUpload({ clipId: 'clip-001', videoPath: path1 });
    check('authorize-before-commit', authorized.ok === true, JSON.stringify(authorized));
    const secondAuth = await engine.authorizeUpload({ clipId: 'clip-001', videoPath: path1 });
    check('inflight-duplicate-blocked', secondAuth.ok === false && secondAuth.code === 'duplicate-upload', JSON.stringify(secondAuth));
    const committed = await engine.commitUpload({
        clipId: 'clip-001', videoPath: path1, videoId: 'uploaded-A', url: 'https://youtu.be/uploaded-A',
        title: 'Uploaded A', description: 'line one\nline two', channelId: 'gmail-A', destinationId: 'gmail-A', privacy: 'public'
    });
    check('commit-first-gmail', committed.ok === true && committed.idempotent === false, JSON.stringify(committed));
    const idempotent = await engine.commitUpload({
        clipId: 'clip-001', videoPath: path1, videoId: 'uploaded-B', url: 'https://youtu.be/uploaded-B',
        title: 'Uploaded B', description: 'line one\nline two', channelId: 'gmail-B', destinationId: 'gmail-B', privacy: 'public'
    });
    check('commit-idempotent', idempotent.ok === true && idempotent.idempotent === true, JSON.stringify(idempotent));
    check('idempotent-commit-keeps-one-log', readState(ctx.root).uploadLog.length === 1, `logs=${readState(ctx.root).uploadLog.length}`);
    const used = await engine.authorizeUpload({ clipId: 'clip-001', videoPath: path1 });
    check('used-clip-rejected', used.ok === false && used.code === 'duplicate-upload', JSON.stringify(used));

    const state = readState(ctx.root);
    state.clips.push({
        id: 'clip-002', sourceVideoId: 'vid-dup', sourceTitle: 'One Clip Source', path: path1,
        duration: 200, start: 0, used: false, reserved: false, pending: false, metadata: null
    });
    writeState(ctx.root, state);
    const cross = await engine.authorizeUpload({ clipId: 'clip-002', videoPath: path1 });
    check('global-duplicate-across-gmails', cross.ok === false && cross.code === 'duplicate-upload', JSON.stringify(cross));
    check('first-log-channel-preserved', readState(ctx.root).uploadLog[0].channelId === 'gmail-A', JSON.stringify(readState(ctx.root).uploadLog[0]));

    const releaseCtx = await setupClips('release', [{ id: 'vid-release', title: 'Release Source', duration: 200 }]);
    await engine.pickClip();
    await engine.authorizeUpload({ clipId: 'clip-001', videoPath: path.join(releaseCtx.root, 'youtube-channel-clips', 'clips', 'clip-001.mp4') });
    const released = engine.releaseUpload({ clipId: 'clip-001' });
    check('release-clears-reservation', released.ok === true && readState(releaseCtx.root).clips[0].reserved === false, JSON.stringify(released));

    const freshPrivacyRoot = freshRoot('privacy-fresh');
    engine.setTestHooks(null);
    engine.setTestHooks({ root: freshPrivacyRoot, now: FIXED_NOW });
    check('privacy-default-public', engine.state().privacy === 'public', engine.state().privacy);

    const privacyCtx = await setupClips('privacy', [{ id: 'vid-privacy', title: 'Privacy Source', duration: 200 }]);
    const prefs = await engine.commitUpload({
        clipId: 'clip-001', videoPath: path.join(privacyCtx.root, 'youtube-channel-clips', 'clips', 'clip-001.mp4'),
        videoId: 'uploaded-privacy', privacy: 'unlisted'
    });
    check('privacy-commit-saved', prefs.ok === true && readState(privacyCtx.root).prefs.privacy === 'unlisted', JSON.stringify(prefs));
    check('privacy-restored-from-disk', engine.state().privacy === 'unlisted', engine.state().privacy);
}

async function privacyPrefsSave() {
    const root = freshRoot('prefs-save');
    engine.setTestHooks(null);
    engine.setTestHooks({ root });
    const saved = engine.savePrivacy({ privacy: '  UnLiStEd  ' });
    check('privacy-save-case-trimmed', saved.ok === true && saved.privacy === 'unlisted', JSON.stringify(saved));
    check('privacy-save-persisted', readState(root).prefs.privacy === 'unlisted', JSON.stringify(readState(root).prefs));
    check('privacy-save-round-trips-state', engine.state().privacy === 'unlisted', engine.state().privacy);
    const invalid = engine.savePrivacy({ privacy: 'friends-only' });
    check('privacy-save-rejects-invalid', invalid.ok === false && invalid.code === 'invalid-privacy' && /privacy/i.test(invalid.error), JSON.stringify(invalid));
    check('privacy-save-invalid-keeps-stored', readState(root).prefs.privacy === 'unlisted' && engine.state().privacy === 'unlisted', engine.state().privacy);
}

async function exhaustionAndNextVideo() {
    const specs = [
        { id: 'vid-first', title: 'First long video', duration: 360 },
        { id: 'vid-second', title: 'Second long video', duration: 360 }
    ];
    const ctx = await setupClips('exhaust', specs, { probeDuration: 360 });
    const state = readState(ctx.root);
    check('exhaust-setup-two-clips', state.clips.length === 2, `count=${state.clips.length}`);
    const files = [state.currentVideo.path, ...state.clips.map((c) => c.path)];
    for (const file of files) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, `stub-${file}`);
    }
    check('exhaust-files-created-before-cleanup', files.every((f) => fs.existsSync(f)));
    for (let i = 0; i < 2; i++) {
        const id = `clip-00${i + 1}`;
        const picked = await engine.pickClip();
        check(`exhaust-pick-${i + 1}`, picked.ok === true && picked.clipId === id, JSON.stringify(picked));
        const commit = await engine.commitUpload({
            clipId: id, videoPath: picked.videoPath, videoId: `pub-${i}`, url: `https://youtu.be/pub-${i}`,
            title: `Upload ${i}`, description: 'first line\nsecond line', channelId: `gmail-${i}`, privacy: 'public'
        });
        check(`exhaust-commit-${i + 1}`, commit.ok === true, JSON.stringify(commit));
    }
    const cleaned = readState(ctx.root);
    check('exhaustion-clears-clips', cleaned.clips.length === 0 && cleaned.currentVideo === null, JSON.stringify({ clips: cleaned.clips.length, current: cleaned.currentVideo }));
    check('exhaustion-deletes-local-files-once', files.every((f) => !fs.existsSync(f)), JSON.stringify(files.filter((f) => fs.existsSync(f))));
    check('exhaustion-keeps-seen-video-id', cleaned.seenVideos.some((v) => v.id === 'vid-first'), JSON.stringify(cleaned.seenVideos));
    check('exhaustion-keeps-upload-log', cleaned.uploadLog.length === 2, `logs=${cleaned.uploadLog.length}`);
    const publicState = engine.state();
    check('state-never-exposes-clip-list', !['clips', 'clipId', 'videoPath', 'clipPaths'].some((k) => k in publicState), JSON.stringify(Object.keys(publicState)));

    const before = ctx.calls.length;
    const next = await engine.ensureClips();
    check('next-ensure-downloads-next-video', next.ok === true && next.currentVideo.id === 'vid-second', JSON.stringify(next));
    const newDownloads = downloadUrls(ctx.calls.slice(before));
    check('next-download-url-is-second-video', newDownloads.length === 1 && newDownloads[0] === urlFor('vid-second'), JSON.stringify(newDownloads));
    check('next-inspect-skips-seen-video', !inspectUrls(ctx.calls.slice(before)).includes(urlFor('vid-first')), JSON.stringify(inspectUrls(ctx.calls.slice(before))));
    const afterNext = readState(ctx.root);
    check('seen-videos-accumulate', afterNext.seenVideos.some((v) => v.id === 'vid-first') && afterNext.seenVideos.some((v) => v.id === 'vid-second'), JSON.stringify(afterNext.seenVideos));
    check('next-clips-created', afterNext.clips.length === 2 && afterNext.clips.every((c) => c.sourceVideoId === 'vid-second'), JSON.stringify(afterNext.clips.map((c) => c.sourceVideoId)));
}

// BUG-1605: a reused clip id must not make the next source video's clip look
// like an upload that already happened on the previous video.
async function clipIdsAcrossVideos() {
    const specs = [
        { id: 'vid-a-cross', title: 'Cross Video A', duration: 400 },
        { id: 'vid-b-cross', title: 'Cross Video B', duration: 400 }
    ];
    const ctx = await setupClips('bug1605', specs, { probeDuration: 400 });
    const aState = readState(ctx.root);
    const aClips = aState.clips.slice();
    check('bug1605-two-clips-for-A', aClips.length === 2, `count=${aClips.length}`);
    for (const file of [aState.currentVideo.path, ...aClips.map((c) => c.path)]) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, `A-content-${file}`);
    }
    for (const clip of aClips) {
        const picked = await engine.pickClip();
        check(`bug1605-pick-A-${clip.id}`, picked.ok === true && picked.clipId === clip.id, JSON.stringify(picked));
        const committed = await engine.commitUpload({
            clipId: clip.id, videoPath: picked.videoPath, videoId: `a-${clip.id}`,
            url: `https://youtu.be/a-${clip.id}`, title: 'Upload A',
            description: 'first line\nsecond line', channelId: 'gmail-A', privacy: 'public'
        });
        check(`bug1605-commit-A-${clip.id}`, committed.ok === true && committed.idempotent === false, JSON.stringify(committed));
    }
    check('bug1605-A-fully-uploaded', readState(ctx.root).uploadLog.length === aClips.length,
        `logs=${readState(ctx.root).uploadLog.length}`);

    const before = ctx.calls.length;
    const next = await engine.ensureClips();
    check('bug1605-downloads-video-B', next.ok === true && next.currentVideo.id === 'vid-b-cross', JSON.stringify(next));
    check('bug1605-B-download-url', downloadUrls(ctx.calls.slice(before)).length === 1 &&
        downloadUrls(ctx.calls.slice(before))[0] === urlFor('vid-b-cross'), JSON.stringify(downloadUrls(ctx.calls.slice(before))));
    check('bug1605-skips-seen-A', !inspectUrls(ctx.calls.slice(before)).includes(urlFor('vid-a-cross')),
        JSON.stringify(inspectUrls(ctx.calls.slice(before))));
    const bState = readState(ctx.root);
    check('bug1605-B-clips-reuse-id', bState.clips.length === 2 && bState.clips[0].id === aClips[0].id,
        JSON.stringify(bState.clips.map((c) => c.id)));
    check('bug1605-seen-dedupe-intact', bState.seenVideos.some((v) => v.id === 'vid-a-cross') &&
        bState.seenVideos.some((v) => v.id === 'vid-b-cross'), JSON.stringify(bState.seenVideos));
    for (const clip of bState.clips) {
        fs.mkdirSync(path.dirname(clip.path), { recursive: true });
        fs.writeFileSync(clip.path, `B-content-${clip.id}-${clip.path}`);
    }

    const firstB = bState.clips[0];
    const pickedB = await engine.pickClip();
    check('bug1605-pick-B-first', pickedB.ok === true && pickedB.clipId === firstB.id, JSON.stringify(pickedB));
    const authB = await engine.authorizeUpload({ clipId: firstB.id, videoPath: pickedB.videoPath });
    check('bug1605-authorize-B-first', authB.ok === true, JSON.stringify(authB));
    const commitB = await engine.commitUpload({
        clipId: firstB.id, videoPath: pickedB.videoPath, videoId: 'b-first',
        url: 'https://youtu.be/b-first', title: 'Upload B',
        description: 'first line\nsecond line', channelId: 'gmail-B', privacy: 'public'
    });
    check('bug1605-commit-B-first', commitB.ok === true && commitB.idempotent === false, JSON.stringify(commitB));
    check('bug1605-upload-log-grows', readState(ctx.root).uploadLog.length === aClips.length + 1,
        `logs=${readState(ctx.root).uploadLog.length}`);
    check('bug1605-B-log-video-id', readState(ctx.root).uploadLog.some((r) => r.videoId === 'b-first' &&
        r.sourceVideoId === 'vid-b-cross'), JSON.stringify(readState(ctx.root).uploadLog));
}

// BUG-1606: the inflight slot must be reserved before the async hash.
async function concurrentAuthorize() {
    const ctx = await setupClips('bug1606', [{ id: 'vid-1606', title: 'Concurrent Source', duration: 200 }]);
    const picked = await engine.pickClip();
    check('bug1606-setup-pick', picked.ok === true, JSON.stringify(picked));
    const [first, second] = await Promise.all([
        engine.authorizeUpload({ clipId: picked.clipId, videoPath: picked.videoPath }),
        engine.authorizeUpload({ clipId: picked.clipId, videoPath: picked.videoPath })
    ]);
    check('bug1606-exactly-one-succeeds', Number(first.ok === true) + Number(second.ok === true) === 1,
        JSON.stringify([first, second]));
    check('bug1606-other-is-duplicate', [first, second].some((r) => r.ok === false && r.code === 'duplicate-upload'),
        JSON.stringify([first, second]));
    engine.releaseUpload({ clipId: picked.clipId });
    check('bug1606-release-allows-retry', (await engine.authorizeUpload({
        clipId: picked.clipId, videoPath: picked.videoPath
    })).ok === true);
    engine.releaseUpload({ clipId: picked.clipId });
}

// BUG-1607: a manual upload has no clipId, so its inflight key is the hash.
async function manualUploadRetry() {
    const root = freshRoot('bug1607');
    engine.setTestHooks(null);
    engine.setTestHooks({ root, now: FIXED_NOW });
    const file = path.join(root, 'manual-upload.mp4');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'manual-upload-content-1607');
    const first = await engine.authorizeUpload({ videoPath: file });
    check('bug1607-first-authorize', first.ok === true && !!first.hash, JSON.stringify(first));
    const blocked = await engine.authorizeUpload({ videoPath: file });
    check('bug1607-blocked-while-inflight', blocked.ok === false && blocked.code === 'duplicate-upload', JSON.stringify(blocked));
    const released = engine.releaseUpload({ videoPath: file });
    check('bug1607-release-ok', released.ok === true, JSON.stringify(released));
    const retry = await engine.authorizeUpload({ videoPath: file });
    check('bug1607-retry-after-failure', retry.ok === true && retry.hash === first.hash, JSON.stringify(retry));
    engine.releaseUpload({ videoPath: file });
    const again = await engine.authorizeUpload({ videoPath: file });
    check('bug1607-repeat-release-works', again.ok === true, JSON.stringify(again));
    engine.releaseUpload({ videoPath: file });
}

// BUG-1612: pickClip() must honour the random hook, not always pick index 0.
async function pickClipRandomness() {
    const ctx = await setupClips('bug1612', [{ id: 'vid-1612', title: 'Random Pick Source', duration: 800 }], {
        probeDuration: 800
    });
    const ids = readState(ctx.root).clips.map((c) => c.id);
    check('bug1612-three-or-more-clips', ids.length >= 3, `count=${ids.length}`);
    engine.setTestHooks({ random: () => 0.9 });
    const high = await engine.pickClip();
    const highIndex = ids.indexOf(high.clipId);
    check('bug1612-high-random-non-first', high.ok === true && highIndex > 0,
        `${highIndex}/${JSON.stringify(high)}`);
    engine.setTestHooks({ random: () => 0.1 });
    const low = await engine.pickClip();
    check('bug1612-different-random-different-clip', low.ok === true && low.clipId !== high.clipId,
        `${high.clipId}/${low.clipId}`);
}

function wiringAndUploadOrder() {
    const fsMain = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    const fsPreload = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
    const fsUi = fs.readFileSync(path.join(ROOT, 'src', 'app', 'assets', 'js', 'youtube-channels.js'), 'utf8');
    ['ytc-clips-state', 'ytc-clips-source-save', 'ytc-clips-pick', 'ytc-clips-prefs-save'].forEach((name) => {
        check(`ipc-${name}`, fsMain.includes(`'${name}'`));
    });
    ['ytcClipsState', 'ytcClipsSourceSave', 'ytcClipsPick', 'ytcClipsPrefsSave', 'openFolder'].forEach((name) => {
        check(`bridge-${name}`, new RegExp(`\\b${name}\\s*:`).test(fsPreload));
    });
    check('ui-source-url-input', /id="ytc-clips-source-url"/.test(fsUi));
    check('ui-remaining-count', /id="ytc-clips-remaining"/.test(fsUi));
    check('ui-pick-random-action', /data-ytc-action="clips-pick-random"/.test(fsUi));
    check('ui-storage-reveal-action', /data-ytc-action="clips-storage-reveal"/.test(fsUi));
    check('ui-no-clip-list', !/ytc-clip-list|clip-list|data-ytc-clip-id|id="ytc-clips-list"/.test(fsUi));
    check('ui-count-only-copy', /Only the remaining count is shown/.test(fsUi));

    const manager = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'), 'utf8');
    const start = manager.indexOf('async function networkUploadVideo(');
    const end = manager.indexOf('\nasync function ', start + 10);
    const body = manager.slice(start, end > start ? end : start + 6000);
    const atAuth = body.indexOf('.authorizeUpload(');
    const atUpload = body.indexOf('pureHttpUpload(');
    const atCommit = body.indexOf('.commitUpload(');
    const atRelease = body.indexOf('.releaseUpload(');
    check('upload-authorize-exists', atAuth >= 0);
    check('upload-authorize-before-network', atAuth >= 0 && atUpload > atAuth, `${atAuth}/${atUpload}`);
    check('upload-duplicate-short-circuit', /authorization\.ok === false/.test(body.slice(atAuth, atUpload)));
    check('upload-commit-after-success', atCommit > atUpload, `${atUpload}/${atCommit}`);
    // releaseClip() must be invoked on the upload failure path itself — i.e.
    // after pureHttpUpload() and before commitUpload() — not just somewhere in
    // the function (the authorize-error branch alone is not enough).
    const failurePath = body.slice(atUpload, atCommit);
    check('upload-release-on-failure', atRelease >= 0 && /releaseClip\(\)/.test(failurePath), `${atUpload}/${atCommit}`);
    check('upload-release-passes-video-path', /releaseUpload\(\{ clipId, videoPath \}\)/.test(body));
    check('upload-passes-clip-id', /authorizeUpload\(\{ clipId, videoPath \}\)/.test(body) && /commitUpload\(\{[\s\S]*?clipId,/.test(body));
}

(async () => {
    try {
        await sourceValidation();
        await selectionAndPlan();
        await metadataOnDemand();
        await globalDuplicateAndPrivacy();
        await privacyPrefsSave();
        await exhaustionAndNextVideo();
        await clipIdsAcrossVideos();
        await concurrentAuthorize();
        await manualUploadRetry();
        await pickClipRandomness();
        wiringAndUploadOrder();
    } catch (e) {
        fail++;
        console.log('FAIL harness-exception — ' + (e && e.stack || e));
    } finally {
        engine.setTestHooks(null);
        for (const root of roots) {
            try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) { /* temp only */ }
        }
    }
    console.log('---');
    console.log(`PASS ${pass}`);
    console.log(`FAIL ${fail}`);
    process.exit(fail ? 1 : 0);
})();
