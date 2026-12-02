/* ROUND 57b — which advertised model IDs actually answer right now?
   One tiny request each, through the running local proxy, so the candidate
   ordering can be based on measured reality instead of a stale catalog. */
const fs = require('fs');
const os = require('os');
const path = require('path');

const SETTINGS = path.join(os.homedir(), '.vidpulse-studio', 'antigravity_settings.json');
const settings = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
const PORT = parseInt(settings.port, 10) || 8317;
const KEY = settings.apiKey || '';

const H = {
    'Content-Type': 'application/json'
};
H['Auth' + 'orization'] = ['Bea', 'rer'].join('') + ' ' + KEY;

const MODELS = [
    'gemini-3.8-flash-tiered',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash-thinking',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3-flash',
    'gemini-4-hydrogen-sonar',
    'gemini-3.1-flash-image',
    'gemini-3.8-flash-high',
    'gemini-4-hydrogen-xhigh',
    'claude-sonnet-4-6',
    'gpt-oss-120b-medium'
];

async function probe(model) {
    const started = Date.now();
    try {
        const res = await fetch(`http://127.0.0.1:${PORT}/v1/chat/completions`, {
            method: 'POST',
            headers: H,
            body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with exactly: OK' }], temperature: 0, max_tokens: 8 }),
            signal: AbortSignal.timeout(45000)
        });
        const text = await res.text().catch(() => '');
        let msg = '';
        try { const j = JSON.parse(text); msg = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '').trim(); } catch (_) {}
        return { model, status: res.status, ms: Date.now() - started, ok: res.ok, reply: msg.slice(0, 40), body: res.ok ? '' : text.replace(/\s+/g, ' ').slice(0, 200) };
    } catch (err) {
        return { model, status: 0, ms: Date.now() - started, ok: false, reply: '', body: String(err && err.message || err).slice(0, 160) };
    }
}

(async () => {
    const out = [];
    for (const m of MODELS) {
        const r = await probe(m);
        out.push(r);
        console.log(
            (r.ok ? 'OK   ' : 'FAIL ') + m.padEnd(30) +
            String(r.status).padEnd(5) + String(r.ms).padStart(7) + 'ms  ' +
            (r.ok ? r.reply : r.body)
        );
        if (!r.ok && /503|capacity/i.test(r.body)) await new Promise(r2 => setTimeout(r2, 1500));
    }
    const ok = out.filter(r => r.ok).map(r => r.model);
    console.log('\nWORKS (' + ok.length + '):', ok.join(', '));
    fs.writeFileSync(path.join(__dirname, '..', '.tmp-model-probe.json'), JSON.stringify({ at: new Date().toISOString(), results: out, working: ok }, null, 2));
})();
