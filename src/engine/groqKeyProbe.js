/**
 * VidPulse Desktop — live Groq key probe.
 *
 * Main-process only. Sends a tiny silent WAV to the same transcription endpoint
 * used by groqCaptionEngine so "the key works" really means captions will work.
 * The key is used only in the Authorization header; it is never logged or
 * returned in any result object.
 */
'use strict';

const ENDPOINT = process.env.VIDPULSE_GROQ_ENDPOINT
    || 'https://api.groq.com/openai/v1/audio/transcriptions';
const TIMEOUT_MS = 20000;
const MODEL = 'whisper-large-v3';

/** 1 second of 16 kHz mono silence as a minimal WAV payload. */
function silentWav() {
    const rate = 16000;
    const samples = rate;
    const dataBytes = samples * 2;
    const buffer = Buffer.alloc(44 + dataBytes);
    buffer.write('RIFF', 0, 'ascii');
    buffer.writeUInt32LE(36 + dataBytes, 4);
    buffer.write('WAVE', 8, 'ascii');
    buffer.write('fmt ', 12, 'ascii');
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(rate, 24);
    buffer.writeUInt32LE(rate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36, 'ascii');
    buffer.writeUInt32LE(dataBytes, 40);
    return buffer;
}

function result(ok, status, error) {
    return ok ? { ok: true, status } : { ok: false, status, error: String(error || 'Groq request failed.') };
}

/** @returns {Promise<{ok:boolean,status:string,error?:string}>} renderer-safe, no key */
async function testKey(apiKey) {
    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
        return result(false, 'missing', 'No Groq key is saved.');
    }
    if (typeof fetch !== 'function' || typeof FormData === 'undefined' || typeof Blob === 'undefined') {
        return result(false, 'unavailable', 'This runtime cannot reach Groq.');
    }
    const form = new FormData();
    form.append('file', new Blob([silentWav()], { type: 'audio/wav' }), 'key-test.wav');
    form.append('model', MODEL);
    form.append('response_format', 'verbose_json');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(ENDPOINT, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey.trim()}` },
            body: form,
            signal: controller.signal
        });
        if (res.ok) return result(true, 'ok');
        if (res.status === 401 || res.status === 403) return result(false, 'auth', 'Groq rejected this key.');
        if (res.status === 429) return result(false, 'rate_limit', 'Groq rate limit reached; try again later.');
        return result(false, 'http', `Groq request failed (HTTP ${res.status}).`);
    } catch (err) {
        if (err && err.name === 'AbortError') return result(false, 'timeout', 'Groq did not respond in time.');
        return result(false, 'network', 'Could not reach Groq. Check your network connection.');
    } finally {
        clearTimeout(timer);
    }
}

module.exports = { testKey };
