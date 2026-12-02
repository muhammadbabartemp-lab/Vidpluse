'use strict';
/**
 * ROUND 28 — real Google Flow style-lock + Character-lock proof.
 *
 * Uses the connected Google Flow account in the app's REAL userData. For every
 * built-in visual style it generates two visuals from the same two scene prompts,
 * with the user's supplied portrait attached as the Character lock reference.
 * The first successful image per style becomes that style's real preview asset.
 *
 * Launch:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-round28-flow-styles.js
 */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USERDATA = process.env.APPDATA
    ? path.join(process.env.APPDATA, 'vidpulse-ai-studio')
    : path.join(require('os').homedir(), '.vidpulse-studio');
app.setPath('userData', USERDATA);

const config = require(path.join(ROOT, 'config.js'));
const OUTDIR = path.join(config.paths.output, 'Images', 'round28-style-lock');
const ASSET_DIR = path.join(ROOT, 'src', 'app', 'assets', 'img', 'styles');
const EVIDENCE = path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles',
    process.env.VP_FLOW_STYLE_SLUGS ? 'evidence-selected.json' : 'evidence.json');
const PORTRAIT = 'C:/Users/shabb/Downloads/Gemini_Generated_Image_98pz0o98pz0o98pz.jpeg';

fs.mkdirSync(OUTDIR, { recursive: true });
fs.mkdirSync(ASSET_DIR, { recursive: true });
fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });

const STYLES = [
    { slug: 'realistic', name: 'Realistic Cinematic', instruction: 'Ultra-realistic cinematic photography, shallow depth of field, dramatic natural lighting, subtle film grain, 35mm lens' },
    { slug: 'anime', name: 'Anime', instruction: 'Japanese anime illustration style, clean linework, vivid colors, expressive characters, detailed backgrounds' },
    { slug: '3d', name: '3D Render', instruction: 'Polished 3D render, Pixar-like stylized look, soft studio lighting, smooth subsurface materials, rich shading' },
    { slug: 'watercolor', name: 'Watercolor', instruction: 'Soft watercolor painting, gentle color washes, visible paper texture, delicate brush strokes, airy composition' },
    { slug: 'dark-cinematic', name: 'Dark Cinematic', instruction: 'Moody dark cinematic photography, desaturated tones, low-key lighting, high contrast, gritty film grain' },
    { slug: 'cosmic', name: 'Cosmic', instruction: 'Cosmic space art, nebula sky, stars, vibrant deep blues and purples, dramatic sci-fi illustration' },
    { slug: 'comic', name: 'Comic', instruction: 'Bold black ink outlines, visible halftone dot shading, flat saturated comic-book colors, graphic novel panel art, high contrast' },
    { slug: 'vintage-film', name: 'Vintage Film', instruction: 'Retro 1970s film look, warm faded colors, light leaks, analog film grain, slight vignette' },
    { slug: 'cyberpunk-neon', name: 'Cyberpunk Neon', instruction: 'Cyberpunk scene, glowing neon lights, rain-slicked surfaces, futuristic technology, high contrast night palette' },
    { slug: 'digital-art', name: 'Digital Art', instruction: 'Detailed digital painting, dynamic composition, rich color palette, concept-art quality lighting' },
    { slug: 'minimal-flat', name: 'Minimal Flat', instruction: 'Clean flat vector illustration, minimal geometric shapes, bold solid colors, simple modern composition' }
];

const ONLY = String(process.env.VP_FLOW_STYLE_SLUGS || '').split(',').map(s => s.trim()).filter(Boolean);
const SELECTED = ONLY.length ? STYLES.filter(s => ONLY.includes(s.slug)) : STYLES;

const BASE_PROMPTS = [
    'A lone traveler standing at a mountain crossroads under a vast sky, full body, clear face, wide cinematic composition',
    'A quiet riverside village at dawn with a stone bridge, one traveler in the foreground, clear face, wide composition'
];
const CHARACTER = {
    prompt: 'same person as the uploaded reference portrait, same face, hair and clothing, natural pose',
    imagePath: PORTRAIT
};

