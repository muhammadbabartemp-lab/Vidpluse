/**
 * VidPulse AI Desktop - Caption Style Resolver
 * One place that turns a caption template (built-in name or website preset) into concrete
 * styling. Used by the ASS renderer (subtitleGenerator.js) and, via IPC, by the editor's live
 * preview so both always look the same.
 */

const fs = require('fs');
const path = require('path');

const FONT_DIR = path.join(__dirname, '..', 'app', 'assets', 'fonts');
// Non-Latin captions (Urdu, Arabic, Hindi, Chinese...): script font, direction, no uppercase
let LS = null;
try { LS = require('./languageSupport'); } catch (e) { LS = null; }
let fontManifest = [];
try {
    fontManifest = JSON.parse(fs.readFileSync(path.join(FONT_DIR, 'fonts.json'), 'utf8'));
} catch (e) {
    fontManifest = [];
}

// Installed on every Windows PC, so they are used by name instead of bundled
const WINDOWS_FONTS = ['impact', 'arial', 'arial black', 'georgia', 'courier new', 'verdana', 'tahoma', 'trebuchet ms', 'segoe ui', 'calibri', 'bahnschrift'];

// Average glyph width as a fraction of font size, used to keep every caption on one line
const WIDTH_FACTORS = {
    'impact': 0.5, 'oswald': 0.46, 'rajdhani': 0.5, 'archivo black': 0.68, 'montserrat': 0.66,
    'inter': 0.6, 'playfair display': 0.58, 'arial': 0.58, 'arial black': 0.68, 'georgia': 0.58, 'courier new': 0.62,
    'anton': 0.46, 'bebas neue': 0.4, 'poppins': 0.66, 'bangers': 0.5, 'luckiest guy': 0.66, 'lilita one': 0.56,
    'permanent marker': 0.64, 'kanit': 0.62, 'rubik': 0.64, 'barlow condensed': 0.46, 'righteous': 0.62, 'russo one': 0.68
};

// Font picker: overrides the preset font ("Family:weight")
const CAPTION_FONTS = [
    { value: 'Montserrat:900', label: 'Montserrat Black' },
    { value: 'Poppins:800', label: 'Poppins ExtraBold' },
    { value: 'Anton:400', label: 'Anton' },
    { value: 'Bebas Neue:400', label: 'Bebas Neue' },
    { value: 'Oswald:700', label: 'Oswald Bold' },
    { value: 'Inter:900', label: 'Inter Black' },
    { value: 'Kanit:800', label: 'Kanit ExtraBold' },
    { value: 'Rubik:900', label: 'Rubik Black' },
    { value: 'Barlow Condensed:800', label: 'Barlow Condensed' },
    { value: 'Bangers:400', label: 'Bangers' },
    { value: 'Luckiest Guy:400', label: 'Luckiest Guy' },
    { value: 'Lilita One:400', label: 'Lilita One' },
    { value: 'Permanent Marker:400', label: 'Permanent Marker' },
    { value: 'Righteous:400', label: 'Righteous' },
    { value: 'Russo One:400', label: 'Russo One' },
    { value: 'Archivo Black:400', label: 'Archivo Black' },
    { value: 'Playfair Display:900', label: 'Playfair Display' },
    { value: 'Impact:400', label: 'Impact' },
    // Script fonts (Urdu, Arabic/Persian, Hindi, Bengali, Thai, Hebrew): kept for text in their script
    { value: 'Noto Nastaliq Urdu:700', label: 'Noto Nastaliq Urdu', script: 'arabic' },
    { value: 'Noto Naskh Arabic:700', label: 'Noto Naskh Arabic', script: 'arabic' },
    { value: 'Noto Sans Devanagari:700', label: 'Noto Sans Devanagari', script: 'devanagari' },
    { value: 'Noto Sans Bengali:700', label: 'Noto Sans Bengali', script: 'bengali' },
    { value: 'Noto Sans Thai:700', label: 'Noto Sans Thai', script: 'thai' },
    { value: 'Noto Sans Hebrew:700', label: 'Noto Sans Hebrew', script: 'hebrew' }
];

