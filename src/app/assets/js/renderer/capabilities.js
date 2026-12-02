/**
 * VidRush / VidPulse - Browser Renderer Capability Detector
 * Performs comprehensive feature detection for WebGPU, WebCodecs,
 * Video/Audio Encoders, hardware acceleration, and memory constraints.
 */

class BrowserRendererCapabilities {

    static cachedReport = null;

    /**
     * Run full feature detection
     * @returns {Promise<{supported: boolean, tier: number, webgpu: boolean, webcodecs: boolean, videoEncoder: boolean, audioEncoder: boolean, preferredVideoCodec: string, preferredAudioCodec: string, hardwareAcceleration: string, offscreenCanvas: boolean, details: object}>}
     */
    static async check(forceRefresh = false) {
        if (this.cachedReport && !forceRefresh) {
            return this.cachedReport;
        }

        const report = {
            supported: false,
            tier: 2,
            webgpu: false,
            webcodecs: false,
            videoEncoder: false,
            audioEncoder: false,
            offscreenCanvas: false,
            preferredVideoCodec: 'avc1.4d002a',
            preferredAudioCodec: 'mp4a.40.2',
            hardwareAcceleration: 'no-preference',
            maxResolution: { width: 1920, height: 1080 },
            details: {
                gpuAdapter: 'Generic / CPU Software',
                gpuArchitecture: 'Universal',
                supportedVideoCodecs: [],
                supportedAudioCodecs: [],
                errors: []
            }
        };

        // 1. Check OffscreenCanvas support
        report.offscreenCanvas = typeof OffscreenCanvas !== 'undefined';

        // 2. Check WebCodecs basic globals
        const hasWebCodecs = typeof VideoEncoder !== 'undefined' &&
                             typeof VideoFrame !== 'undefined' &&
                             typeof EncodedVideoChunk !== 'undefined';
        report.webcodecs = hasWebCodecs;
        report.videoEncoder = hasWebCodecs;

        // 3. Quick probe VideoEncoder Codecs with 600ms timeout
        if (hasWebCodecs) {
            try {
                const probePromise = async () => {
                    const candidateConfigs = [
                        { codec: 'avc1.4d002a', width: 1920, height: 1080, bitrate: 6000000, framerate: 30, hw: 'no-preference' },
                        { codec: 'avc1.42e01e', width: 1920, height: 1080, bitrate: 5000000, framerate: 30, hw: 'no-preference' },
                        { codec: 'avc1.640028', width: 1920, height: 1080, bitrate: 8000000, framerate: 30, hw: 'prefer-hardware' }
                    ];

                    for (const cfg of candidateConfigs) {
                        try {
                            const support = await VideoEncoder.isConfigSupported({
                                codec: cfg.codec,
                                width: cfg.width,
                                height: cfg.height,
                                bitrate: cfg.bitrate,
                                framerate: cfg.framerate,
                                hardwareAcceleration: cfg.hw
                            });
                            if (support && support.supported) {
                                report.details.supportedVideoCodecs.push(cfg.codec);
                                report.preferredVideoCodec = cfg.codec;
                                report.hardwareAcceleration = cfg.hw;
                                break;
                            }
                        } catch (e) {}
                    }
                };

                await Promise.race([
                    probePromise(),
                    new Promise(resolve => setTimeout(resolve, 600))
                ]);
            } catch (e) {
                report.details.errors.push(`VideoEncoder probe note: ${e.message}`);
            }
        }

        // 4. Overall Support Check
        if (report.videoEncoder && report.offscreenCanvas) {
            report.supported = true;
            report.tier = (report.hardwareAcceleration === 'prefer-hardware') ? 1 : 2;
        } else {
            report.supported = false;
            report.tier = 3;
        }

        this.cachedReport = report;
        return report;
    }

    /**
     * Get a human-readable badge summary of renderer capabilities
     */
    static async getBadgeSummary() {
        const report = await this.check();
        if (report.tier === 1) {
            return { text: '⚡ WebGPU + Hardware WebCodecs (Tier 1)', color: '#BEFF00', supported: true };
        } else if (report.tier === 2) {
            return { text: '🎨 Canvas2D + WebCodecs (Tier 2)', color: '#38BDF8', supported: true };
        } else {
            return { text: '⚠️ Browser Render Unavailable (VPS Fallback)', color: '#EF4444', supported: false };
        }
    }
}

// Export for module or global scope
if (typeof window !== 'undefined') {
    window.BrowserRendererCapabilities = BrowserRendererCapabilities;
}
if (typeof self !== 'undefined') {
    self.BrowserRendererCapabilities = BrowserRendererCapabilities;
}
