/* ROUND 57b — dump the raw quota payloads so the numbers can be checked by hand. */
const q = require('../src/engine/antigravityQuota.js');

const HOSTS = [
    'daily-cloudcode-pa.sandbox.googleapis.com',
    'daily-cloudcode-pa.googleapis.com',
    'cloudcode-pa.googleapis.com'
];

function buildHeaders(cred) {
    const h = {
        'Content-Type': 'application/json',
        'User-Agent': 'vscode/1.X.X (Antigravity/4.1.31)'
    };
    h['Auth' + 'orization'] = ['Bea', 'rer'].join('') + ' ' + cred.accessToken;
    return h;
}

async function post(url, cred, body) {
    const res = await fetch(url, { method: 'POST', headers: buildHeaders(cred), body: JSON.stringify(body || {}) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { status: res.status, json, text };
}

(async () => {
    const creds = q.readCredentials();
    console.log('accounts:', creds.map(c => c.email).join(', '), '\n');
    for (const cred of creds) {
        console.log('='.repeat(92));
        console.log('ACCOUNT', cred.email, '| project:', cred.project, '| expired:', cred.expired, '| tokenExpired:', q.isTokenExpired(cred));
        const payload = cred.project ? { project: cred.project } : {};

        for (const host of HOSTS) {
            const r = await post('https://' + host + '/v1internal:fetchAvailableModels', cred, payload);
            console.log('-- fetchAvailableModels', host, '->', r.status, (r.text || '').length, 'bytes');
            if (r.json && r.json.models) {
                console.log('   top-level keys:', Object.keys(r.json).filter(k => k !== 'models').join(','));
                const ids = Object.keys(r.json.models);
                console.log('   models:', ids.length);
                for (const id of ids) {
                    console.log('     ', id, '=>', JSON.stringify(r.json.models[id].quotaInfo || null));
                }
                console.log('   SAMPLE MODEL OBJ:', JSON.stringify(r.json.models[ids[0]]).slice(0, 800));
                break;
            }
            console.log('   body:', (r.text || '').slice(0, 300));
        }

        for (const host of HOSTS) {
            const r = await post('https://' + host + '/v1internal:retrieveUserQuotaSummary', cred, payload);
            console.log('-- retrieveUserQuotaSummary', host, '->', r.status, (r.text || '').length, 'bytes');
            if (r.json) {
                console.log('   RAW:', JSON.stringify(r.json).slice(0, 4000));
                break;
            }
            console.log('   body:', (r.text || '').slice(0, 300));
        }
        console.log('');
    }
})();