// Presets whose spoken word is painted with a vertical gradient + glow on the website preview
// (dashboard.js updateCaptionPreview); the renderer reproduces the same look
const GRADIENT_PRESETS = [
    { match: 'viral red', stops: [[0, '#ffffff'], [0.15, '#ff8093'], [0.5, '#ff1744'], [1, '#7f0000']], glow: 'rgba(255,23,68,0.7)' },
    { match: 'cyber cyan', stops: [[0, '#ffffff'], [0.2, '#a5f3fc'], [0.55, '#00f5ff'], [1, '#003366']], glow: 'rgba(0,245,255,0.7)' },
    { match: 'submagic', stops: [[0, '#ffffff'], [0.2, '#f5d0fe'], [0.55, '#e040fb'], [1, '#4a148c']], glow: 'rgba(224,64,251,0.7)' },
    { match: 'iman gadzhi', stops: [[0, '#ffffff'], [0.25, '#fef3c7'], [0.6, '#f59e0b'], [1, '#78350f']], glow: 'rgba(245,158,11,0.6)' },
    { match: 'luxury', stops: [[0, '#ffffff'], [0.25, '#fef3c7'], [0.6, '#f59e0b'], [1, '#78350f']], glow: 'rgba(245,158,11,0.6)' },
    { match: 'viral beast', stops: null, glow: 'rgba(255,229,0,0.7)' },
    { match: 'mrbeast', stops: null, glow: 'rgba(255,229,0,0.7)' }
];

// Windows font files, for reading metrics of fonts that are not bundled
const WINDOWS_FONT_FILES = {
    'impact': 'impact.ttf', 'arial': 'arial.ttf', 'arial black': 'ariblk.ttf', 'georgia': 'georgia.ttf',
    'courier new': 'cour.ttf', 'verdana': 'verdana.ttf', 'tahoma': 'tahoma.ttf', 'trebuchet ms': 'trebuc.ttf',
    'segoe ui': 'segoeui.ttf', 'calibri': 'calibri.ttf', 'bahnschrift': 'bahnschrift.ttf',
    'nirmala ui': 'Nirmala.ttf', 'leelawadee ui': 'LeelawUI.ttf', 'microsoft yahei': 'msyh.ttc', 'yu gothic': 'YuGothR.ttc',
    'malgun gothic': 'malgun.ttf', 'myanmar text': 'mmrtext.ttf', 'ebrima': 'ebrima.ttf', 'sylfaen': 'sylfaen.ttf'
};
const metricsCache = {};

/**
 * Vertical metrics libass uses to place a line: winAscent/winDescent (the line box) and the
 * cap height, all as fractions of the font size. Needed to lay the gradient over the letters.
 */
function fontMetrics(font) {
    const key = font.file || font.assName;
    if (metricsCache[key]) return metricsCache[key];
    let result = { ascent: 0.8, descent: 0.2, capHeight: 0.56, emBox: 1.2 };
    try {
        const file = font.file
            ? path.join(FONT_DIR, font.file)
            : path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', font.systemFile || WINDOWS_FONT_FILES[font.assName.toLowerCase()] || 'missing.ttf');
        const buf = fs.readFileSync(file);
        const tables = {};
        // Font collections (.ttc, e.g. Microsoft YaHei): metrics of the first font
        const base = buf.toString('ascii', 0, 4) === 'ttcf' ? buf.readUInt32BE(12) : 0;
        for (let i = 0; i < buf.readUInt16BE(base + 4); i++) {
            const rec = base + 12 + i * 16;
            tables[buf.toString('ascii', rec, rec + 4)] = buf.readUInt32BE(rec + 8);
        }
        const unitsPerEm = buf.readUInt16BE(tables.head + 18);
        const os2 = tables['OS/2'];
        const winAscent = buf.readUInt16BE(os2 + 74);
        const winDescent = buf.readUInt16BE(os2 + 76);
        const version = buf.readUInt16BE(os2);
        const capUnits = version >= 2 ? buf.readInt16BE(os2 + 88) : 0;
        const box = winAscent + winDescent;
        // emBox: libass sizes fonts by this box, CSS (the preview) by the em square
        if (box > 0) result = { ascent: winAscent / box, descent: winDescent / box, capHeight: (capUnits || unitsPerEm * 0.7) / box, emBox: box / unitsPerEm };
    } catch (e) {
        // keep the defaults
    }
    metricsCache[key] = result;
    return result;
}

