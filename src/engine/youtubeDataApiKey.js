/**
 * VidPulse desktop - main-process-only store for the YouTube Data API key (ROUND 40).
 *
 * Modelled on groqKeyStore.js. The key is encrypted at rest with Electron
 * safeStorage (DPAPI on Windows) and is never returned to the renderer: IPC
 * answers use status() only, which carries a boolean plus a masked preview
 * (at most the last four characters). When safeStorage is unavailable the
 * store FAILS CLOSED - no plaintext is ever written and nothing is reported as
 * configured. Usable from plain Node via VIDPULSE_SETTINGS_DIR (test harness).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../../config');

const FILE_NAME = 'youtube-data-key.enc';
const LABEL = 'YouTube Data API key';

function electronModule() {
    try {
        const electron = require('electron');
        return electron && typeof electron === 'object' ? electron : null;
    } catch (e) {
        return null;
    }
}

/** Electron safeStorage, or null when encryption is unavailable. */
function safeStorage() {
    const electron = electronModule();
    const storage = electron && electron.safeStorage;
    if (!storage || typeof storage.encryptString !== 'function' || typeof storage.decryptString !== 'function') return null;
    try {
        if (typeof storage.isEncryptionAvailable === 'function' && !storage.isEncryptionAvailable()) return null;
    } catch (e) {
        return null;
    }
    return storage;
}

/** Directory that holds the encrypted key. Never logs its contents. */
function storageDir() {
    if (process.env.VIDPULSE_SETTINGS_DIR) return path.resolve(process.env.VIDPULSE_SETTINGS_DIR);
    const electron = electronModule();
    if (electron && electron.app && typeof electron.app.getPath === 'function') {
        try { return electron.app.getPath('userData'); } catch (e) { /* fall through */ }
    }
    return config.paths.userData;
}

function keyFile() {
    return path.join(storageDir(), FILE_NAME);
}

/** Masked preview: at most the last four characters, never the whole key. */
function mask(key) {
    if (!key) return null;
    if (key.length <= 4) return '****';
    return '****' + key.slice(-4);
}

/** The decrypted key for main-process callers, or null when unavailable. */
function getKey() {
    const storage = safeStorage();
    if (!storage) return null; // fail closed: never fall back to a plaintext file
    try {
        const raw = fs.readFileSync(keyFile());
        if (!raw.length) return null;
        const key = storage.decryptString(raw);
        return typeof key === 'string' && key.length ? key : null;
    } catch (e) {
        return null;
    }
}

function isConfigured() {
    return getKey() !== null;
}

/** Renderer-safe status. The raw key is never part of this object. */
function status() {
    const key = getKey();
    return { configured: key !== null, masked: mask(key) };
}

/** True when the value means "remove the stored key". */
function isClear(value) {
    return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

function atomicWrite(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(temp, contents);
    fs.renameSync(temp, file);
}

/**
 * Store a key (or clear it with null/''), then return the renderer-safe status.
 * Throws with code 'E_NO_SAFE_STORAGE' rather than writing plaintext when
 * encryption is unavailable.
 */
function saveKey(value) {
    if (isClear(value)) {
        try {
            fs.rmSync(keyFile(), { force: true });
        } catch (e) {
            if (fs.existsSync(keyFile())) throw new Error(`Could not remove the stored ${LABEL}.`);
        }
        if (status().configured) throw new Error(`Could not remove the stored ${LABEL}.`);
        return status();
    }
    if (typeof value !== 'string') throw new Error(`${LABEL} must be a string.`);

    const storage = safeStorage();
    if (!storage) {
        const err = new Error('Secure storage is unavailable on this device.');
        err.code = 'E_NO_SAFE_STORAGE';
        throw err;
    }
    let encrypted;
    try {
        encrypted = storage.encryptString(value);
    } catch (e) {
        const err = new Error('Secure storage is unavailable on this device.');
        err.code = 'E_NO_SAFE_STORAGE';
        throw err;
    }
    atomicWrite(keyFile(), encrypted);
    return status();
}

module.exports = { getKey, isConfigured, status, saveKey };
