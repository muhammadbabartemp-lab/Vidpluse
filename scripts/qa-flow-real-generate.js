'use strict';
/**
 * Real Google Flow generation check using the account already connected in
 * Connect Accounts. Uses the app's REAL userData and REAL FlowImageEngine —
 * no IPC stubs, no temp profile. Generates three visuals and writes evidence.
 *
 * Launch:
 *   env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron scripts/qa-flow-real-generate.js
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
const OUTDIR = path.join(config.paths.output, 'Images');
fs.mkdirSync(OUTDIR, { recursive: true });
const EVIDENCE = path.join(ROOT, 'screenshots', 'after', 'image-generator', 'real-flow-generation.json');
fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });

const PROMPTS = [
    'A quiet lighthouse at sunrise on a rocky coast, cinematic wide shot',
    'Paper cranes floating above a sunlit city street, soft morning light',
    'A calm bookstore interior with warm lamps, editorial photography'
];

const evidence = {
    at: new Date().toISOString(),
    userData: USERDATA,
    outputDir: OUTDIR,
    mode: 'real FlowImageEngine + connected Google account',
    status: null,
    prompts: PROMPTS,
    results: null,
    error: null
};

app.whenReady().then(async () => {
    const FlowImageEngine = require(path.join(ROOT, 'src', 'engine', 'flowImageEngine.js'));
    try {
        evidence.status = await FlowImageEngine.status(true);
        console.log('FLOW_STATUS ' + JSON.stringify({
            connected: !!(evidence.status && evidence.status.connected),
            email: evidence.status && evidence.status.email,
            message: evidence.status && evidence.status.message
        }));
        if (!evidence.status || !evidence.status.connected) {
            throw new Error('No connected Google Flow account was found in Connect Accounts.');
        }

        const stamp = Date.now();
        const items = PROMPTS.map((prompt, i) => ({
            key: i,
            prompt,
            outPath: path.join(OUTDIR, `real_${stamp}_${i + 1}`)
        }));
        console.log('FLOW_GENERATE_START items=' + items.length);
        evidence.results = await FlowImageEngine.generate(items, {
            aspectRatio: '16:9',
            style: '',
            onProgress: (done, total, message) => console.log('FLOW_PROGRESS ' + done + '/' + total + ' ' + message),
            onImageReady: (key, filePath) => console.log('FLOW_IMAGE_READY ' + key + ' ' + filePath)
        });
        console.log('FLOW_RESULTS ' + JSON.stringify(evidence.results));
    } catch (err) {
        evidence.error = { code: err && err.code, message: err && err.message };
        console.log('FLOW_ERROR ' + JSON.stringify(evidence.error));
    } finally {
        fs.writeFileSync(EVIDENCE, JSON.stringify(evidence, null, 2));
        console.log('EVIDENCE ' + EVIDENCE);
        const ok = !!evidence.results && itemsOk(evidence.results);
        console.log(ok ? 'REAL_GENERATION_PASS' : 'REAL_GENERATION_FAIL');
        app.exit(ok ? 0 : 1);
    }
}).catch((err) => {
    evidence.error = { code: err && err.code, message: err && err.message };
    fs.writeFileSync(EVIDENCE, JSON.stringify(evidence, null, 2));
    console.error(err && err.stack ? err.stack : String(err));
    app.exit(1);
});

function itemsOk(results) {
    return PROMPTS.some((_, i) => {
        const r = results[i];
        return r && r.path && fs.existsSync(r.path) && fs.statSync(r.path).size > 1000;
    });
}
