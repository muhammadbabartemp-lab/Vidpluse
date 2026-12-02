/**
 * VidRush / VidPulse - Subtitle & Kinetic Caption Rasterizer
 * Accurately replicates SubtitleService.php ASS subtitle formatting,
 * kinetic word-by-word highlighting, outline strokes, shadows, and positioning.
 */

class SubtitleDrawer {
    constructor(canvas, styleConfig = {}) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.style = {
            font_family:      styleConfig.font_family || 'Impact',
            font_size:        styleConfig.font_size || 72,
            font_weight:      styleConfig.font_weight || 'bold',
            font_color:       styleConfig.font_color || '#FFFFFF',
            stroke_color:     styleConfig.stroke_color || '#000000',
            stroke_width:     styleConfig.stroke_width !== undefined ? styleConfig.stroke_width : 5,
            shadow_color:     styleConfig.shadow_color || 'rgba(0,0,0,0.85)',
            shadow_blur:      styleConfig.shadow_blur || 10,
            highlight_color:  styleConfig.highlight_color || '#FFE500',
            highlight_stroke: styleConfig.highlight_stroke || '#FF4500',
            animation:        styleConfig.animation || 'pop',
            position:         styleConfig.position || 'bottom-center',
            uppercase:        styleConfig.uppercase !== undefined ? styleConfig.uppercase : 1,
            back_color:       styleConfig.back_color || '#000000',
            back_alpha:       styleConfig.back_alpha || 0.0,
            border_style:     styleConfig.border_style || 1
        };
    }

    /**
     * Draw subtitles onto canvas for exact timestamp t
     * @param {number} t - Current timestamp in seconds
     * @param {Array<{word: string, start: number, end: number}>} allWords - Word list with timestamps
     */
    draw(t, allWords) {
        if (!allWords || allWords.length === 0) return;
        const ctx = this.ctx;
        if (!ctx) return;

        // 1. Find active phrase/chunk (group of 3-5 words surrounding current time t)
        let activeWordIdx = -1;
        for (let i = 0; i < allWords.length; i++) {
            if (t >= allWords[i].start && t < allWords[i].end) {
                activeWordIdx = i;
                break;
            }
        }

        // If between words within a short gap (< 0.4s), keep previous word
        if (activeWordIdx === -1) {
            for (let i = 0; i < allWords.length; i++) {
                if (t >= allWords[i].end && (i === allWords.length - 1 || t < allWords[i + 1].start)) {
                    if (t - allWords[i].end < 0.4) {
                        activeWordIdx = i;
                    }
                    break;
                }
            }
        }

        if (activeWordIdx === -1) return;

        // Group into a 4-word window chunk
        const chunkSize = 4;
        const chunkStartIdx = Math.floor(activeWordIdx / chunkSize) * chunkSize;
        const chunkWords = allWords.slice(chunkStartIdx, chunkStartIdx + chunkSize);

        if (chunkWords.length === 0) return;

        const w = this.canvas.width;
        const h = this.canvas.height;
        const s = this.style;

        // Compute proportional font size relative to 1080p base
        const scaleFactor = Math.min(w, h) / 1080;
        const fontSize = Math.round(s.font_size * scaleFactor);

        ctx.save();
        // High visibility kinetic font with universal fallback stack
        const fontFamily = s.font_family ? `"${s.font_family}", ` : '';
        ctx.font = `${s.font_weight || 'bold'} ${fontSize}px ${fontFamily}"Impact", "Arial Black", "Trebuchet MS", "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Measure word widths and total chunk width
        const measuredWords = chunkWords.map(cw => {
            const rawText = s.uppercase ? cw.word.toUpperCase() : cw.word;
            const width = ctx.measureText(rawText).width;
            return {
                ...cw,
                text: rawText,
                width: width
            };
        });

        const spaceWidth = ctx.measureText(' ').width;
        const totalTextWidth = measuredWords.reduce((acc, mw) => acc + mw.width, 0) + (measuredWords.length - 1) * spaceWidth;

        // Compute Y Position based on setting
        let posY = h * 0.82; // Default bottom-center (82% height)
        if (s.position === 'center') {
            posY = h * 0.5;
        } else if (s.position === 'top-center' || s.position === 'top') {
            posY = h * 0.18;
        }

        // Start X to center the phrase
        let posX = (w - totalTextWidth) / 2;

        // Draw each word in the active phrase
        for (let i = 0; i < measuredWords.length; i++) {
            const mw = measuredWords[i];
            const isWordActive = (t >= mw.start && t <= mw.end + 0.05);

            ctx.save();

            // Word Animation (Pop/Scale pulse on active word)
            let wordScale = 1.0;
            if (isWordActive && s.animation === 'pop') {
                const wordProg = Math.max(0, Math.min(1, (t - mw.start) / Math.max(0.05, mw.end - mw.start)));
                wordScale = 1.0 + 0.15 * Math.sin(wordProg * Math.PI);
            } else if (isWordActive && s.animation === 'bounce') {
                const wordProg = Math.max(0, Math.min(1, (t - mw.start) / Math.max(0.05, mw.end - mw.start)));
                wordScale = 1.0 + 0.20 * Math.max(0, 1 - wordProg * 2);
            }

            const wordCenterX = posX + mw.width / 2;
            const wordCenterY = posY;

            ctx.translate(wordCenterX, wordCenterY);
            if (wordScale !== 1.0) {
                ctx.scale(wordScale, wordScale);
            }

            // Select colors (Active highlighted vs Normal)
            const fillColor   = isWordActive ? s.highlight_color : s.font_color;
            const strokeColor = isWordActive ? s.highlight_stroke : s.stroke_color;
            const strokeWidth = (s.stroke_width !== undefined ? s.stroke_width : 6) * scaleFactor;

            // 1. Drop Shadow & Stroke Outline
            if (strokeWidth > 0) {
                if (s.shadow_blur > 0) {
                    ctx.shadowColor = s.shadow_color || 'rgba(0,0,0,0.9)';
                    ctx.shadowBlur = (s.shadow_blur || 10) * scaleFactor;
                    ctx.shadowOffsetX = 3 * scaleFactor;
                    ctx.shadowOffsetY = 4 * scaleFactor;
                }
                ctx.strokeStyle = strokeColor;
                ctx.lineWidth = strokeWidth;
                ctx.lineJoin = 'round';
                ctx.miterLimit = 2;
                ctx.strokeText(mw.text, 0, 0);
            }

            // 2. Fill Text
            ctx.shadowColor = 'transparent';
            ctx.fillStyle = fillColor;
            ctx.fillText(mw.text, 0, 0);

            ctx.restore();

            posX += mw.width + spaceWidth;
        }

        ctx.restore();
    }
}

if (typeof self !== 'undefined') self.SubtitleDrawer = SubtitleDrawer;
if (typeof window !== 'undefined') window.SubtitleDrawer = SubtitleDrawer;
