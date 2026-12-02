#!/usr/bin/env node
/**
 * VidPulse Master Key Generator (CLI)
 * ------------------------------------
 * Generates master license keys that activate as Admin / Unlimited
 * locally in the desktop app (HMAC check in ota/master-keys.js).
 *
 * Usage (from the project root, in cmd / PowerShell / bash):
 *   node scripts/keygen.js                          -> 1 ADMIN key (never expires)
 *   node scripts/keygen.js --type admin             -> ADMIN key (unlimited + admin panel)
 *   node scripts/keygen.js --type unlimited         -> UNLIMITED key (no limits, no admin)
 *   node scripts/keygen.js --type lifetime          -> LIFETIME key (unlimited, marked lifetime)
 *   node scripts/keygen.js --days 30                -> unlimited key expiring in 30 days
 *   node scripts/keygen.js --count 5                -> generate 5 keys
 *   node scripts/keygen.js --verify VP-ADMIN-...    -> verify a key offline
 *
 * The signing secret lives in scripts/license-secret.json (auto-created on first run).
 * Keep the SAME secret in ota/master-keys.js, or locally generated keys will not verify.
 * This is local master-key tooling only — it is not shared with any website.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SECRET_FILE = path.join(__dirname, 'license-secret.json');

const TYPES = {
    ADMIN:     { code: 'ADMIN', label: 'Admin (unlimited limits + admin panel)' },
    UNLIMITED: { code: 'UNLTD', label: 'Unlimited (no limits, no admin panel)' },
    LIFETIME:  { code: 'LIFE',  label: 'Lifetime (unlimited, shown as Lifetime license)' },
};

function loadOrCreateSecret() {
    try {
        const raw = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8'));
        if (raw && raw.secret) return raw.secret;
    } catch (e) { /* first run -> create */ }
    const secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE, JSON.stringify({ secret, note: 'Local master-key tooling only: keep this secret in sync with ota/master-keys.js' }, null, 2), 'utf8');
    return secret;
}

/** HMAC-SHA256 over "TYPE|SERIAL|EXPIRY" -> first 10 hex chars */
function sign(payload, secret) {
    return crypto.createHmac('sha256', secret).update(payload).digest('hex').slice(0, 10).toUpperCase();
}

function expiryStamp(days) {
    if (!days || days <= 0) return '00000000'; // never expires
    const d = new Date(Date.now() + days * 86400000);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
}

function generateKey(typeName, days, secret) {
    const type = TYPES[typeName] ? TYPES[typeName].code : TYPES.ADMIN.code;
    const serial = crypto.randomBytes(4).toString('hex').toUpperCase(); // 8 chars
    const expiry = expiryStamp(days);
    const payload = `${type}|${serial}|${expiry}`;
    const sig = sign(payload, secret);
    return `VP-${type}-${serial}-${expiry}-${sig}`;
}

/** Mirror of the local master-key check: rebuild payload, re-sign, compare. */
function verifyKey(key, secret) {
    const norm = String(key || '').trim().toUpperCase().replace(/\s+/g, '');
    const m = norm.match(/^VP-(ADMIN|UNLTD|LIFE)-([0-9A-F]{8})-([0-9]{8}|00000000)-([0-9A-F]{10})$/);
    if (!m) return { valid: false, reason: 'bad format (expected VP-TYPE-SERIAL-EXPIRY-SIG)' };
    const [, type, serial, expiry, sig] = m;
    const expected = sign(`${type}|${serial}|${expiry}`, secret);
    if (sig !== expected) return { valid: false, reason: 'signature mismatch (wrong secret?)' };
    let expiresAt = null;
    if (expiry !== '00000000') {
        expiresAt = new Date(`${expiry.slice(0, 4)}-${expiry.slice(4, 6)}-${expiry.slice(6, 8)}T23:59:59Z`).toISOString();
        if (Date.now() > new Date(expiresAt).getTime()) return { valid: false, reason: `expired on ${expiresAt}` };
    }
    return { valid: true, type, serial, expiresAt };
}

function main() {
    const argv = process.argv.slice(2);
    const get = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; };
    const has = (flag) => argv.includes(flag);

    const secret = loadOrCreateSecret();

    if (has('--verify')) {
        const key = argv[argv.indexOf('--verify') + 1];
        if (!key) { console.error('Usage: node scripts/keygen.js --verify VP-ADMIN-....'); process.exit(1); }
        const res = verifyKey(key, secret);
        console.log(JSON.stringify(res, null, 2));
        process.exit(res.valid ? 0 : 1);
    }

    const typeArg = (get('--type') || 'admin').toUpperCase();
    const typeName = typeArg === 'UNLTD' || typeArg === 'UNLIMITED' ? 'UNLIMITED'
        : typeArg === 'LIFE' || typeArg === 'LIFETIME' ? 'LIFETIME' : 'ADMIN';
    const days = parseInt(get('--days') || '0', 10) || 0;
    const count = Math.max(1, parseInt(get('--count') || '1', 10) || 1);

    console.log(`VidPulse Master Key Generator  (type: ${TYPES[typeName].label}, expiry: ${days > 0 ? days + ' days' : 'never'})`);
    console.log('-'.repeat(64));
    const keys = [];
    for (let i = 0; i < count; i++) {
        const k = generateKey(typeName, days, secret);
        keys.push(k);
        console.log(`  ${k}`);
    }
    console.log('-'.repeat(64));
    console.log('Activate in the app: License tab -> paste key -> Activate.');
    console.log('Local-only: ota/master-keys.js must use the same secret (scripts/license-secret.json).');
}

module.exports = { generateKey, verifyKey, loadOrCreateSecret, TYPES };
if (require.main === module) main();