// Built-in desktop styles (website presets are passed in full)
const BUILTIN_STYLES = {
    mrbeast: { label: '🔥 MrBeast Neon Yellow', font: 'Impact', weight: 700, highlight: '#FFE500', stroke: 5, shadow: 3, animation: 'pop' },
    hormozi: { label: '⚡ Alex Hormozi Highlight', font: 'Montserrat', weight: 900, highlight: '#55FF00', stroke: 4.5, shadow: 2, animation: 'bounce' },
    devin: { label: '🚀 Devin AI Cyan', font: 'Inter', weight: 900, highlight: '#00FFBE', stroke: 3.5, shadow: 2, animation: 'pop' },
    tiktok: { label: '📱 TikTok Vibrant Glow', font: 'Montserrat', weight: 800, highlight: '#00AAFF', stroke: 4, shadow: 2, animation: 'pop' },
    blue: { label: '💧 Ocean Blue', font: 'Oswald', weight: 700, highlight: '#0088FF', stroke: 4.5, shadow: 2, animation: 'fade' }
};

// Caption styles defined in the app itself, so they work even while the server does not know them.
// Rows use the caption_presets columns; "fx" holds what the plain columns cannot express.
// Keep in sync with BUILTIN_CAPTION_STYLES in dashboard.js (desktop + website) and
// migrations/0029_caption_style_library.php
const STYLE_LIBRARY = [
    { name: 'Minimal Lower Third', font_family: 'Inter', font_size: 50, font_weight: '600', font_color: 'rgba(255,255,255,0.62)', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.75)', shadow_blur: 14, highlight_color: '#FFFFFF', highlight_stroke: '#000000', animation: 'fade', position: 'bottom', uppercase: 0, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { maxWords: 6 } },
    { name: 'Word Pill', font_family: 'Montserrat', font_size: 72, font_weight: '800', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.6)', shadow_blur: 10, highlight_color: '#FFFFFF', highlight_stroke: '#7C3AED', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 4, back_color: '#7C3AED', back_alpha: 1,
        fx: { pill: '#7C3AED', maxWords: 3 } },
    { name: 'Karaoke Sweep', font_family: 'Poppins', font_size: 74, font_weight: '800', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.8)', shadow_blur: 12, highlight_color: '#FFD400', highlight_stroke: '#000000', animation: 'fade', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { karaoke: true, maxWords: 4 } },
    { name: 'Typewriter Reveal', font_family: 'Rajdhani', font_size: 76, font_weight: '700', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.85)', shadow_blur: 12, highlight_color: '#39FF88', highlight_stroke: '#000000', animation: 'none', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { reveal: true, maxWords: 5 } },
    { name: 'Big Word Punch', font_family: 'Anton', font_size: 132, font_weight: '400', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.9)', shadow_blur: 18, highlight_color: '#FFFFFF', highlight_stroke: '#000000', animation: 'bounce', position: 'middle', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { maxWords: 1 } },
    { name: 'Film Subtitle', font_family: 'Inter', font_size: 50, font_weight: '600', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 2.5, shadow_color: 'rgba(0,0,0,0.6)', shadow_blur: 0, highlight_color: '#FFFFFF', highlight_stroke: '#000000', animation: 'none', position: 'bottom', uppercase: 0, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { keepOutline: true, lines: 2, maxWords: 14, hardShadow: 2 } },
    { name: 'Neon Sign', font_family: 'Righteous', font_size: 76, font_weight: '400', font_color: '#FFD6F7', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.5)', shadow_blur: 0, highlight_color: '#FFFFFF', highlight_stroke: '#FF2BD6', animation: 'fade', position: 'bottom-center', uppercase: 0, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { textGlow: 'rgba(255,43,214,0.85)', glow: 'rgba(255,43,214,1)', maxWords: 4 } },
    { name: 'Sunset Gradient', font_family: 'Poppins', font_size: 80, font_weight: '900', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.6)', shadow_blur: 12, highlight_color: '#FF7A59', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { gradientAll: [[0, '#FFE259'], [0.5, '#FF7A59'], [1, '#FF2E93']], textGlow: 'rgba(255,46,147,0.35)', popScale: 118, maxWords: 3 } },
    { name: 'Hollow Outline', font_family: 'Anton', font_size: 96, font_weight: '400', font_color: 'rgba(255,255,255,0)', stroke_color: '#FFFFFF', stroke_width: 3, shadow_color: 'rgba(0,0,0,0.55)', shadow_blur: 10, highlight_color: '#C6FF00', highlight_stroke: '#C6FF00', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { keepOutline: true, maxWords: 3 } },
    { name: 'Marker Scribble', font_family: 'Permanent Marker', font_size: 74, font_weight: '400', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.8)', shadow_blur: 10, highlight_color: '#FFD60A', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 0, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { tilt: -3, maxWords: 4 } },
    { name: 'Editorial Serif', font_family: 'Playfair Display', font_size: 64, font_weight: '700', font_color: '#F5EFE3', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.8)', shadow_blur: 14, highlight_color: '#E9C46A', highlight_stroke: '#000000', animation: 'fade', position: 'bottom-center', uppercase: 0, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { activeItalic: true, maxWords: 5 } },
    { name: 'Comic Burst', font_family: 'Bangers', font_size: 100, font_weight: '400', font_color: '#FFE600', stroke_color: '#000000', stroke_width: 6, shadow_color: 'rgba(0,0,0,1)', shadow_blur: 0, highlight_color: '#FF3D3D', highlight_stroke: '#000000', animation: 'bounce', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { keepOutline: true, hardShadow: 7, popScale: 122, maxWords: 3 } },
    { name: 'Glass Box', font_family: 'Inter', font_size: 58, font_weight: '700', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0)', shadow_blur: 0, highlight_color: '#7DD3FC', highlight_stroke: '#000000', animation: 'fade', position: 'bottom-center', uppercase: 0, border_style: 3, back_color: '#0F172A', back_alpha: 0.55,
        fx: { glass: true, maxWords: 5 } },
    { name: 'Underline Accent', font_family: 'Montserrat', font_size: 66, font_weight: '700', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.8)', shadow_blur: 12, highlight_color: '#FF6B6B', highlight_stroke: '#000000', animation: 'slide-up', position: 'bottom-center', uppercase: 0, border_style: 1, back_color: '#000000', back_alpha: 0,
        fx: { activeUnderline: true, maxWords: 4 } }
];

