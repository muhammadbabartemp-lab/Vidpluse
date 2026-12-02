/**
 * VidPulse AI Desktop - Code Protection & Obfuscator
 * Protects proprietary engine logic before packaging into .exe
 */

const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const ENGINE_DIR = path.join(__dirname, '..', 'engine');

function obfuscateFile(filePath) {
    if (!fs.existsSync(filePath) || !filePath.endsWith('.js')) return;
    
    const code = fs.readFileSync(filePath, 'utf8');
    const obfuscated = JavaScriptObfuscator.obfuscate(code, {
        compact: true,
        controlFlowFlattening: true,
        controlFlowFlatteningThreshold: 0.75,
        numbersToExpressions: true,
        simplify: true,
        stringArray: true,
        stringArrayThreshold: 0.75,
        splitStrings: true,
        splitStringsChunkLength: 10,
        unicodeEscapeSequence: false
    });

    fs.writeFileSync(filePath, obfuscated.getObfuscatedCode(), 'utf8');
    console.log(`[Obfuscator] Protected ${path.basename(filePath)}`);
}

function run() {
    console.log('[Obfuscator] Starting code protection pass...');
    if (fs.existsSync(ENGINE_DIR)) {
        const files = fs.readdirSync(ENGINE_DIR);
        for (const file of files) {
            if (file.endsWith('.js')) {
                obfuscateFile(path.join(ENGINE_DIR, file));
            }
        }
    }
    console.log('[Obfuscator] Code protection complete.');
}

if (require.main === module) {
    run();
}

module.exports = run;
