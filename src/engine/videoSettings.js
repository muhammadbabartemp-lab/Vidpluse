/**
 * VidPulse AI Desktop - persistent global video quality settings.
 * Shared by the main process and usable from plain Node (test harness): the
 * settings directory may be overridden with VIDPULSE_SETTINGS_DIR.
 */
const fs = require('fs');
const path = require('path');
const config = require('../../config');

const FILE_NAME = 'video-settings.json';
const RESOLUTIONS = ['1080p', '720p', '480p'];
const FPS_VALUES = [30, 24, 29.97, 23.976, 23];
const FPS_ARGS = {
    30: '30',
    24: '24',
    23: '23',
    29.97: '30000/1001',
    23.976: '24000/1001'
};
const SHORT_EDGE = { '1080p': 1080, '720p': 720, '480p': 480 };

function invalid(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
}

function defaults() {
    return { resolution: '1080p', fps: 30, kbps: 6000, gpuEnabled: true };
}

/** Strict boolean with a safe fallback; unknown values keep the default. */
function coerceBool(value, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') {
        if (value === 0) return false;
        if (value === 1) return true;
        return fallback;
    }
    if (typeof value === 'string') {
        const v = value.trim().toLowerCase();
        if (v === 'false' || v === '0' || v === 'off' || v === 'no') return false;
        if (v === 'true' || v === '1' || v === 'on' || v === 'yes') return true;
    }
    return fallback;
}

/** Directory that holds video-settings.json. Never logs its contents. */
function settingsDir() {
    if (process.env.VIDPULSE_SETTINGS_DIR) {
        return path.resolve(process.env.VIDPULSE_SETTINGS_DIR);
    }
    let electronApp = null;
    try {
        const electron = require('electron');
        // Plain Node resolves "electron" to a path string, not an object with .app.
        if (electron && typeof electron === 'object' && electron.app && typeof electron.app.getPath === 'function') {
            electronApp = electron.app;
        }
    } catch (e) { /* Electron is unavailable outside the app */ }
    if (electronApp) {
        try { return electronApp.getPath('userData'); } catch (e) { /* fall through */ }
    }
    return config.paths.userData;
}

function settingsFile() {
    return path.join(settingsDir(), FILE_NAME);
}

function normalize(input) {
    const src = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
    const base = defaults();
    const out = {};

    if (src.resolution === undefined || src.resolution === null || src.resolution === '') {
        out.resolution = base.resolution;
    } else {
        const resolution = String(src.resolution).trim();
        if (!RESOLUTIONS.includes(resolution)) throw invalid('invalid-resolution', 'Choose 1080p, 720p or 480p.');
        out.resolution = resolution;
    }

    if (src.fps === undefined || src.fps === null || src.fps === '') {
        out.fps = base.fps;
    } else {
        const fps = Number(src.fps);
        if (!Number.isFinite(fps) || !FPS_VALUES.includes(fps)) throw invalid('invalid-fps', 'Choose 30, 24, 29.97, 23.976 or 23 fps.');
        out.fps = fps;
    }

    if (src.kbps === undefined || src.kbps === null || src.kbps === '') {
        out.kbps = base.kbps;
    } else {
        const kbps = Number(src.kbps);
        if (!Number.isInteger(kbps) || kbps < 200 || kbps > 10000) throw invalid('invalid-kbps', 'Bitrate must be a whole number from 200 to 10000 kbps.');
        out.kbps = kbps;
    }

    out.gpuEnabled = coerceBool(src.gpuEnabled, base.gpuEnabled);

    return out;
}

/** Saved settings or defaults; a corrupt/partial file never throws to callers. */
function load() {
    try {
        const parsed = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults();
        if (!('resolution' in parsed) || !('fps' in parsed) || !('kbps' in parsed)) return defaults();
        return normalize(parsed);
    } catch (e) {
        return defaults();
    }
}

function save(input) {
    const settings = normalize(input);
    fs.mkdirSync(settingsDir(), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2) + '\n', 'utf8');
    return settings;
}

function roundEven(value) {
    return Math.max(2, 2 * Math.round(Number(value) / 2));
}

function resolveDimensions(resolution, aspectRatio) {
    const key = RESOLUTIONS.includes(resolution) ? resolution : defaults().resolution;
    const shortEdge = SHORT_EDGE[key];
    const match = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(String(aspectRatio || ''));
    let w = match ? Number(match[1]) : 16;
    let h = match ? Number(match[2]) : 9;
    if (!w || !h) { w = 16; h = 9; }

    if (w >= h) {
        return { width: roundEven(shortEdge * w / h), height: roundEven(shortEdge) };
    }
    return { width: roundEven(shortEdge), height: roundEven(shortEdge * h / w) };
}

function fpsInfo(fps) {
    const value = FPS_VALUES.includes(Number(fps)) ? Number(fps) : defaults().fps;
    return { value, arg: FPS_ARGS[value] || '30' };
}

/** Copy of payload with valid per-job videoSettings, else the global settings. */
function withDefaults(payload, settings) {
    const copy = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? { ...payload } : {};
    let fallback;
    try { fallback = normalize(settings); } catch (e) { fallback = defaults(); }
    if (!('videoSettings' in copy) || copy.videoSettings === undefined || copy.videoSettings === null) {
        copy.videoSettings = fallback;
        return copy;
    }
    try { copy.videoSettings = normalize(copy.videoSettings); } catch (e) { copy.videoSettings = fallback; }
    return copy;
}

module.exports = { defaults, normalize, load, save, resolveDimensions, fpsInfo, withDefaults };
