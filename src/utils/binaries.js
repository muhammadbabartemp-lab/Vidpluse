/**
 * VidPulse AI Desktop - Bundled Native Binary Resolver
 * Locates the FFmpeg / FFprobe / whisper.cpp binaries shipped with the app.
 *
 * Layout (same in dev and packaged builds):
 *   bin/ffmpeg/ffmpeg.exe, bin/ffmpeg/ffprobe.exe
 *   bin/whisper/whisper-cli.exe (+ DLLs), bin/whisper/models/ggml-base-q5_1.bin
 *
 * Packaged: <install>/resources/bin (copied outside app.asar so the exes can run).
 * Dev:      software/bin (populated by `npm run fetch-binaries`).
 */

const fs = require('fs');
const path = require('path');

const WHISPER_MODEL_FILE = 'ggml-base-q5_1.bin';

function resolveBinRoot() {
    if (process.resourcesPath) {
        const packaged = path.join(process.resourcesPath, 'bin');
        if (fs.existsSync(packaged)) return packaged;
    }
    return path.join(__dirname, '..', '..', 'bin');
}

const binRoot = resolveBinRoot();
const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);

// Bundled binary if present, otherwise an env override or the system PATH
function pick(bundledPath, envVar, systemName) {
    if (fs.existsSync(bundledPath)) return bundledPath;
    return process.env[envVar] || systemName;
}

const ffmpegPath = pick(path.join(binRoot, 'ffmpeg', exe('ffmpeg')), 'FFMPEG_PATH', 'ffmpeg');
const ffprobePath = pick(path.join(binRoot, 'ffmpeg', exe('ffprobe')), 'FFPROBE_PATH', 'ffprobe');
const whisperCliPath = pick(path.join(binRoot, 'whisper', exe('whisper-cli')), 'WHISPER_CLI_PATH', null);
const whisperModelPath = pick(path.join(binRoot, 'whisper', 'models', WHISPER_MODEL_FILE), 'WHISPER_MODEL_PATH', null);

function isWhisperAvailable() {
    return !!(whisperCliPath && whisperModelPath && fs.existsSync(whisperCliPath) && fs.existsSync(whisperModelPath));
}

module.exports = {
    binRoot,
    ffmpegPath,
    ffprobePath,
    whisperCliPath,
    whisperModelPath,
    WHISPER_MODEL_FILE,
    isWhisperAvailable
};
