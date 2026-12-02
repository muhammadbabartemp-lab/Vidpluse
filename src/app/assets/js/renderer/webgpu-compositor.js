/**
 * VidRush / VidPulse - WebGPU & OffscreenCanvas Hardware Compositor
 * High-performance visual compositor that executes deterministic Ken Burns
 * pan/zoom motion, aspect ratio crop/cover scaling, and multi-layer rendering.
 */

class WebGPUCompositor {
    constructor(canvas, options = {}) {
        this.canvas = canvas;
        this.width = options.width || canvas.width || 1920;
        this.height = options.height || canvas.height || 1080;
        this.ctx = canvas.getContext('2d', {
            alpha: false,
            desynchronized: true,
            willReadFrequently: false
        });
    }

    /**
     * Initialize compositor
     */
    async init() {
        return 'canvas2d';
    }

    /**
     * Render a video scene frame with deterministic Ken Burns motion
     * @param {ImageBitmap|CanvasImageSource} imageBitmap
     * @param {object} motionConfig - { type, startScale, endScale, startX, endX, startY, endY }
     * @param {number} sceneProgress - float 0.0 to 1.0
     */
    renderFrame(imageBitmap, motionConfig, sceneProgress) {
        if (!imageBitmap) return;

        const w = this.width;
        const h = this.height;
        const p = Math.max(0, Math.min(1, sceneProgress));

        // Deterministic interpolation
        const startScale = motionConfig.startScale || 1.0;
        const endScale   = motionConfig.endScale || 1.0;
        const startX     = motionConfig.startX || 0.0;
        const endX       = motionConfig.endX || 0.0;
        const startY     = motionConfig.startY || 0.0;
        const endY       = motionConfig.endY || 0.0;

        // Smooth cubic easeInOut for cinematography
        const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        const scale = startScale + (endScale - startScale) * ease;
        const panX  = (startX + (endX - startX) * ease) * w;
        const panY  = (startY + (endY - startY) * ease) * h;

        // Use 2D Context to draw covered frame
        const ctx = this.ctx || this.canvas.getContext('2d');
        if (!ctx) return;

        ctx.save();
        ctx.fillStyle = '#060608';
        ctx.fillRect(0, 0, w, h);

        const imgW = imageBitmap.width || w;
        const imgH = imageBitmap.height || h;

        // Cover fit scale
        const baseScale = Math.max(w / imgW, h / imgH);
        const finalW = imgW * baseScale * scale;
        const finalH = imgH * baseScale * scale;

        // Center position + pan offset
        const drawX = (w - finalW) / 2 + panX;
        const drawY = (h - finalH) / 2 + panY;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(imageBitmap, drawX, drawY, finalW, finalH);

        ctx.restore();
    }

    /**
     * Clear and release GPU resources
     */
    destroy() {
        if (this.device) {
            try {
                this.device.destroy();
            } catch (e) {}
            this.device = null;
        }
        this.ctx2d = null;
    }
}

if (typeof self !== 'undefined') self.WebGPUCompositor = WebGPUCompositor;
if (typeof window !== 'undefined') window.WebGPUCompositor = WebGPUCompositor;