/** Library style by name (case-insensitive), or null */
function libraryStyle(name) {
    const key = String(name || '').trim().toLowerCase();
    return key ? STYLE_LIBRARY.find(s => s.name.toLowerCase() === key) || null : null;
}

/**
 * The library's effects on top of a resolved style (karaoke sweep, word pill, reveal, two lines...)
 */
function applyEffects(style, fx) {
    if (!fx) return;
    style.fx = { ...fx };
    if (fx.maxWords) style.maxWords = fx.maxWords;
    if (fx.keepOutline) style.keepOutline = true;
    if (fx.pill) { style.pill = parseColor(fx.pill); style.box = null; }
    if (fx.karaoke) style.karaoke = true;
    if (fx.reveal) style.reveal = true;
    // Glass box: one rounded see-through panel behind the whole line (libass boxes are per letter and
    // overlap into stripes when see-through), drawn by the subtitle generator
    if (fx.glass && style.box) { style.glassBox = style.box; style.box = null; }
    if (fx.lines === 2) style.lines = 2;
    if (fx.tilt) style.tilt = Number(fx.tilt) || 0;
    if (fx.activeItalic) style.activeItalic = true;
    if (fx.activeUnderline) style.activeUnderline = true;
    if (fx.popScale) { style.wordPop = true; style.popScale = Number(fx.popScale) || 112; }
    if (fx.hardShadow) { style.shadowDepth = Number(fx.hardShadow) || 0; style.softShadow = null; }
    if (fx.textGlow) style.textGlow = parseColor(fx.textGlow);
    if (fx.glow) style.glow = parseColor(fx.glow);
    if (fx.gradientAll) {
        style.gradient = fx.gradientAll.map(([at, color]) => ({ at, color: parseColor(color) }));
        style.gradientAll = true;
    }
    if (style.maxWords === 1) {
        // One word at a time: every word is "the spoken word", no extra pop on top of the entry animation
        style.wordPop = false;
    }
}

function parseWeight(weight) {
    if (weight === 'bold') return 700;
    if (weight === 'normal' || weight === undefined || weight === null || weight === '') return 400;
    const n = parseInt(weight, 10);
    return Number.isFinite(n) ? n : 400;
}

/**
 * Font family + weight -> the exact file/name libass must use and the CSS equivalent for preview
 * @returns {{ assName, assBold, cssFamily, cssWeight, file, widthFactor }}
 */
