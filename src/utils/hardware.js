/**
 * VidPulse AI Desktop - Hardware & Accelerator Detection
 * Probes CPU, memory and which FFmpeg H.264 encoders really work on this PC. GPU encoders are
 * test-encoded with the exact settings the renderer uses (a driver may accept a tiny default
 * test and still reject the real settings), and the result is remembered between launches.
 * An encoder that fails during a real render is remembered as broken too.
 */

const { execFileSync, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ffmpegPath } = require('./binaries');

// Encoder settings shared with the renderer. Scene clips are the final picture (the last step
// only joins them), so these aim for good quality at a sensible file size.
const ENCODER_ARGS = {
    h264_nvenc: ['-preset', 'p3', '-rc', 'vbr', '-cq', '21', '-b:v', '0'],
    h264_amf: ['-quality', 'speed', '-rc', 'cqp', '-qp_i', '21', '-qp_p', '22'],
    h264_qsv: ['-preset', 'veryfast', '-global_quality', '22'],
    libx264: ['-preset', 'veryfast', '-crf', '21']
};
// Weak CPUs without a working GPU encoder: faster x264 settings (ultrafast files are ~3x bigger)
const LIBX264_LOW = ['-preset', 'superfast', '-crf', '22'];
const GPU_ENCODERS = ['h264_nvenc', 'h264_amf', 'h264_qsv'];
const CACHE_DAYS = 30;

/**
 * Pure GPU/CPU policy shared by the UI and the render path (CONTRACT.md ROUND 29).
 * `settings` is a video-settings object (gpuEnabled defaults to true when absent); `info` is the
 * object returned by getSystemInfo (availableEncoders plus cores/cpuCores). No Electron, no probes,
 * no mutation of either argument.
 */
function hardwarePolicy(settings, info) {
    const src = settings && typeof settings === 'object' ? settings : null;
    const gpuEnabled = (!src || src.gpuEnabled === undefined || src.gpuEnabled === null)
        ? true
        : src.gpuEnabled === true;

    const hw = info && typeof info === 'object' ? info : null;
    const encoders = hw && Array.isArray(hw.availableEncoders) ? hw.availableEncoders : [];
    const hasGpu = GPU_ENCODERS.some((e) => encoders.indexOf(e) !== -1);
    const useGpu = gpuEnabled && hasGpu;

    // getSystemInfo exposes cpuCores; accept `cores` too so the helper also works with the plain
    // info object named in the contract and with test fixtures.
    const rawCores = hw ? (hw.cores !== undefined && hw.cores !== null ? hw.cores : hw.cpuCores) : 0;
    const cores = Math.max(0, Math.floor(Number(rawCores) || 0));
    // GPU encoding leaves CPU headroom; CPU-only rendering uses every detected core.
    const cpuThreads = useGpu ? Math.max(2, Math.floor(cores / 2)) : cores;

    const statusLabel = !gpuEnabled ? 'GPU off' : (useGpu ? 'GPU on' : 'GPU unavailable');
    return { gpuEnabled, hasGpu, useGpu, statusLabel, cpuThreads };
}

function cacheFile() {
    return path.join(os.homedir(), '.vidpulse-studio', 'encoder-check.json');
}

class HardwareDetector {
    static cachedInfo = null;

    /**
     * Hardware specs, the speed tier and the best working encoder
     */
    static getSystemInfo() {
        if (this.cachedInfo) return this.cachedInfo;

        const cpus = os.cpus();
        const totalMemGb = Math.round(os.totalmem() / (1024 * 1024 * 1024));
        const freeMemGb = Math.round(os.freemem() / (1024 * 1024 * 1024));
        const cpuModel = cpus.length > 0 ? cpus[0].model : 'Generic CPU';
        const cpuCores = cpus.length;   // logical cores

        let ffmpegAvailable = false;
        let ffmpegVersion = '';
        let encoderResults = {};
        try {
            const versionOutput = execFileSync(ffmpegPath, ['-version'], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, timeout: 15000 });
            ffmpegAvailable = true;
            const match = versionOutput.match(/ffmpeg version ([^\s]+)/i);
            if (match) ffmpegVersion = match[1];
            // Test encodes run in the background (ensureEncoders); until then only the CPU encoder is offered
            encoderResults = HardwareDetector.loadEncoderResults(ffmpegVersion) || {};
        } catch (err) {
            console.warn('[HardwareDetector] FFmpeg probe error:', err.message);
        }

        const availableEncoders = [...GPU_ENCODERS.filter(e => encoderResults[e]), 'libx264'];
        // low: 4 or fewer threads or under 6 GB (typical older/budget laptops); high: 8+ threads and 12+ GB
        const tier = (cpuCores <= 4 || totalMemGb < 6) ? 'low' : (cpuCores >= 8 && totalMemGb >= 12 ? 'high' : 'mid');

