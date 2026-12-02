/**
 * VidPulse AI Desktop - Kinetic ASS Subtitle Engine
 * One-line, word-synchronized captions: the spoken word is highlighted while the rest of the
 * phrase stays on screen. Styling comes from captionStyle.js (shared with the editor preview).
 */

const fs = require('fs');
const path = require('path');
const { resolveCaptionStyle, toAss, gradientAt, FONT_DIR } = require('./captionStyle');
// Non-Latin captions: script detection, grapheme counting
let LS = null;
try { LS = require('./languageSupport'); } catch (e) { LS = null; }
// Right-to-left mark: makes libass pick an RTL base direction for Urdu/Arabic/Hebrew lines
const RLM = '\u200F';

// Shortest time a highlighted word stays on screen
const MIN_WORD_SEC = 0.08;
// Horizontal color bands used to paint a vertical gradient (libass has no gradient fill)
const GRADIENT_BANDS = 24;

class SubtitleGenerator {
    /**
     * Build the .ass subtitle file
     * @param {Array} scenes - scene objects with narration, duration and word timings
     * @param {string} outputPath - path to write the .ass file
     * @param {object} options - { style: template name, preset: website preset, aspectRatio, animation, overrides,
     *                             sceneStarts?: number[], sceneDurations?: number[],   (real clip offsets from the renderer)
     *                             spokenWords?: [{ word, start, end }],               (speech recognition of the final voice track)
     *                             safeArea?: { x0, x1, yBottom },                     (part of the frame free of the avatar, 0..1)
     *                             language?: detectScript() result or 'ur' / 'ur-PK' } (detected from the narration when absent)
     */
    static generateAss(scenes, outputPath, options = {}) {
        // Writing system of the captions (Latin keeps today's behaviour exactly)
        let langInfo = null;
        const allText = scenes.map(s => (s && (s.narration || s.text)) || '').join('\n');
        try {
            if (LS) langInfo = LS.resolveLanguage(options.language || options.lang || options.script, allText);
        } catch (e) { langInfo = null; }
        const noSpace = !!(langInfo && LS && LS.NO_SPACE_SCRIPTS.has(langInfo.script));
        // One "style context" per distinct caption look: the video's own (Default) and any scene that
        // has its own style (scene.captionStyle = { template, preset, overrides }, set in the editor)
        const contexts = new Map();
        const ctxFor = (look, name) => {
            const key = JSON.stringify([look.template || '', look.preset ? look.preset.name || '' : '', look.overrides || {}]);
            if (contexts.has(key)) return contexts.get(key);
            const ctx = SubtitleGenerator.styleContext({ ...look, aspectRatio: options.aspectRatio, width: options.width, height: options.height, animation: look.animation, safeArea: options.safeArea, language: langInfo, text: allText }, name || `S${contexts.size}`);
            contexts.set(key, ctx);
            return ctx;
        };
        const base = ctxFor({ template: options.style, preset: options.preset, overrides: options.overrides, animation: options.animation }, 'Default');
        const st0 = base.st;

        const events = [];
        let cumulativeStart = 0;
        scenes.forEach((scene, sceneIdx) => {
            const sceneDur = options.sceneDurations?.[sceneIdx] ?? SubtitleGenerator.sceneDuration(scene);
            const sceneStart = options.sceneStarts?.[sceneIdx] ?? cumulativeStart;
            cumulativeStart = sceneStart + sceneDur;

            // Chinese/Japanese/Thai have no spaces: split into dictionary words instead of one huge "word"
            const words = noSpace ? LS.splitWords(scene.narration || scene.text || '', langInfo) : (scene.narration || scene.text || '').trim().split(/\s+/).filter(Boolean);
            if (words.length === 0) return;
            const cs = scene.captionStyle;
            const ctx = cs && (cs.template || cs.overrides) ? ctxFor({ template: cs.template || options.style, preset: cs.template ? cs.preset || null : options.preset, overrides: cs.overrides || {} }) : base;
            const { st, name, animTag, pop, unpop, on, off, overlays, posTag, shadowLayer, textGlow, cx } = ctx;
            // Complex scripts: width by user-perceived characters; RTL lines start with a right-to-left mark
            const lenOf = st.complexScript && LS ? (t) => LS.countGraphemes(t) : (t) => t.length;
            const bidi = st.rtl ? RLM : '';

            // Real spoken-word timings for this scene (absolute seconds from speech recognition)
            const spoken = (options.spokenWords || [])
                .filter(w => w.start >= sceneStart - 0.05 && w.start < sceneStart + sceneDur)
                .map(w => ({ word: w.word, offsetMs: Math.max(0, (w.start - sceneStart) * 1000), durationMs: Math.max(0, (w.end - w.start) * 1000) }));
            const timeline = SubtitleGenerator.wordTimeline(scene, words, sceneDur, spoken.length ? spoken : null, lenOf);

            // Two-line styles (film subtitles) fill two lines before starting a new phrase
            const lines = st.lines === 2 ? 2 : 1;
            const chunkWidth = lines === 2 ? st.lineWidth * 1.9 : st.lineWidth;
            const tilt = st.tilt ? `{\\frz${st.tilt}}` : '';
            for (const [c, count] of SubtitleGenerator.lineChunks(words, st.maxWords, chunkWidth, st.charWidth, lenOf)) {
                const chunk = words.slice(c, c + count).map(w => SubtitleGenerator.escapeText(w, st.uppercase));
                // Where the second line starts (balanced halves), -1 when the phrase fits on one line
                const breakAt = lines === 2 ? SubtitleGenerator.balancedBreak(chunk, st.lineWidth, st.charWidth, lenOf) : -1;
                // A single word wider than the line is squeezed horizontally instead of wrapping
                // (joined scripts like Arabic/Devanagari become unreadable below ~85%)
                const widest = breakAt > 0
                    ? Math.max(lenOf(chunk.slice(0, breakAt).join(' ')), lenOf(chunk.slice(breakAt).join(' ')))
                    : lenOf(chunk.join(' '));
                const estWidth = widest * st.charWidth * (st.wordPop ? (st.popScale ? st.popScale / 106 : 1.06) : 1);
                const squeezePct = estWidth > st.lineWidth ? Math.max(st.complexScript ? 85 : 60, Math.floor((st.lineWidth / estWidth) * 100)) : 100;
                const squeeze = squeezePct < 100 ? `{\\fscx${squeezePct}}` : '';
                // A wider space between words (condensed fonts and the popped word made them touch);
                // every layer uses the same separator so glow/gradient layers line up exactly
                const sep = noSpace ? '' : `{\\fscx${Math.round(squeezePct * 1.6)}} {\\fscx${squeezePct}}`;
                // Joins the formatted words of one layer: line break, and (reveal styles) the words not
                // spoken yet are invisible but keep their place, so the line does not shift as it fills
                const join = (parts, w) => bidi + parts.map((p, i) => {
                    const hide = st.reveal && w >= 0 && i === w + 1 ? '{\\alpha&HFF&}' : '';
                    return (i === 0 ? '' : (i === breakAt ? '\\N' : sep)) + hide + p;
                }).join('');

                if (st.karaoke) {
                    // One event per phrase: the highlight color sweeps through each word while it is spoken
                    const first = timeline[c].start;
                    const lastIdx = c + count - 1;
                    const endAt = lastIdx + 1 < words.length ? timeline[lastIdx + 1].start : timeline[lastIdx].end;
                    if (endAt - first < 0.01) continue;
                    let doneCs = 0;
                    const kParts = chunk.map((word, i) => {
                        const wEnd = i + 1 < count ? timeline[c + i + 1].start : Math.min(endAt, timeline[lastIdx].end);
                        const upto = Math.max(doneCs, Math.round((wEnd - first) * 100));
                        const dur = upto - doneCs;
                        doneCs = upto;
                        return `{\\kf${dur}}${word}`;
                    });
                    const lead = animTag + squeeze + tilt;
                    const t0 = SubtitleGenerator.formatTime(sceneStart + first);
                    const t1 = SubtitleGenerator.formatTime(sceneStart + endAt);
                    events.push(`Dialogue: 1,${t0},${t1},${name},,0,0,0,,${lead}${lead.includes('\\move') ? '' : posTag}${join(kParts, -1)}`);
                    if (shadowLayer) {
                        events.push(`Dialogue: 0,${t0},${t1},${name},,0,0,0,,${lead}${lead.includes('\\move') ? '' : shadowLayer.pin}${shadowLayer.tags}${join(chunk, -1)}`);
                    }
                    continue;
                }

                for (let w = 0; w < chunk.length; w++) {
                    const idx = c + w;
                    const start = timeline[idx].start;
                    // Hold each word until the next one starts so the phrase never flickers off
                    const end = idx + 1 < words.length ? timeline[idx + 1].start : timeline[idx].end;
                    if (end - start < 0.01) continue;
                    const phrase = join(chunk.map((word, i) => (i === w ? `${on}${word}${off}` : word)), w);
                    // Entry animation only when the phrase first appears
                    const lead = (w === 0 ? animTag : '') + squeeze + tilt;
                    const t0 = SubtitleGenerator.formatTime(sceneStart + start);
                    const t1 = SubtitleGenerator.formatTime(sceneStart + end);
                    // Same anchor as the shadow/glow/gradient layers, so every layer lines up to the pixel
                    events.push(`Dialogue: 1,${t0},${t1},${name},,0,0,0,,${lead}${(overlays.length || textGlow || tilt) && !lead.includes('\\move') ? posTag : ''}${phrase}`);
                    if (shadowLayer) {
                        const text = join(chunk.map((word, i) => (i === w ? `{${pop}}${word}{${unpop}}`.replace(/\{\}/g, '') : word)), w);
                        events.push(`Dialogue: 0,${t0},${t1},${name},,0,0,0,,${lead}${lead.includes('\\move') ? '' : shadowLayer.pin}${shadowLayer.tags}${text}`);
                    }
                    if (textGlow) {
                        const text = join(chunk.map((word, i) => (i === w ? `${textGlow.hide}{${pop}}${word}{${unpop}}${textGlow.show}`.replace(/\{\}/g, '') : word)), w);
                        const pin = lead.includes('\\move') ? '' : posTag;
                        events.push(`Dialogue: 0,${t0},${t1},${name},,0,0,0,,${lead}${pin}${textGlow.tags}${text}`);
                    }
                    // Word pill: a vector box under the spoken word (the outline fallback is used when it cannot be measured)
                    // and the glass panel behind the whole line
                    const measurable = breakAt < 0 && !tilt;
                    const pillBox = st.pill && measurable ? SubtitleGenerator.boxShape(st, chunk, w, squeezePct, cx) : null;
                    const glassBox = st.glassBox && measurable ? SubtitleGenerator.boxShape(st, chunk, w, squeezePct, cx, true) : null;
                    const fade = /\\fad\([^)]*\)/.exec(lead);
                    for (const shape of [glassBox, pillBox]) {
                        if (shape) events.push(`Dialogue: 0,${t0},${t1},${name},,0,0,0,,${fade ? `{${fade[0]}}` : ''}${shape}`);
                    }
                    // Glow under / gradient over the spoken word: same text & tags, so libass lays it out identically
                    for (const o of overlays) {
                        if ((o.pill && pillBox) || (o.glass && glassBox)) continue;
                        const text = join(chunk.map((word, i) => (i === w ? `${o.open}${word}${o.close}` : word)), w);
                        // An explicit position keeps libass from moving overlapping layers apart (collisions)
                        const pin = lead.includes('\\move') ? '' : posTag;
                        events.push(`Dialogue: ${o.layer},${t0},${t1},${name},,0,0,0,,${lead}${pin}${o.lead}${text}`);
                    }
                }
            }
        });