function resolveFont(family, weight) {
    const name = String(family || '').replace(/['"]/g, '').split(',')[0].trim();
    const w = parseWeight(weight);
    const entries = fontManifest.filter(f => f.family.toLowerCase() === name.toLowerCase());
    const widthFactor = (WIDTH_FACTORS[name.toLowerCase()] || 0.6) * (w >= 800 ? 1.06 : 1);

    if (entries.length) {
        const best = entries.reduce((a, b) => (Math.abs(b.weight - w) < Math.abs(a.weight - w) ? b : a));
        // Bold-style files share the plain family name and are selected with the bold flag;
        // other weights (600/800/900) carry their own family name inside the file
        const isBoldStyle = /bold/i.test(best.subfamily) && best.assName.toLowerCase() === name.toLowerCase();
        return { assName: best.assName, assBold: isBoldStyle ? -1 : 0, cssFamily: best.family, cssWeight: best.weight, file: best.file, widthFactor };
    }
    if (WINDOWS_FONTS.includes(name.toLowerCase())) {
        return { assName: name, assBold: w >= 600 ? -1 : 0, cssFamily: name, cssWeight: w >= 600 ? 700 : 400, file: null, widthFactor };
    }
    return resolveFont('Archivo Black', 400);
}

/**
 * CSS color (#RGB, #RRGGBB, rgb(), rgba()) -> { r, g, b, a } with a in 0..1
 */
function parseColor(css, fallback = { r: 0, g: 0, b: 0, a: 1 }) {
    if (!css) return fallback;
    const value = String(css).trim();
    const rgba = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
    if (rgba) return { r: +rgba[1], g: +rgba[2], b: +rgba[3], a: rgba[4] !== undefined ? Math.max(0, Math.min(1, parseFloat(rgba[4]))) : 1 };
    let hex = value.replace('#', '');
    if (/^[0-9a-f]{3}$/i.test(hex)) hex = hex.split('').map(c => c + c).join('');
    if (/^[0-9a-f]{6}$/i.test(hex)) return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16), a: 1 };
    return fallback;
}

/**
 * { r, g, b, a } -> ASS &HAABBGGRR (ASS alpha: 00 opaque, FF transparent)
 */
function toAss(c) {
    const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
    return `&H${h((1 - c.a) * 255)}${h(c.b)}${h(c.g)}${h(c.r)}`;
}

function toCss(c) {
    return `rgba(${c.r},${c.g},${c.b},${c.a})`;
}

/**
 * Resolve a caption template into concrete styling.
 * @param {{ template?: string, preset?: object, aspectRatio?: string, animation?: string }} opts
 */
function resolveCaptionStyle(opts = {}) {
    // A library style picked by name works with or without the preset row (older projects, servers
    // that do not know it yet); a preset row of the same name keeps its own colors/sizes
    const lib = libraryStyle((opts.preset && opts.preset.name) || opts.template);
    if (lib && !(opts.preset && typeof opts.preset === 'object')) opts = { ...opts, preset: lib };
    const style = resolveBaseStyle(opts);
    if (lib) applyEffects(style, lib.fx);
    // A font the user picked stays even for non-Latin text when it has the script's letters
    style.userFont = !!(opts.overrides && opts.overrides.font);
    applyOverrides(style, opts.overrides || {});
    // opts.language / opts.script: detectScript() result or a language code; opts.text: caption text
    // (used to detect the script when no language is given). Latin text leaves the style untouched.
    try {
        if (LS && (opts.language || opts.script || opts.text)) {
            const info = LS.resolveLanguage(opts.language || opts.script, opts.text || '');
            applyScript(style, info, opts.text || '');
        }
    } catch (e) {
        // keep the style as it is
    }
    const baseHeight = style.vertical ? 1920 : 1080;
    scaleToResolution(style, style.playResY / baseHeight);
    finishStyle(style);
    return style;
}

/**
 * Caption font and layout for a writing system:
 * - Arabic/Urdu/Hindi/Bengali/Thai/Hebrew/CJK...: the script's font (bundled Noto file when present,
 *   Windows system font otherwise), no uppercase, per-script glyph width, RTL flag
 * - Cyrillic/Greek/extended Latin: the chosen font stays if it has every letter, else Segoe UI
 * - plain Latin (English...): nothing changes
 */
