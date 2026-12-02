/* Append the ROUND 57b change lines to CHANGES.md as clean UTF-8 (no BOM). */
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'CHANGES.md');
const lines = [
    '- ROUND 57b — measured the live quota payloads: `remainingFraction` is ONE weekly bucket per GROUP repeated on every model, and the 5h bucket (always ~100%) was hiding the weekly number. src/engine/antigravityQuota.js now keeps both windows, uses the limiting one, and flags grouped models as shared — lead',
    '- ROUND 57b — NEW per account+model cooldown store (~/.vidpulse-studio/antigravity_model_cooldowns.json): a 429 "quota will reset after 149h34m54s" is invisible to both quota endpoints, so it is learned from the provider answer, persisted across restarts, and honoured by pickAccount/feasibleAccounts/rankCandidates; 404 → unsupported 24h, 503 capacity → 90s, any 2xx clears it — lead',
    '- ROUND 57b — root cause of the CMD error the user reported: CLIProxyAPI stores the LAST error per credential, so one 404 on gemini-3.8-flash-high set `status: error`, classifyCredentialReason() mapped it to AG_AUTH and chatCompletion() refused to send anything while every other model was answering. Added an AG_MODEL/modelLevel verdict; getUnavailableReason() and getCredentialBlockReason() no longer treat a model-level refusal as a dead account — lead',
    '- ROUND 57b — src/engine/antigravityManager.js failover rewritten: candidates come from rankCandidates() (proxy-advertised ∩ Google-available ∩ not cooling), the three-transient-failure break is gone (it ended runs on the old hardcoded trio before a healthy model was reached), a 100s budget bounds the walk, lastServedModel is remembered, and expected failover is console.log instead of console.warn — lead',
    '- ROUND 57b — Connect Accounts now renders one row per shared quota group with a chip per model and its own state (ready / out of quota · resets in Xd Yh / busy · retrying / not offered by Google / no quota left), a count of cooling models, and a note explaining the shared budget; duplicated Google display names fall back to the model id — lead',
    '- ROUND 57b — CSS: group separators drawn with ::before so a line never ends on a dangling dot, shared-budget note no longer collapses into columns at 375px, chips become full-width stacked rows on phones (no clipped model names), strip summary wraps instead of truncating — lead',
    '- ROUND 57b — NEW scripts/test-round57b-quota-truth.js (21 checks), scripts/e2e/quota-probe-57b.js (8 screenshots at 1440/768/375, 0 problems), scripts/round57b-dump.js, scripts/round57b-probe-models.js, scripts/round57b-verify-live.js (real accounts: image model 429 → served by gemini-3-flash, both cooldowns 149.5h, no cascade failure) — lead',
    '- ROUND 57b — gates: R57b 21/21, R57 26/26, R56 26/26, R55 113/0, ui-probe 0 problems (two-tab Control Room untouched); evidence screenshots/after/round57b-quota/ — lead'
];
fs.appendFileSync(file, lines.join('\r\n') + '\r\n', 'utf8');
const buf = fs.readFileSync(file);
console.log('appended ' + lines.length + ' lines; bytes=' + buf.length + '; BOM=' +
    (buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF ? 'yes' : 'no'));