        const header = `[Script Info]
; Script generated by VidPulse AI Engine
Title: VidPulse Kinetic Word-Sync Subtitles
ScriptType: v4.00+
WrapStyle: 2
ScaledBorderAndShadow: yes
PlayResX: ${st0.playResX}
PlayResY: ${st0.playResY}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${[...contexts.values()].map(c => c.styleDef).join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
        fs.writeFileSync(outputPath, header + events.join('\n') + '\n', 'utf8');
        return outputPath;
    }

    /**
     * Everything one caption look needs: the resolved style, its ASS Style line and the tags for the
     * spoken word, entry animation, soft shadow and glow/gradient layers.
     */
    static styleContext(options, name) {
        const st = resolveCaptionStyle({
            template: options.template,
            preset: options.preset,
            aspectRatio: options.aspectRatio || '16:9',
            width: options.width,
            height: options.height,
            animation: options.animation,
            overrides: options.overrides,
            language: options.language || null,
            text: options.text || ''
        });
        const boxed = !!st.box;

        // A presenter avatar covers part of the frame: captions are centered in the free part
        let marginL = st.marginH;
        let marginR = st.marginH;
        const safe = options.safeArea;
        if (safe) {
            const x0 = Math.round(st.playResX * Math.max(0, Math.min(1, safe.x0 ?? 0)));
            const x1 = Math.round(st.playResX * Math.max(0, Math.min(1, safe.x1 ?? 1)));
            marginL = x0 + st.marginH;
            marginR = st.playResX - x1 + st.marginH;
            st.lineWidth = Math.max(Math.round(st.playResX * 0.2), st.playResX - marginL - marginR);
            // Bottom captions sit above an avatar placed at the bottom of the frame
            if (safe.yBottom != null && st.alignment === 2) {
                st.marginV = Math.max(st.marginV, Math.round(st.playResY * (1 - safe.yBottom)) + Math.round(st.playResY * 0.03));
            }
        }
        const cx = Math.round((marginL + st.playResX - marginR) / 2);

        // Bounding box: libass BorderStyle 3 paints OutlineColour as a box padded by Outline
        const outlineColour = boxed ? toAss(st.box) : toAss(st.outline);
        const outlineSize = boxed ? Math.round(st.fontSize * 0.16) : st.outlineWidth;
        const shadowSize = boxed || st.softShadow ? 0 : st.shadowDepth;
        // Karaoke sweep (\kf): the sung part is PrimaryColour, the rest SecondaryColour
        const primaryColour = st.karaoke ? toAss(st.highlight) : toAss(st.primary);
        const secondaryColour = st.karaoke ? toAss(st.primary) : '&H000000FF';
        const styleDef = [
            `Style: ${name}`, st.font.assName, st.assFontSize, primaryColour, secondaryColour, outlineColour, toAss(st.shadow),
            st.font.assBold, 0, 0, 0, 100, 100, 0, 0, boxed ? 3 : 1, outlineSize, shadowSize,
            st.alignment, marginL, marginR, st.marginV, st.rtl ? -1 : 1
        ].join(',');

        const animTag = SubtitleGenerator.animationTag(st.animation, st.alignment, st.marginV, st.playResX, st.playResY, cx);
        // In box mode \3c would recolor the box, so the spoken word only changes fill color.
        // pop/unpop change the word's shape (scale, italic): every layer repeats them so all layers line up
        const popScale = st.popScale || 112;
        const pop = (st.wordPop ? `\\fscx${popScale}\\fscy${popScale}` : '') + (st.activeItalic ? '\\i1' : '');
        const unpop = (st.wordPop ? '\\fscx100\\fscy100' : '') + (st.activeItalic ? '\\i0' : '');
        const wordFill = st.gradient && !st.gradientAll ? gradientAt(st.gradient, 0.55) : st.highlight;
        const bare = st.gradient && !st.gradientAll && !boxed;
        const ah = (a) => Math.round((1 - a) * 255).toString(16).padStart(2, '0').toUpperCase();
        // See-through letters (hollow outline, dimmed minimal words): the spoken word gets its own fill alpha
        const fillAlpha = st.primary.a < 1 || st.highlight.a < 1;
        const onAlpha = fillAlpha ? `\\1a&H${ah(st.highlight.a)}&` : '';
        const offAlpha = fillAlpha ? `\\1a&H${ah(st.primary.a)}&` : '';
        const onLine = st.activeUnderline ? '\\u1' : '';
        const offLine = st.activeUnderline ? '\\u0' : '';
        const on = `{\\c${toAss({ ...wordFill, a: 1 })}${onAlpha}${boxed ? '' : (bare ? '\\3a&HFF&' : `\\3c${toAss(st.highlightStroke)}`)}${onLine}${pop}}`;
        const off = `{\\c${toAss({ ...st.primary, a: 1 })}${offAlpha}${boxed ? '' : `${bare ? '\\3a&H00&' : ''}\\3c${toAss(st.outline)}`}${offLine}${unpop}}`;
        const overlays = SubtitleGenerator.highlightOverlays(st, pop, unpop);
        const posY = st.alignment === 8 ? st.marginV : (st.alignment === 5 ? Math.round(st.playResY / 2) : st.playResY - st.marginV);
        const posTag = `{\\pos(${cx},${posY})}`;
        // Soft drop shadow under the whole line (blurred copy of the outline, slightly lower)
        const shadowLayer = st.softShadow && !boxed ? {
            pin: `{\\pos(${cx},${posY + st.softShadow.offset})}`,
            tags: `{\\1a&HFF&\\3c${toAss({ ...st.shadow, a: 1 })}\\3a&H${Math.round((1 - st.shadow.a) * 255).toString(16).padStart(2, '0').toUpperCase()}&\\4a&HFF&\\bord${(st.outlineWidth + 2).toFixed(1)}\\blur${Math.max(2, Math.round(st.softShadow.blur * 0.6))}}`
        } : null;
        // Soft white glow behind the other words (gradient presets), the spoken word keeps its own glow
        const textGlow = st.textGlow && !boxed ? {
            tags: `{\\1a&HFF&\\3c${toAss({ ...st.textGlow, a: 1 })}\\3a&H${Math.round((1 - st.textGlow.a) * 255).toString(16).padStart(2, '0').toUpperCase()}&\\4a&HFF&\\bord${(st.fontSize * 0.08).toFixed(1)}\\blur${Math.max(6, Math.round(st.fontSize * 0.2))}}`,
            hide: '{\\3a&HFF&}',
            show: `{\\3a&H${Math.round((1 - st.textGlow.a) * 255).toString(16).padStart(2, '0').toUpperCase()}&}`
        } : null;
        return { st, name, styleDef, animTag, pop, unpop, on, off, overlays, posTag, shadowLayer, textGlow, cx };
    }

    /**
     * Extra layers for presets with a glowing and/or gradient-filled spoken word.
     * Every other word is fully transparent in these layers.
     * Glow: the word's outline, widened, blurred and tinted, under the normal text.
     * Gradient: GRADIENT_BANDS copies of the word fill, each clipped to one horizontal band
     * of the letters and tinted with the gradient color at that height.
     * @returns {Array<{ layer, lead, open, close }>}
     */
    static highlightOverlays(st, pop, unpop) {
        const layers = [];
        const hidden = '\\1a&HFF&\\3a&HFF&\\4a&HFF&';
        const alphaHex = (a) => Math.round((1 - a) * 255).toString(16).padStart(2, '0').toUpperCase();

        // Word pill: a thick, solid outline of the spoken word only, under the text. Uppercase letters share
        // the cap line and baseline, so the outline merges into a rounded bar behind the word.
        if (st.pill) {
            const bord = Math.max(6, Math.round(st.fontSize * (st.complexScript ? 0.2 : 0.24)));
            layers.push({
                layer: 0,
                pill: true,
                lead: `{${hidden}}`,
                open: `{\\3c${toAss({ ...st.pill, a: 1 })}\\3a&H${alphaHex(st.pill.a)}&\\bord${bord}\\blur1.5${pop}}`,
                close: `{\\3a&HFF&\\bord0\\blur0${unpop}}`
            });
        }

        // Glass box fallback (text that cannot be measured, e.g. Urdu): a wide, soft outline around the
        // whole line merges into one see-through panel
        if (st.glassBox) {
            const bord = Math.max(8, Math.round(st.fontSize * 0.42));
            layers.push({
                layer: 0,
                glass: true,
                lead: `{\\1a&HFF&\\4a&HFF&\\3c${toAss({ ...st.glassBox, a: 1 })}\\3a&H${alphaHex(st.glassBox.a)}&\\bord${bord}\\blur3}`,
                open: pop ? `{${pop}}` : '',
                close: unpop ? `{${unpop}}` : ''
            });
        }

        if (st.glow && !st.box) {
            const bord = (st.outlineWidth + st.fontSize * 0.1).toFixed(1);
            const blur = Math.max(4, Math.round(st.fontSize * 0.14));
            const glowColor = toAss({ ...st.glow, a: 1 });
            layers.push({
                layer: 0,
                lead: `{${hidden}}`,
                open: `{\\3c${glowColor}\\3a&H${alphaHex(st.glow.a)}&\\bord${bord}\\blur${blur}${pop}}`,
                close: `{\\3a&HFF&\\bord${st.outlineWidth}\\blur0${unpop}}`
            });
        }

        if (st.gradient) {
            // Where libass puts the letters: the line box is assFontSize tall (win ascent + descent)
            const m = st.metrics;
            const size = st.assFontSize;
            let top;
            if (st.alignment === 8) top = st.marginV;
            else if (st.alignment === 5) top = (st.playResY - size) / 2;
            else top = st.playResY - st.marginV - size;
            const baseline = top + m.ascent * size;
            // Arabic/Devanagari/Thai letters rise well above the Latin cap height (headline, ascenders, marks)
            const capHeight = st.complexScript ? Math.max(m.capHeight, m.ascent * 0.85) : m.capHeight;
            const capTop = baseline - capHeight * size * (st.wordPop ? 1.12 : 1);
            const span = baseline - capTop;
            // In the preview the gradient covers the whole text box, so the letters show only
            // the part between the cap line and the baseline
            const tTop = Math.max(0, m.ascent - capHeight);
            const tBottom = Math.min(1, m.ascent);
            for (let b = 0; b < GRADIENT_BANDS; b++) {
                // First and last bands reach past the letters (accents, descenders, pop scale)
                const y1 = b === 0 ? top - size : capTop + (span * b) / GRADIENT_BANDS;
                const y2 = b === GRADIENT_BANDS - 1 ? top + size * 2 : capTop + (span * (b + 1)) / GRADIENT_BANDS + 0.5;
                const color = gradientAt(st.gradient, tTop + (tBottom - tTop) * ((b + 0.5) / GRADIENT_BANDS));
                if (st.gradientAll) {
                    // Every word painted with the gradient (the spoken word only pops)
                    layers.push({
                        layer: 2,
                        lead: `{\\clip(0,${y1.toFixed(1)},${st.playResX},${y2.toFixed(1)})\\1a&H00&\\3a&HFF&\\4a&HFF&\\1c${toAss({ ...color, a: 1 })}}`,
                        open: pop ? `{${pop}}` : '',
                        close: unpop ? `{${unpop}}` : ''
                    });
                    continue;
                }
                layers.push({
                    layer: 2,
                    lead: `{\\clip(0,${y1.toFixed(1)},${st.playResX},${y2.toFixed(1)})${hidden}}`,
                    open: `{\\1a&H00&\\1c${toAss({ ...color, a: 1 })}${pop}}`,
                    close: `{\\1a&HFF&${unpop}}`
                });
            }
        }
        return layers;
    }

    /**
     * Split words into phrases that fit on one line: [startIndex, wordCount][]
     */
    static lineChunks(words, maxWords, lineWidth, charWidth, lenOf = (t) => t.length) {
        const chunks = [];
        let start = 0;
        while (start < words.length) {
            let count = 1;
            let chars = lenOf(words[start]);
            while (count < maxWords && start + count < words.length) {
                const next = chars + 1 + lenOf(words[start + count]);
                if (next * charWidth > lineWidth) break;
                chars = next;
                count++;
            }
            chunks.push([start, count]);
            start += count;
        }
        return chunks;
    }

    /**
     * Advance widths of a bundled font (cmap + hmtx), to place shapes behind single words.
     * @returns {{ unitsPerEm, advance: (codePoint) => number|null }|null}
     */
    static fontAdvances(file) {
        SubtitleGenerator._advCache = SubtitleGenerator._advCache || {};
        if (SubtitleGenerator._advCache[file] !== undefined) return SubtitleGenerator._advCache[file];
        let result = null;
        try {
            const buf = fs.readFileSync(file);
            const tables = {};
            for (let i = 0; i < buf.readUInt16BE(4); i++) {
                const rec = 12 + i * 16;
                tables[buf.toString('ascii', rec, rec + 4)] = buf.readUInt32BE(rec + 8);
            }
            const unitsPerEm = buf.readUInt16BE(tables.head + 18);
            const numHMetrics = buf.readUInt16BE(tables.hhea + 34);
            const hmtx = tables.hmtx;
            const cmap = tables.cmap;
            let sub4 = -1;
            for (let i = 0; i < buf.readUInt16BE(cmap + 2); i++) {
                const r = cmap + 4 + i * 8;
                const off = cmap + buf.readUInt32BE(r + 4);
                if (buf.readUInt16BE(off) === 4 && buf.readUInt16BE(r) === 3 && buf.readUInt16BE(r + 2) === 1) sub4 = off;
            }
            if (sub4 < 0) throw new Error('no cmap');
            const segX2 = buf.readUInt16BE(sub4 + 6);
            const ends = sub4 + 14;
            const starts = ends + segX2 + 2;
            const deltas = starts + segX2;
            const rangeOffs = deltas + segX2;
            const glyphOf = (cp) => {
                if (cp > 0xFFFF) return 0;
                for (let s = 0; s < segX2 / 2; s++) {
                    if (buf.readUInt16BE(ends + s * 2) < cp) continue;
                    const start = buf.readUInt16BE(starts + s * 2);
                    if (start > cp) return 0;
                    const delta = buf.readInt16BE(deltas + s * 2);
                    const ro = buf.readUInt16BE(rangeOffs + s * 2);
                    if (ro === 0) return (cp + delta) & 0xFFFF;
                    const gid = buf.readUInt16BE(rangeOffs + s * 2 + ro + (cp - start) * 2);
                    return gid ? (gid + delta) & 0xFFFF : 0;
                }
                return 0;
            };
            const advance = (cp) => {
                const g = glyphOf(cp);
                if (!g) return null;
                return buf.readUInt16BE(hmtx + Math.min(g, numHMetrics - 1) * 4);
            };
            result = { unitsPerEm, advance };
        } catch (e) {
            result = null;
        }
        SubtitleGenerator._advCache[file] = result;
        return result;
    }

    /**
     * Rounded box behind the spoken word (word pill), drawn as a vector shape. Latin/Cyrillic/Greek text
     * in a bundled font only (other scripts are shaped, so their widths cannot be summed): null otherwise.
     * Same layout as libass: centered line, words joined by the 1.6x space, the spoken word scaled by pop.
     */
    static boxShape(st, chunk, w, squeezePct, cx, whole = false) {
        const fill = whole ? st.glassBox : st.pill;
        if (!fill || st.complexScript || !st.font.file || st.alignment === undefined) return null;
        const adv = SubtitleGenerator.fontAdvances(path.join(FONT_DIR, st.font.file));
        if (!adv) return null;
        const px = st.fontSize / adv.unitsPerEm;
        const sq = squeezePct / 100;
        const popK = st.wordPop ? (st.popScale || 112) / 100 : 1;
        const widthOf = (text) => {
            let sum = 0;
            for (const ch of text) {
                const a = adv.advance(ch.codePointAt(0));
                if (a === null) return null;
                sum += a;
            }
            return sum * px;
        };
        const space = widthOf(' ');
        if (space === null) return null;
        const widths = [];
        for (let i = 0; i < chunk.length; i++) {
            const wd = widthOf(chunk[i]);
            if (wd === null) return null;
            widths.push(wd * sq * (i === w ? popK : 1));
        }
        const sepW = space * sq * 1.6;
        const total = widths.reduce((a, b) => a + b, 0) + sepW * (chunk.length - 1);
        const lineStart = cx - total / 2;
        let x = lineStart;
        for (let i = 0; i < w; i++) x += widths[i] + sepW;
        const m = st.metrics;
        const size = st.assFontSize;
        let top;
        if (st.alignment === 8) top = st.marginV;
        else if (st.alignment === 5) top = (st.playResY - size) / 2;
        else top = st.playResY - st.marginV - size;
        const baseline = top + m.ascent * size;
        const capTop = baseline - m.capHeight * size * popK;
        const padX = st.fontSize * (whole ? 0.32 : 0.2);
        const padY = st.fontSize * (whole ? 0.24 : 0.17);
        const x1 = (whole ? lineStart : x) - padX;
        const x2 = (whole ? lineStart + total : x + widths[w]) + padX;
        const y1 = (whole ? baseline - m.capHeight * size * Math.max(popK, 1.08) : capTop) - padY;
        const y2 = baseline + (st.uppercase ? padY : Math.max(padY, m.descent * size * 0.75));
        const r = Math.min((y2 - y1) * (whole ? 0.22 : 0.32), (x2 - x1) / 2);
        const k = r * 0.45;
        const f = (n) => n.toFixed(1);
        const path_ = `m ${f(x1 + r)} ${f(y1)} l ${f(x2 - r)} ${f(y1)} b ${f(x2 - k)} ${f(y1)} ${f(x2)} ${f(y1 + k)} ${f(x2)} ${f(y1 + r)}`
            + ` l ${f(x2)} ${f(y2 - r)} b ${f(x2)} ${f(y2 - k)} ${f(x2 - k)} ${f(y2)} ${f(x2 - r)} ${f(y2)}`
            + ` l ${f(x1 + r)} ${f(y2)} b ${f(x1 + k)} ${f(y2)} ${f(x1)} ${f(y2 - k)} ${f(x1)} ${f(y2 - r)}`
            + ` l ${f(x1)} ${f(y1 + r)} b ${f(x1)} ${f(y1 + k)} ${f(x1 + k)} ${f(y1)} ${f(x1 + r)} ${f(y1)}`;
        const alpha = Math.round((1 - fill.a) * 255).toString(16).padStart(2, '0').toUpperCase();
        return `{\\an7\\pos(0,0)\\p1\\bord0\\shad0\\blur0.8\\1c${toAss({ ...fill, a: 1 })}\\1a&H${alpha}&}${path_}{\\p0}`;
    }

    /**
     * Two-line phrases: index of the first word of the second line so both lines are about as long,
     * or -1 when the phrase fits on one line
     */
    static balancedBreak(chunk, lineWidth, charWidth, lenOf = (t) => t.length) {
        if (chunk.length < 2 || lenOf(chunk.join(' ')) * charWidth <= lineWidth * 0.95) return -1;
        let best = -1;
        let bestWidth = Infinity;
        for (let b = 1; b < chunk.length; b++) {
            const widest = Math.max(lenOf(chunk.slice(0, b).join(' ')), lenOf(chunk.slice(b).join(' ')));
            if (widest < bestWidth) { bestWidth = widest; best = b; }
        }
        return best;
    }

    /**
     * Phrase entry animation, ported from the website's SubtitleService::buildAnimationTag
     */
    static animationTag(animation, alignment, marginV, playResX, playResY, centerX = null) {
        switch (animation) {
            case 'fade':
                return '{\\fad(60,20)}';
            case 'pop':
                return '{\\fad(25,0)\\fscx88\\fscy88\\t(0,60,\\fscx106\\fscy106)\\t(60,95,\\fscx100\\fscy100)}';
            case 'bounce':
                return '{\\fad(25,0)\\fscx85\\fscy85\\t(0,50,\\fscx112\\fscy112)\\t(50,90,\\fscx96\\fscy96)\\t(90,120,\\fscx100\\fscy100)}';
            case 'slide-up': {
                const cx = centerX ?? Math.round(playResX / 2);
                const yEnd = alignment === 8 ? marginV : (alignment === 5 ? Math.round(playResY / 2) : playResY - marginV);
                return `{\\an${alignment}\\move(${cx},${yEnd + 25},${cx},${yEnd},0,80)\\fad(30,0)}`;
            }
            default:
                return '';
        }
    }

    /**
     * Scene length used by BOTH the renderer and the captions, so they stay in sync
     */
    static sceneDuration(scene) {
        return Math.max(0.5, parseFloat(scene.duration || scene.audio_duration || 3.0) || 3.0);
    }

    /**
     * Per-word [start, end] seconds relative to the scene start, strictly increasing and inside the scene.
     * Uses real word timestamps (speech recognition) when available, otherwise spreads the words
     * (by length) over the spoken part of the scene.
     */
    static wordTimeline(scene, words, sceneDur, spokenWords = null, lenOf = (t) => t.length) {
        // Trust real speech/TTS words and the bounded narration-pacing fallback, not raw estimates.
        const trusted = scene.wordTimesSource === 'whisper' || scene.wordTimesSource === 'tts' || scene.wordTimesSource === 'text';
        const stored = trusted && Array.isArray(scene.wordTimestamps) ? scene.wordTimestamps : [];
        const stamps = (Array.isArray(spokenWords) ? spokenWords : stored)
            .filter(t => t && Number.isFinite(t.offsetMs))
            .map(t => ({ start: t.offsetMs / 1000, end: (t.offsetMs + (t.durationMs || 0)) / 1000, word: t.word || '' }))
            .filter(t => t.start < sceneDur);

        let timeline;
        if (stamps.length >= 1 && stamps.some(t => SubtitleGenerator.normalizeWord(t.word))) {
            timeline = SubtitleGenerator.anchorToSpokenWords(words, stamps, sceneDur, lenOf);
        } else {
            const spanEnd = scene.speechDuration > 0 ? Math.min(scene.speechDuration, sceneDur) : sceneDur;
            const weights = words.map(w => lenOf(w) + 2);
            const total = weights.reduce((a, b) => a + b, 0);
            let cursor = 0;
            timeline = words.map((w, i) => {
                const len = (spanEnd * weights[i]) / total;
                const item = { start: cursor, end: cursor + len };
                cursor += len;
                return item;
            });
        }

        // Clamp inside the scene and force strictly increasing starts
        let prevStart = -Infinity;
        for (const t of timeline) {
            t.start = Math.min(Math.max(t.start, prevStart + 0.01, 0), sceneDur - 0.02);
            t.end = Math.min(Math.max(t.end, t.start + MIN_WORD_SEC), sceneDur);
            prevStart = t.start;
        }
        return timeline;
    }

    static normalizeWord(word) {
        // Letters, combining marks (Devanagari vowel signs, Arabic diacritics) and digits of any script
        return String(word).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    }

    /**
     * Pin caption words to matching spoken words (from speech recognition); words that
     * differ (edited text, numbers read out) are spread between the surrounding matches.
     */
    static anchorToSpokenWords(words, stamps, sceneDur, lenOf = (t) => t.length) {
        const LOOKAHEAD = 5;
        const spoken = stamps.map(t => SubtitleGenerator.normalizeWord(t.word));
        const anchor = new Array(words.length).fill(null);
        let j = 0;
        words.forEach((w, i) => {
            const target = SubtitleGenerator.normalizeWord(w);
            if (!target) return;
            for (let k = j; k < Math.min(spoken.length, j + LOOKAHEAD); k++) {
                if (spoken[k] === target) {
                    anchor[i] = stamps[k];
                    j = k + 1;
                    return;
                }
            }
        });

        const spanStart = stamps[0].start;
        const spanEnd = Math.min(sceneDur, stamps[stamps.length - 1].end);
        const timeline = new Array(words.length);
        let i = 0;
        while (i < words.length) {
            if (anchor[i]) {
                timeline[i] = { start: anchor[i].start, end: anchor[i].end };
                i++;
                continue;
            }
            // Unmatched run [i, k): fill the gap between the previous and next anchors
            let k = i;
            while (k < words.length && !anchor[k]) k++;
            const gapStart = i > 0 ? timeline[i - 1].end : spanStart;
            const gapEnd = k < words.length ? anchor[k].start : spanEnd;
            const weights = words.slice(i, k).map(w => lenOf(w) + 2);
            const total = weights.reduce((a, b) => a + b, 0);
            const span = Math.max(0, gapEnd - gapStart);
            let cursor = gapStart;
            for (let n = i; n < k; n++) {
                const len = (span * weights[n - i]) / total;
                timeline[n] = { start: cursor, end: cursor + len };
                cursor += len;
            }
            i = k;
        }
        return timeline;
    }

    /**
     * Copy the bundled caption fonts into dir (libass cannot read inside app.asar)
     */
    static exportFonts(dir) {
        fs.mkdirSync(dir, { recursive: true });
        if (fs.existsSync(FONT_DIR)) {
            for (const file of fs.readdirSync(FONT_DIR)) {
                if (/\.(ttf|otf)$/i.test(file)) fs.copyFileSync(path.join(FONT_DIR, file), path.join(dir, file));
            }
        }
        return dir;
    }

    /**
     * Neutralize ASS control characters ({ } \), optionally uppercasing the word
     */
    static escapeText(word, uppercase = true) {
        const text = uppercase ? word.toUpperCase() : word;
        return text.replace(/\\/g, '/').replace(/\{/g, '(').replace(/\}/g, ')');
    }

    /**
     * Format seconds to ASS timestamp: H:MM:SS.CC (centiseconds)
     */
    static formatTime(seconds) {
        const totalCs = Math.round(Math.max(0, seconds) * 100);
        const h = Math.floor(totalCs / 360000);
        const m = Math.floor((totalCs % 360000) / 6000);
        const s = Math.floor((totalCs % 6000) / 100);
        const cs = totalCs % 100;
        const pad = (n) => String(n).padStart(2, '0');
        return `${h}:${pad(m)}:${pad(s)}.${pad(cs)}`;
    }
}

module.exports = SubtitleGenerator;