function applyScript(style, info, text) {
    if (!info) return;
    const bold = (style.font && style.font.cssWeight >= 600) || (style.font && style.font.assBold === -1);
    const keepIfCovered = info.latin || info.script === 'cyrillic' || info.script === 'greek';
    if (keepIfCovered) {
        const letters = LS.extendedLetters(text);
        if (!letters.length) return; // English / Latin-1: exactly as before
        const f = style.font;
        const file = f.file ? path.join(FONT_DIR, f.file)
            : path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', f.systemFile || WINDOWS_FONT_FILES[String(f.assName).toLowerCase()] || 'missing.ttf');
        const covered = LS.fontCovers(file, letters);
        if (covered !== false) return;
        const sys = LS.fontForScript(info.latin ? 'latin' : info.script, bold, info.lang);
        style.font = {
            assName: sys.family, assBold: bold ? -1 : 0, cssFamily: sys.family, cssWeight: bold ? 700 : 400,
            file: null, systemFile: sys.systemFile, widthFactor: 0.6 * (bold ? 1.06 : 1)
        };
        style.scriptFont = true;
        return;
    }
    style.script = info.script;
    style.lang = info.lang;
    style.rtl = !!info.rtl;
    style.complexScript = true;
    if (!info.cased) style.uppercase = false;
    // Slanted (synthetic italic) Arabic/Indic letters look broken: the spoken word keeps its color only
    style.activeItalic = false;
    // The user picked a font that has this script's letters (e.g. Noto Naskh Arabic for Urdu): keep it
    if (style.userFont && style.font && style.font.file) {
        const letters = LS.extendedLetters(text).slice(0, 200);
        if (letters.length && LS.fontCovers(path.join(FONT_DIR, style.font.file), letters) === true) {
            const nastaliq = /nastaliq/i.test(style.font.cssFamily);
            const auto = LS.fontForScript(info.script, bold, info.lang);
            style.font = { ...style.font, widthFactor: nastaliq ? 0.46 : (auto.nastaliq ? 0.5 : auto.widthFactor) };
            style.scriptFont = true;
            style.nastaliq = nastaliq;
            if (nastaliq) style.fontSize = Math.round(style.fontSize * 1.1);
            return;
        }
    }
    const f = LS.fontForScript(info.script, bold, info.lang);
    style.font = {
        assName: f.family,
        // Bundled files: the bold flag picks the Bold file of the family; system fonts: synthetic/real bold
        assBold: (f.bundled ? f.bold : bold) ? -1 : 0,
        cssFamily: f.family,
        cssWeight: (f.bundled ? f.bold : bold) ? 700 : 400,
        file: f.file,
        systemFile: f.systemFile,
        widthFactor: f.widthFactor
    };
    style.scriptFont = true;
    style.nastaliq = !!f.nastaliq;
    // Nastaliq letters are small for their size and stack diagonally: a little larger
    if (f.nastaliq) style.fontSize = Math.round(style.fontSize * 1.1);
}

