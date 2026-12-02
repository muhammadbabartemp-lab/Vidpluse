<?php
/**
 * VidPulse Master Key Check  (local master-key tooling reference only)
 * ========================================================================
 * The desktop build is LOCAL ONLY: ota/master-keys.js verifies generated keys
 * offline and never contacts a website. This PHP file is kept only as a
 * reference implementation of the same HMAC check for private/offline use.
 * It must NOT be published to or shared with any online service.
 *
 * The $master['type'] mapping:
 *   ADMIN  -> user role 'admin', unlimited plan, never expires
 *   UNLTD  -> normal user, unlimited plan (respects master expiry)
 *   LIFE   -> normal user, unlimited plan, lease marked lifetime
 *
 * Keep scripts/license-secret.json (desktop repo) and MASTER_SECRET below identical.
 */

if (!defined('VPULSE_MASTER_SECRET')) {
    // CHANGE THIS to the secret from scripts/license-secret.json after first run
    define('VPULSE_MASTER_SECRET', 'PUT-THE-SECRET-FROM-license-secret.json-HERE');
}

/** Verify a master key offline. Returns ['type','serial','expires_at'] or null. */
function vpulse_master_key_check($key_code) {
    $norm = strtoupper(preg_replace('/\s+/', '', (string)$key_code));
    if (!preg_match('/^VP-(ADMIN|UNLTD|LIFE)-([0-9A-F]{8})-([0-9]{8}|00000000)-([0-9A-F]{10})$/', $norm, $m)) {
        return null;
    }
    list(, $type, $serial, $expiry, $sig) = $m;
    $payload = $type . '|' . $serial . '|' . $expiry;
    $expected = strtoupper(substr(hash_hmac('sha256', $payload, VPULSE_MASTER_SECRET), 0, 10));
    if (!hash_equals($expected, $sig)) return null; // constant-time compare

    $expires_at = null;
    if ($expiry !== '00000000') {
        $ts = strtotime($expiry[0].$expiry[1].$expiry[2].$expiry[3] . '-' . $expiry[4].$expiry[5] . '-' . $expiry[6].$expiry[7] . ' 23:59:59 UTC');
        if ($ts !== false && $ts < time()) return null; // expired
        $expires_at = gmdate('Y-m-d H:i:s', $ts);
    }
    return ['type' => $type, 'serial' => $serial, 'expires_at' => $expires_at];
}

/**
 * Build a local session for a verified master key: unlimited lease + token in
 * the SAME shape the desktop app expects. No remote service is involved.
 *
 * NOTE: adapt the marked lines to your license.php internals — the two helpers
 * you already have for (a) issuing a JWT token and (b) building the lease array.
 */
function vpulse_master_key_activate($db, $device_id, $master) {
    // --- 1. Resolve or create the backing user account ---------------------
    $email = 'master_' . strtolower($master['serial']) . '@master.local';

    // ADAPT: use your existing user-lookup/creation code
    $stmt = $db->prepare("SELECT id, name, email, role FROM users WHERE email = ? LIMIT 1");
    $stmt->execute([$email]);
    $user = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$user) {
        // ADAPT: use your existing user-insert code (random password, verified)
        $ins = $db->prepare("INSERT INTO users (name, email, password_hash, role, email_verified, created_at) VALUES (?,?,?,?,1,NOW())");
        $ins->execute(['Master ' . $master['serial'], $email, password_hash(bin2hex(random_bytes(16)), PASSWORD_DEFAULT), $master['type'] === 'ADMIN' ? 'admin' : 'user']);
        $uid = $db->lastInsertId();
        $stmt->execute([$email]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);
    } elseif ($master['type'] === 'ADMIN' && $user['role'] !== 'admin') {
        $db->prepare("UPDATE users SET role = 'admin' WHERE id = ?")->execute([$user['id']]);
        $user['role'] = 'admin';
    }

    // --- 2. Build the unlimited plan/lease (same JSON shape as normal activation) ---
    $plan = [
        'name'             => $master['type'] === 'ADMIN' ? 'Admin' : ($master['type'] === 'LIFE' ? 'Lifetime' : 'Unlimited'),
        'daily_video_limit' => 0,   // 0 = unlimited in the desktop UI
        'daily_hours'       => 0,   // 0 = unlimited
        'max_video_mins'    => 0,   // 0 = unlimited
    ];
    $lease = [
        'key_code'          => strtoupper(preg_replace('/\s+/', '', $_POST['key_code'] ?? '')),
        'is_master'         => true,
        'master_type'       => $master['type'],
        'is_unlimited'      => true,
        'lifetime'          => $master['type'] === 'LIFE',
        'plan'              => $plan,
        'device_id'         => $device_id,
        'expires_at'        => $master['expires_at'],          // null = never
        'activated_at'      => gmdate('c'),
    ];

    // --- 3. Mint a session token -------------------------------------------
    // ADAPT: call your existing token-issuer (the same one license.php uses),
    // e.g. vpulse_issue_token($user) — must match what the desktop expects.
    $token = vpulse_issue_token($user); // <-- rename to your real function

    return [
        'success' => true,
        'message' => 'Master license activated — ' . $plan['name'] . ' access.',
        'token'   => $token,
        'user'    => ['id' => (int)$user['id'], 'name' => $user['name'], 'email' => $user['email'], 'role' => $user['role']],
        'lease'   => $lease,
    ];
}
