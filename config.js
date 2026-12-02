/**
 * VidPulse AI Desktop - Configuration
 */
const path = require('path');
const os = require('os');
const binaries = require('./src/utils/binaries');

module.exports = {
    appName: 'VidPulse AI Studio',
    appVersion: require('./package.json').version,
    // LOCAL-ONLY: the desktop app never talks to a remote backend. The VIDPULSE_API_URL
    // override is intentionally ignored (in packaged and dev mode) so no build can be
    // pointed back at the old website. The value stays a string for API compatibility.
    apiBaseUrl: 'local://offline',
    localFallbackUrl: 'http://localhost/vidrush3',
    
    // Local Engine Paths
    paths: {
        userData: path.join(os.homedir(), '.vidpulse-studio'),
        temp: path.join(os.homedir(), '.vidpulse-studio', 'temp'),
        output: path.join(os.homedir(), 'Videos', 'VidPulse'),
        models: path.join(__dirname, 'bin', 'vosk-model'),
        voicesJson: path.join(__dirname, 'src', 'speechma_voices.json')
    },
    
    // Bundled native binaries (see src/utils/binaries.js)
    ffmpeg: {
        binaryPath: binaries.ffmpegPath,
        ffprobePath: binaries.ffprobePath
    },
    whisper: {
        cliPath: binaries.whisperCliPath,
        modelPath: binaries.whisperModelPath
    },

    // Default Rendering Settings
    render: {
        defaultFps: 30,
        preset: 'ultrafast',
        crf: 22,
        threads: 0 // auto-detect max CPU threads
    }
};