function resolveBaseStyle(opts) {
    const ratio = opts.aspectRatio || '16:9';
    const vertical = ratio === '9:16';
    const square = ratio === '1:1';
    // The renderer passes the output size so ASS PlayRes matches the video exactly; previews and
    // older callers pass neither and keep the original 1080p layout.
    const even = (n) => Number.isFinite(n) && n >= 2 ? Math.max(2, Math.round(n / 2) * 2) : 0;
    const playResX = even(Number(opts.width)) || (vertical || square ? 1080 : 1920);
    const playResY = even(Number(opts.height)) || (vertical ? 1920 : 1080);
    const preset = opts.preset && typeof opts.preset === 'object' ? opts.preset : null;

    let style;
    if (preset) {
        const pos = String(preset.position || 'bottom-center');
        const boxed = parseInt(preset.border_style, 10) === 3 || parseInt(preset.border_style, 10) === 4;
        const boxOpacity = preset.back_alpha !== undefined && preset.back_alpha !== null && Number(preset.back_alpha) > 0
            ? Math.min(1, Number(preset.back_alpha)) : 0.85;
        let fontSize = Number(preset.font_size) > 0 ? Math.round(Number(preset.font_size)) : 64;
        if (vertical && fontSize < 72) fontSize = 72;
        const shadowColor = parseColor(preset.shadow_color, { r: 0, g: 0, b: 0, a: 0.8 });
        style = {
            name: preset.name || 'Preset',
            font: resolveFont(preset.font_family, preset.font_weight),
            fontSize,
            primary: parseColor(preset.font_color, { r: 255, g: 255, b: 255, a: 1 }),
            outline: parseColor(preset.stroke_color, { r: 0, g: 0, b: 0, a: 1 }),
            highlight: parseColor(preset.highlight_color, { r: 255, g: 215, b: 0, a: 1 }),
            highlightStroke: parseColor(preset.highlight_stroke || preset.stroke_color, { r: 0, g: 0, b: 0, a: 1 }),
            shadow: shadowColor,
            outlineWidth: Math.max(0, Number(preset.stroke_width) || 0),
            // The preview's shadow is a soft blur under the text (CSS "0 4px <blur>"), not a hard offset copy
            shadowDepth: 0,
            softShadow: (Number(preset.shadow_blur) || 0) > 0 ? { blur: Math.min(24, Number(preset.shadow_blur)), offset: 4 } : null,
            box: boxed ? { ...parseColor(preset.box_color || preset.back_color, { r: 0, g: 0, b: 0, a: 1 }), a: boxOpacity } : null,
            uppercase: !!Number(preset.uppercase) || preset.uppercase === true,
            wordPop: false,
            animation: String(preset.animation || opts.animation || 'pop').toLowerCase().replace('_', '-'),
            alignment: pos.startsWith('top') ? 8 : (pos === 'middle' ? 5 : 2),
            marginH: vertical ? 100 : (square ? 90 : 120),
            marginV: pos === 'middle' ? 0 : (vertical ? 160 : (square ? 100 : 80))
        };
        const fx = GRADIENT_PRESETS.find(g => style.name.toLowerCase().includes(g.match));
        if (fx) {
            style.gradient = fx.stops ? fx.stops.map(([at, color]) => ({ at, color: parseColor(color) })) : null;
            style.glow = parseColor(fx.glow);
        }
    } else {
        const b = BUILTIN_STYLES[opts.template] || BUILTIN_STYLES.mrbeast;
        style = {
            name: b.label,
            font: resolveFont(b.font, b.weight),
            fontSize: vertical ? 78 : 64,
            primary: { r: 255, g: 255, b: 255, a: 1 },
            outline: { r: 0, g: 0, b: 0, a: 1 },
            highlight: parseColor(b.highlight),
            highlightStroke: { r: 0, g: 0, b: 0, a: 1 },
            shadow: { r: 0, g: 0, b: 0, a: 0.5 },
            outlineWidth: b.stroke,
            shadowDepth: b.shadow,
            box: null,
            uppercase: true,
            wordPop: true,
            animation: b.animation,
            alignment: 2,
            marginH: 60,
            marginV: vertical ? 420 : (square ? 140 : 90)
        };
    }
    style.playResX = playResX;
    style.playResY = playResY;
    style.vertical = vertical;
    style.square = square;
    style.gradient = style.gradient || null;
    style.glow = style.glow || null;
    return style;
}

/** Scale font, margins and effects with a smaller output resolution (PlayRes already matches it). */
function scaleToResolution(style, scale) {
    if (!(scale > 0) || scale === 1) return;
    const px = (n) => Math.max(1, Math.round((Number(n) || 0) * scale));
    style.fontSize = px(style.fontSize);
    style.marginH = Math.max(0, px(style.marginH));
    style.marginV = Math.max(0, px(style.marginV));
    if (style.outlineWidth > 0) style.outlineWidth = Math.max(1, Math.round(style.outlineWidth * scale));
    if (style.shadowDepth > 0) style.shadowDepth = px(style.shadowDepth);
    if (style.softShadow) style.softShadow = { ...style.softShadow, blur: px(style.softShadow.blur), offset: px(style.softShadow.offset) };
}

/**
 * User choices from the dashboard / editor on top of the preset:
 * { font: 'Family:weight', sizeScale, position: 'top'|'middle'|'bottom', uppercase, primary, highlight, animation, maxWords }
 */
function applyOverrides(style, o) {
    if (o.font) {
        const [family, weight] = String(o.font).split(':');
        style.font = resolveFont(family, weight || 400);
    }
    const scale = Number(o.sizeScale);
    if (scale > 0 && scale !== 1) style.fontSize = Math.round(style.fontSize * Math.min(1.8, Math.max(0.5, scale)));
    if (['top', 'middle', 'bottom'].includes(o.position)) {
        const from = style.alignment;
        style.alignment = o.position === 'top' ? 8 : (o.position === 'middle' ? 5 : 2);
        if (style.alignment === 5) style.marginV = 0;
        else if (style.alignment !== from) style.marginV = style.vertical ? 260 : (style.square ? 110 : 80);
    }
    if (typeof o.uppercase === 'boolean') style.uppercase = o.uppercase;
    if (o.primary) style.primary = parseColor(o.primary, style.primary);
    if (o.highlight) {
        // A custom highlight color replaces the preset's gradient
        style.highlight = parseColor(o.highlight, style.highlight);
        style.gradient = null;
        style.glow = null;
    }
    if (o.animation) style.animation = String(o.animation).toLowerCase().replace('_', '-');
    const maxWords = parseInt(o.maxWords, 10);
    if (maxWords >= 1 && maxWords <= 6) style.maxWords = maxWords;
}