        this.cachedInfo = {
            encodersChecked: !!HardwareDetector.loadEncoderResults(ffmpegVersion),
            cpuModel,
            cpuCores,
            totalMemGb,
            freeMemGb,
            ffmpegAvailable,
            ffmpegVersion,
            availableEncoders,
            bestEncoder: availableEncoders[0],
            tier
        };
        return this.cachedInfo;
    }

    /**
     * Test the GPU encoders once (without blocking the app) and remember the result
     */
    static async ensureEncoders() {
        const info = HardwareDetector.getSystemInfo();
        if (info.encodersChecked || !info.ffmpegAvailable) return info;
        if (!HardwareDetector.checking) {
            HardwareDetector.checking = (async () => {
                const results = {};
                for (const encoder of GPU_ENCODERS) results[encoder] = await HardwareDetector.encoderWorksAsync(encoder);
                HardwareDetector.saveEncoderResults(info.ffmpegVersion, results);
                info.availableEncoders = [...GPU_ENCODERS.filter(e => results[e]), 'libx264'];
                info.bestEncoder = info.availableEncoders[0];
                info.encodersChecked = true;
            })().finally(() => { HardwareDetector.checking = null; });
        }
        await HardwareDetector.checking;
        return info;
    }

    /** Test-encode 20 frames at 1280x720 with the renderer's real settings */
    static encoderWorksAsync(encoder) {
        return new Promise((resolve) => {
            execFile(ffmpegPath, [
                '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30',
                '-frames:v', '20', '-c:v', encoder, ...ENCODER_ARGS[encoder], '-pix_fmt', 'yuv420p', '-f', 'null', '-'
            ], { timeout: 12000, windowsHide: true }, (err) => resolve(!err));
        });
    }

    /**
     * Encoder arguments for a codec on this PC. Without a bitrate this is exactly the old quality
     * setting (CRF/CQP), so callers that do not pass one keep the previous rendering behaviour.
     * With a valid kbps a fixed video bitrate is used instead; quality flags that conflict with
     * -b:v are deliberately absent.
     */
    static encoderArgs(encoder, kbps = null) {
        const rate = Number(kbps);
        if (!Number.isInteger(rate) || rate < 200 || rate > 10000) {
            if (encoder === 'libx264' && HardwareDetector.getSystemInfo().tier === 'low') return LIBX264_LOW;
            return ENCODER_ARGS[encoder] || ENCODER_ARGS.libx264;
        }
        const bitrate = ['-b:v', `${rate}k`];
        const key = ENCODER_ARGS[encoder] ? encoder : 'libx264';
        switch (key) {
            case 'h264_nvenc': return ['-preset', 'p3', '-rc', 'vbr', ...bitrate];
            case 'h264_amf': return ['-quality', 'speed', '-rc', 'cbr', ...bitrate];
            case 'h264_qsv': return ['-preset', 'veryfast', ...bitrate];
            default:
                return ['-preset', HardwareDetector.getSystemInfo().tier === 'low' ? 'superfast' : 'veryfast', ...bitrate];
        }
    }

    /**
     * A GPU encoder failed or froze in a real render: never pick it again on this PC
     */
    static markEncoderBroken(encoder) {
        if (!GPU_ENCODERS.includes(encoder)) return;
        const info = HardwareDetector.getSystemInfo();
        const results = HardwareDetector.loadEncoderResults(info.ffmpegVersion) || {};
        results[encoder] = false;
        HardwareDetector.saveEncoderResults(info.ffmpegVersion, results);
        info.availableEncoders = info.availableEncoders.filter(e => e !== encoder);
        info.bestEncoder = info.availableEncoders[0] || 'libx264';
    }

    static loadEncoderResults(ffmpegVersion) {
        try {
            const data = JSON.parse(fs.readFileSync(cacheFile(), 'utf8'));
            const fresh = Date.now() - (data.checkedAt || 0) < CACHE_DAYS * 86400000;
            if (data.ffmpegVersion === ffmpegVersion && fresh && data.results) return data.results;
        } catch (e) { /* first run */ }
        return null;
    }

    static saveEncoderResults(ffmpegVersion, results) {
        try {
            fs.mkdirSync(path.dirname(cacheFile()), { recursive: true });
            fs.writeFileSync(cacheFile(), JSON.stringify({ ffmpegVersion, results, checkedAt: Date.now() }));
        } catch (e) { /* not fatal */ }
    }
}

HardwareDetector.ENCODER_ARGS = ENCODER_ARGS;
HardwareDetector.hardwarePolicy = hardwarePolicy;
module.exports = HardwareDetector;
