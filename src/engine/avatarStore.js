/**
 * VidPulse AI Desktop - Presenter avatars
 *  - locally cached avatar clips in ~/.vidpulse-studio/avatars; no website list is contacted in
 *    this local-only build (a new upload of the same avatar replaces the cached copy)
 *  - the voice of the user's own avatar video, taken out as the voiceover
 */

const fs = require('fs');
const path = require('path');
const config = require('../../config');
const AssetManager = require('./assetManager');
const { ffmpegPath, ffprobePath } = require('../utils/binaries');
const { execFile } = require('child_process');

const CACHE_DIR = path.join(config.paths.userData, 'avatars');

const run = (bin, args, timeout = 300000) => new Promise((resolve, reject) => {
    execFile(bin, args, { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) reject(new Error((stderr || err.message).toString().trim().split(/\r?\n/).slice(-2).join(' ')));
        else resolve(String(stdout || ''));
    });
});

class AvatarStore {
    static cachePath(avatar) {
        const ext = (path.extname(String(avatar.url || '').split('?')[0]) || '.mp4').toLowerCase();
        return path.join(CACHE_DIR, `avatar_${Number(avatar.id)}_${String(avatar.version || 'v1').replace(/[^a-z0-9]/gi, '')}${ext}`);
    }

    static cached(avatar) {
        const p = AvatarStore.cachePath(avatar);
        return fs.existsSync(p) && fs.statSync(p).size > 1000 ? p : null;
    }

    /** Local cached avatars: [{ id, name, url, version, localPath }] — no network in local-only mode. */
    static async list() {
        try {
            if (!fs.existsSync(CACHE_DIR)) return [];
            return fs.readdirSync(CACHE_DIR)
                .filter(name => /^avatar_\d+_/i.test(name) && /\.(mp4|webm|mov|avi|mkv)$/i.test(name))
                .map(name => {
                    const id = Number((name.match(/^avatar_(\d+)_/) || [])[1] || 0);
                    const localPath = path.join(CACHE_DIR, name);
                    return { id, name: name.replace(/^avatar_\d+_/, '').replace(/\.[^.]+$/, ''), version: 'local', url: '', localPath };
                });
        } catch (e) {
            return [];
        }
    }

    /** Local copy of an admin avatar: downloaded the first time, then reused */
    static async ensureLocal(avatar) {
        if (!avatar || !avatar.id || !avatar.url) throw new Error('No avatar selected');
        const have = AvatarStore.cached(avatar);
        if (have) return have;
        fs.mkdirSync(CACHE_DIR, { recursive: true });
        const dest = AvatarStore.cachePath(avatar);
        await AssetManager.downloadFile(avatar.url, dest, 180000);
        if (!fs.existsSync(dest) || fs.statSync(dest).size < 1000) throw new Error('The avatar could not be downloaded');
        // Older versions of this avatar are no longer needed
        for (const f of fs.readdirSync(CACHE_DIR)) {
            if (f.startsWith(`avatar_${Number(avatar.id)}_`) && path.join(CACHE_DIR, f) !== dest) fs.rmSync(path.join(CACHE_DIR, f), { force: true });
        }
        return dest;
    }

    /** { duration, width, height, hasAudio } of a video file */
    static async probe(file) {
        const out = await run(ffprobePath, ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file], 30000);
        const data = JSON.parse(out || '{}');
        const v = (data.streams || []).find(s => s.codec_type === 'video');
        return {
            duration: parseFloat(data.format && data.format.duration) || 0,
            width: v ? v.width : 0,
            height: v ? v.height : 0,
            hasVideo: !!v,
            hasAudio: (data.streams || []).some(s => s.codec_type === 'audio'),
        };
    }

    /** The voice of the user's avatar video, as an MP3 voiceover */
    static async extractVoice(videoPath, outPath) {
        const info = await AvatarStore.probe(videoPath);
        if (!info.hasVideo) throw new Error('The avatar file is not a readable video.');
        if (!info.hasAudio) throw new Error('Your avatar video has no sound. Use a video where the avatar speaks, or paste a script and pick a voice.');
        await run(ffmpegPath, ['-y', '-v', 'error', '-i', videoPath, '-vn', '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-q:a', '2', outPath], 600000);
        if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 1000) throw new Error('The voice could not be taken from your avatar video.');
        return outPath;
    }
}

module.exports = AvatarStore;