function finishStyle(style) {
    const { playResX, vertical, square } = style;
    // No outlines on caption letters (clean look); legibility comes from the shadow.
    // Styles built on an outline (film subtitle, hollow, comic) keep theirs.
    if (!style.keepOutline) style.outlineWidth = 0;
    if (!style.softShadow && !(style.shadowDepth > 0) && !style.box) style.softShadow = { offset: 3, blur: 10 };
    // Like the website's live preview: gradient presets (Viral Red, Cyber Cyan, Submagic...) give the
    // other words a soft white glow
    if (style.gradient && !style.box && !style.textGlow) style.textGlow = { r: 255, g: 255, b: 255, a: 0.55 };
    style.maxWords = style.maxWords || (vertical || square ? 3 : 4);
    style.lineWidth = playResX - 2 * style.marginH;
    style.charWidth = style.fontSize * style.font.widthFactor * (style.uppercase && !style.complexScript ? 1.08 : 1);
    // Plain values for the editor preview (renderer process)
    style.css = {
        family: style.font.cssFamily, weight: style.font.cssWeight,
        primary: toCss(style.primary), outline: toCss(style.outline), highlight: toCss(style.highlight),
        highlightStroke: toCss(style.highlightStroke), shadow: toCss(style.shadow), box: style.box ? toCss(style.box) : null,
        gradient: style.gradient ? `linear-gradient(to bottom, ${style.gradient.map(g => `${toCss(g.color)} ${Math.round(g.at * 100)}%`).join(', ')})` : null,
        glow: style.glow ? toCss(style.glow) : null,
        textGlow: style.textGlow ? toCss(style.textGlow) : null,
        softShadow: style.softShadow ? `0 ${style.softShadow.offset}px ${style.softShadow.blur}px ${toCss(style.shadow)}` : null,
        direction: style.rtl ? 'rtl' : 'ltr',
        fx: style.fx || null,
        pill: style.pill ? toCss(style.pill) : null,
        glassBox: style.glassBox ? toCss(style.glassBox) : null,
        outlineWidth: style.outlineWidth || 0
    };
    if (style.scriptFont && LS) {
        try { style.css.familyStack = LS.cssFontStack(style.script || 'latin', style.font.cssWeight >= 600, style.lang || null, style.font.cssFamily); } catch (e) {}
    }
    style.metrics = fontMetrics(style.font);
    // fontSize is in CSS pixels (em), like the website preview; libass needs the line-box size
    style.assFontSize = Math.round(style.fontSize * style.metrics.emBox);
}

/**
 * @font-face rules for the bundled caption fonts (editor preview)
 */
function fontFaceCss(fontUrlBase) {
    return fontManifest.map(f =>
        `@font-face{font-family:'${f.family}';font-weight:${f.weight};font-style:normal;src:url('${fontUrlBase}${f.file}') format('truetype');}`
    ).join('\n');
}

/**
 * Color of a gradient at position t (0 top .. 1 bottom)
 */
function gradientAt(stops, t) {
    let a = stops[0];
    let b = stops[stops.length - 1];
    for (let i = 0; i < stops.length - 1; i++) {
        if (t >= stops[i].at && t <= stops[i + 1].at) { a = stops[i]; b = stops[i + 1]; break; }
    }
    const k = b.at > a.at ? Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at))) : 0;
    const mix = (x, y) => x + (y - x) * k;
    return { r: mix(a.color.r, b.color.r), g: mix(a.color.g, b.color.g), b: mix(a.color.b, b.color.b), a: mix(a.color.a, b.color.a) };
}

function builtinStyleList() {
    return Object.entries(BUILTIN_STYLES).map(([value, s]) => ({ value, label: s.label }));
}

module.exports = { resolveCaptionStyle, resolveFont, parseColor, toAss, gradientAt, fontFaceCss, builtinStyleList, CAPTION_FONTS, FONT_DIR, BUILTIN_STYLES, STYLE_LIBRARY, libraryStyle };
