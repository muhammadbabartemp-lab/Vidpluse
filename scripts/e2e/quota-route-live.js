'use strict';
/**
 * ROUND 57 live routing check — talks to the REAL local proxy and the REAL
 * Google quota endpoints, and proves the automatic account switch end to end:
 *
 *   1. read the real quota matrix (as the UI does);
 *   2. pretend account A is exhausted (quota module stubbed for one call only —
 *      no real credential is touched by the stub itself);
 *   3. let the real `prepareQuotaRouting` run: it must pause A in CLIProxyAPI,
 *      pick B, and persist B as the active account;
 *   4. read CLIProxyAPI's own credential list to confirm the pause really landed;
 *   5. pretend EVERY account is exhausted: the router must answer
 *      AG_NO_ACCOUNT with the "No other Antigravity account…" sentence;
 *   6. restore: re-enable A, clear the pause record and the active account.
 *
 * Everything is restored in `finally`, even on failure. Run with plain Node:
 *   node scripts/e2e/quota-route-live.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'screenshots', 'after', 'round57-quota');
const Quota = require(path.join(ROOT, 'src/engine/antigravityQuota.js'));
const Manager = require(path.join(ROOT, 'src/engine/antigravityManager.js'));

const log = [];
function line(text) {
    log.push(text);
    console.log(text);
}

(async () => {
    const realGetMatrix = Quota.getMatrix;
    const settingsBefore = Manager.getSettings();
    let aFile = '';
    try {
        const creds = Quota.readCredentials();
        if (creds.length < 2) throw new Error('need at least 2 credentials, found ' + creds.length);
        aFile = creds[0].file;
        line('credentials: ' + creds.map(c => c.email).join(', '));

        const real = await Quota.getMatrix({ force: true });
        line('real quota: ' + real.accounts.map(a => a.email + '=' + a.overallPercent + '%/' + a.tier).join(' | '));

        /* --- 1. account A exhausted, B healthy --- */
        const staged = {
            fetchedAt: Date.now(),
            cached: false,
            accounts: real.accounts.map((acc, i) => i === 0
                ? {
                    ...acc,
                    models: acc.models.map(m => ({ ...m, percent: 0 })),
                    usableModels: 0,
                    overallPercent: 0
                }
                : acc)
        };
        Quota.getMatrix = async () => staged;
        const switchResult = await Manager.prepareQuotaRouting('gemini-3-flash');
        line('switch routing: ' + JSON.stringify(switchResult));

        const pausedProxy = await Manager.listManagedCredentials();
        const aRow = pausedProxy.find(c => c.file === aFile);
        line('proxy after switch: ' + JSON.stringify(pausedProxy.map(c => ({ e: c.email, disabled: c.disabled }))));

        /* --- 2. every account exhausted --- */
        const allDead = {
            fetchedAt: Date.now(),
            cached: false,
            accounts: real.accounts.map(acc => ({
                ...acc,
                models: acc.models.map(m => ({ ...m, percent: 0 })),
                usableModels: 0,
                overallPercent: 0
            }))
        };
        Quota.getMatrix = async () => allDead;
        const blockedResult = await Manager.prepareQuotaRouting('gemini-3-flash');
        line('blocked routing: ' + JSON.stringify(blockedResult));

        const results = {
            switchTarget: switchResult.ok === true ? switchResult.to : null,
            switchPaused: switchResult.paused || [],
            proxyDisabledA: !!(aRow && aRow.disabled),
            blockedCode: blockedResult.code || null,
            blockedMessage: (blockedResult.blocked && blockedResult.blocked.message) || '',
            checks: {
                pickedOtherAccount: switchResult.ok === true && switchResult.to && switchResult.to !== real.accounts[0].email,
                pausedExhaustedAccount: (switchResult.paused || []).indexOf(real.accounts[0].email) >= 0,
                proxyReallyDisabled: !!(aRow && aRow.disabled),
                noAccountMessage: /No other Antigravity account has quota left/.test((blockedResult.blocked && blockedResult.blocked.message) || ''),
                noAccountCode: blockedResult.code === 'AG_NO_ACCOUNT'
            }
        };
        fs.mkdirSync(OUT, { recursive: true });
        fs.writeFileSync(path.join(OUT, 'route-live.json'), JSON.stringify({ at: new Date().toISOString(), results, log }, null, 2));
        const failed = Object.keys(results.checks).filter(k => !results.checks[k]);
        line('checks: ' + JSON.stringify(results.checks));
        line(failed.length ? 'FAILED: ' + failed.join(', ') : 'ALL LIVE CHECKS PASSED');
        process.exitCode = failed.length ? 1 : 0;
    } catch (err) {
        line('ERROR ' + (err && err.stack || err));
        process.exitCode = 2;
    } finally {
        /* --- restore --- */
        Quota.getMatrix = realGetMatrix;
        const map = {};
        if (aFile) { try { await Manager.setManagedCredentialDisabled(aFile, false); } catch (_) {} }
        for (const c of Quota.readCredentials()) {
            try { await Manager.setManagedCredentialDisabled(c.file, false); } catch (_) {}
        }
        Manager.saveSettings({ quotaPauses: map, activeAccountEmail: settingsBefore.activeAccountEmail || '' });
        const after = await Manager.listManagedCredentials().catch(() => []);
        line('restored credentials: ' + JSON.stringify(after.map(c => ({ e: c.email, disabled: c.disabled }))));
        line('restored pauses: ' + JSON.stringify(Manager.getSettings().quotaPauses));
    }
})();