const evidence = {
    at: new Date().toISOString(),
    mode: 'real FlowImageEngine + connected Google account + Character lock portrait',
    userData: USERDATA,
    outputDir: OUTDIR,
    portrait: PORTRAIT,
    portraitBytes: fs.existsSync(PORTRAIT) ? fs.statSync(PORTRAIT).size : 0,
    status: null,
    basePrompts: BASE_PROMPTS,
    styles: [],
    error: null
};

/** Flow may return JPEG bytes into a .png-named file; validate by magic bytes, not extension. */
function validImage(p) {
    if (!p || !fs.existsSync(p)) return false;
    try {
        const b = fs.readFileSync(p);
        if (b.length <= 1000) return false;
        if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;       // JPEG
        if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true; // PNG
        if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return true; // WEBP
        if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return true;       // GIF
        return false;
    } catch (e) { return false; }
}

app.whenReady().then(async () => {
    const FlowImageEngine = require(path.join(ROOT, 'src', 'engine', 'flowImageEngine.js'));
    try {
        evidence.status = await FlowImageEngine.status(true);
        console.log('FLOW_STATUS ' + JSON.stringify({
            connected: !!(evidence.status && evidence.status.connected),
            email: evidence.status && evidence.status.email
        }));
        if (!evidence.status || !evidence.status.connected) {
            throw new Error('No connected Google Flow account was found in Connect Accounts.');
        }
        if (!evidence.portraitBytes) throw new Error('The supplied Character lock portrait does not exist: ' + PORTRAIT);

        const stamp = Date.now();
        for (const style of SELECTED) {
            console.log('STYLE_START ' + style.slug + ' ' + style.name);
            const items = BASE_PROMPTS.map((prompt, i) => ({
                key: style.slug + '-' + (i + 1),
                prompt,
                outPath: path.join(OUTDIR, stamp + '-' + style.slug + '-' + (i + 1))
            }));
            const results = await FlowImageEngine.generate(items, {
                aspectRatio: '16:9',
                style: style.instruction,
                character: CHARACTER,
                onProgress: (done, total, msg) => console.log('FLOW_PROGRESS ' + style.slug + ' ' + done + '/' + total + ' ' + msg),
                onImageReady: (key, filePath) => console.log('FLOW_IMAGE_READY ' + key + ' ' + filePath)
            });
            const paths = items.map((it) => results[it.key] && results[it.key].path).filter(validImage);
            const styleEvidence = {
                slug: style.slug,
                name: style.name,
                styleInstruction: style.instruction,
                prompts: BASE_PROMPTS,
                characterPrompt: CHARACTER.prompt,
                characterPortrait: PORTRAIT,
                paths,
                errors: items.map((it) => results[it.key] && results[it.key].error).filter(Boolean)
            };
            if (paths.length) {
                const asset = path.join(ASSET_DIR, style.slug + '.png');
                fs.copyFileSync(paths[0], asset);
                styleEvidence.previewAsset = path.relative(ROOT, asset).replace(/\\/g, '/');
            }
            evidence.styles.push(styleEvidence);
            console.log('STYLE_DONE ' + style.slug + ' images=' + paths.length + '/2');
        }
    } catch (err) {
        evidence.error = { code: err && err.code, message: err && err.message };
        console.log('FLOW_STYLE_ERROR ' + JSON.stringify(evidence.error));
    } finally {
        const ok = !evidence.error && evidence.styles.length === SELECTED.length &&
            evidence.styles.every((s) => s.paths.length === 2 && s.previewAsset);
        // A partial/failed live run must never replace the canonical full-run evidence.
        const outFile = ok ? EVIDENCE : path.join(path.dirname(EVIDENCE), 'evidence-partial-' + Date.now() + (process.env.VP_FLOW_STYLE_SLUGS ? '-selected' : '') + '.json');
        fs.writeFileSync(outFile, JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + outFile);
        console.log(ok ? 'ROUND28_FLOW_STYLES_PASS' : 'ROUND28_FLOW_STYLES_FAIL');
        app.exit(ok ? 0 : 1);
    }
}).catch((err) => {
    evidence.error = { code: err && err.code, message: err && err.message, stack: err && err.stack };
    const partial = EVIDENCE.replace(/evidence(-selected)?\.json$/, 'evidence-partial-' + Date.now() + '.json');
    fs.writeFileSync(partial, JSON.stringify(evidence, null, 2));
    console.error(err && err.stack ? err.stack : String(err));
    app.exit(1);
});
