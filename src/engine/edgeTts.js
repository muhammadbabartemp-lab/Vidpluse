/**
 * VidPulse AI Desktop - Local Microsoft Edge TTS Engine
 * Generates ultra-high quality neural voiceover locally via Edge-TTS bridge with studio audio tail-padding.
 * 100% Free, Unlimited, 300+ Voices, Millisecond Timestamps.
 */

const { spawn, execFile } = require('child_process');
const execFileAsync = require('util').promisify(execFile);   // never blocks the app window
const { ffmpegPath, ffprobePath } = require('../utils/binaries');
const fs = require('fs');
const path = require('path');

class EdgeTtsEngine {
    /**
     * Synthesize speech text to MP3 file locally
     * @param {string} text
     * @param {string} voice - e.g. "en-US-RogerNeural", "en-US-ChristopherNeural", "en-US-AriaNeural"
     * @param {string} outputPath - destination .mp3 file path
     * @param {object} options - { rate: "+0%", pitch: "+0Hz", volume: "+0%" }
     * @returns {Promise<{ filePath: string, duration: number, wordTimestamps: Array }>}
     */
    static synthesize(text, voice = 'en-US-RogerNeural', outputPath, options = {}) {
        return new Promise((resolve, reject) => {
            if (!text || !text.trim()) {
                return reject(new Error('Empty text passed to TTS engine'));
            }

            const cleanText = text.trim();
            const dir = path.dirname(outputPath);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

            const vttPath = outputPath.replace(/\.mp3$/i, '.vtt');
            const rate = options.rate || '+0%';
            const pitch = options.pitch || '+0Hz';

            const args = [
                '-m', 'edge_tts',
                '--voice', voice,
                '--text', cleanText,
                '--rate', rate,
                '--pitch', pitch,
                '--write-media', outputPath,
                '--write-subtitles', vttPath
            ];

            const proc = spawn('python', args, { windowsHide: true });
            let stderr = '';

            proc.stderr.on('data', (d) => { stderr += d.toString(); });

            proc.on('close', async (code) => {
              try {
                if (code === 0 && fs.existsSync(outputPath)) {
                    // Apply Studio Audio Tail Padding (350ms) to prevent sentence cutoff
                    const tempPadPath = outputPath.replace(/\.mp3$/i, '_padded.mp3');
                    try {
                        await execFileAsync(ffmpegPath, ['-y', '-v', 'error', '-i', outputPath, '-af', 'apad=pad_dur=0.35', tempPadPath], { windowsHide: true, timeout: 120000 });
                        if (fs.existsSync(tempPadPath)) {
                            fs.unlinkSync(outputPath);
                            fs.renameSync(tempPadPath, outputPath);
                        }
                    } catch(e) {
                        console.warn('[EdgeTTS] Tail padding fallback note:', e.message);
                    }

                    // Probe accurate duration via ffprobe
                    let duration = 0;
                    try {
                        const probe = String((await execFileAsync(ffprobePath, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outputPath], { encoding: 'utf8', windowsHide: true, timeout: 120000 })).stdout || '').trim();
                        duration = parseFloat(probe) || 0;
                    } catch(e) {
                        duration = Math.max(1.0, (cleanText.split(/\s+/).length * 0.35) + 0.35);
                    }

                    // Parse VTT for word/phrase timestamps
                    const wordTimestamps = [];
                    if (fs.existsSync(vttPath)) {
                        try {
                            const vttContent = fs.readFileSync(vttPath, 'utf8');
                            const timeMatches = [...vttContent.matchAll(/(\d{2}:\d{2}:\d{2}[.,]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[.,]\d{3})/g)];
                            if (timeMatches.length > 0) {
                                for (const match of timeMatches) {
                                    const startMs = EdgeTtsEngine.parseVttTime(match[1]);
                                    const endMs = EdgeTtsEngine.parseVttTime(match[2]);
                                    wordTimestamps.push({
                                        word: cleanText,
                                        offsetMs: startMs,
                                        durationMs: Math.max(100, endMs - startMs)
                                    });
                                }
                            }
                            try { fs.unlinkSync(vttPath); } catch(e) {}
                        } catch(e) {}
                    }

                    resolve({
                        filePath: outputPath,
                        duration: Math.max(0.5, duration),
                        wordTimestamps: wordTimestamps
                    });
                } else {
                    reject(new Error(`Edge TTS synthesis failed (code ${code}): ${stderr}`));
                }
              } catch (err) { reject(err); }
            });

            proc.on('error', reject);
        });
    }

    static parseVttTime(timeStr) {
        const parts = timeStr.replace(',', '.').split(':');
        if (parts.length === 3) {
            const hours = parseFloat(parts[0]) || 0;
            const minutes = parseFloat(parts[1]) || 0;
            const seconds = parseFloat(parts[2]) || 0;
            return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000);
        }
        return 0;
    }
}

module.exports = EdgeTtsEngine;
