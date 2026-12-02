/**
 * VidPulse: "My account" popup (website dashboard and desktop app).
 * Opens when the user clicks the plan card at the bottom of the sidebar and shows their license,
 * today's limits and video stats from /api/auth.php?action=summary.
 */
(function () {
    'use strict';
    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const api = (path) => (typeof window.resolveUrl === 'function' ? window.resolveUrl(path) : path);
    const num = (n, d = 0) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: d });
    const mins = (m) => {
        m = Number(m || 0);
        if (m >= 60) { const h = Math.floor(m / 60), r = Math.round(m % 60); return r ? `${h}h ${r}m` : `${h}h`; }
        return `${num(m, 1)} min`;
    };
    const date = (s) => {
        if (!s) return '—';
        const d = new Date(String(s).replace(' ', 'T'));
        return isNaN(d) ? '—' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    };

    function injectStyles() {
        if (document.getElementById('acs-css')) return;
        const css = document.createElement('style');
        css.id = 'acs-css';
        css.textContent = `
        .acs-overlay { position: fixed; inset: 0; z-index: 10050; display: flex; align-items: center; justify-content: center; padding: 16px;
            background: rgba(0,0,0,0.66); backdrop-filter: blur(6px); animation: acsFade .18s ease; }
        .acs { position: relative; width: min(560px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; border-radius: 22px;
            background: linear-gradient(170deg, #17181C, #0B0C0F); border: 1px solid rgba(190,255,0,0.25);
            box-shadow: 0 30px 80px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.03) inset; color: #EDEFF2; animation: acsPop .22s ease; }
        .acs-head { position: relative; padding: 22px 22px 18px; display: flex; gap: 14px; align-items: center;
            background: radial-gradient(420px 160px at 100% 0%, rgba(190,255,0,0.16), transparent 70%); border-bottom: 1px solid rgba(255,255,255,0.06); }
        .acs-avatar { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; flex-shrink: 0; font-weight: 900; font-size: 1.2rem;
            color: #0A0D02; background: linear-gradient(135deg, #D4FF4D, #BEFF00); box-shadow: 0 0 22px rgba(190,255,0,0.35); overflow: hidden; }
        .acs-avatar img { width: 100%; height: 100%; object-fit: cover; }
        .acs-who { min-width: 0; flex: 1; }
        .acs-name { font-size: 1.1rem; font-weight: 900; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .acs-mail { font-size: 0.8rem; color: #8A8F98; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .acs-close { position: absolute; top: 14px; right: 14px; width: 32px; height: 32px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08);
            background: rgba(255,255,255,0.04); color: #C9CCD2; cursor: pointer; display: grid; place-items: center; }
        .acs-close:hover { color: #fff; border-color: rgba(190,255,0,0.4); }
        .acs-body { padding: 18px 22px 22px; display: flex; flex-direction: column; gap: 16px; }
        .acs-plan { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: 16px;
            background: rgba(190,255,0,0.06); border: 1px solid rgba(190,255,0,0.22); }
        .acs-plan-name { display: inline-flex; align-items: center; gap: 6px; font-weight: 900; font-size: 1rem; color: #fff; }
        .acs-plan-name svg { width: 16px; height: 16px; color: #BEFF00; }
        .acs-plan-sub { font-size: 0.76rem; color: #8A8F98; margin-top: 3px; }
        .acs-price { font-family: var(--font-mono, monospace); font-weight: 800; color: #BEFF00; font-size: 1.05rem; white-space: nowrap; }
        .acs-price small { color: #8A8F98; font-size: 0.7rem; font-weight: 600; }
        .acs-label { font-size: 0.64rem; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #6E737C; margin-bottom: 8px; }
        .acs-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
        .acs-stat { padding: 11px 12px; border-radius: 14px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); min-width: 0; }
        .acs-stat b { display: block; font-family: var(--font-mono, monospace); font-size: 1.05rem; font-weight: 800; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .acs-stat span { font-size: 0.7rem; color: #8A8F98; }
        .acs-stat.is-hi b { color: #BEFF00; }
        .acs-meter { margin-bottom: 10px; }
        .acs-meter-top { display: flex; justify-content: space-between; font-size: 0.8rem; margin-bottom: 6px; }
        .acs-meter-top span { color: #C9CCD2; }
        .acs-meter-top b { font-family: var(--font-mono, monospace); color: #fff; font-weight: 700; }
        .acs-bar { height: 8px; border-radius: 999px; background: rgba(255,255,255,0.06); overflow: hidden; }
        .acs-bar i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #BEFF00, #D4FF4D); transition: width .5s ease; }
        .acs-bar.is-warn i { background: linear-gradient(90deg, #F59E0B, #FBBF24); }
        .acs-bar.is-full i { background: linear-gradient(90deg, #EF4444, #F87171); }
        .acs-list { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; font-size: 0.8rem; }
        .acs-list div { display: flex; justify-content: space-between; gap: 8px; padding: 6px 0; border-bottom: 1px dashed rgba(255,255,255,0.06); }
        .acs-list span { color: #8A8F98; }
        .acs-list b { color: #EDEFF2; font-weight: 700; text-align: right; }
        .acs-feats { display: flex; flex-wrap: wrap; gap: 6px; }
        .acs-feat { font-size: 0.72rem; padding: 5px 9px; border-radius: 999px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07); color: #C9CCD2; }
        .acs-actions { display: flex; gap: 10px; }
        .acs-btn { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 11px 14px; border-radius: 12px; font-weight: 800;
            font-size: 0.85rem; cursor: pointer; font-family: inherit; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.04); color: #EDEFF2; }
        .acs-btn svg { width: 15px; height: 15px; }
        .acs-btn:hover { border-color: rgba(190,255,0,0.4); }
        .acs-btn.is-primary { background: #BEFF00; color: #0A0D02; border-color: #BEFF00; }
        .acs-btn.is-primary:hover { background: #D4FF4D; }
        .acs-loading, .acs-error { padding: 50px 22px; text-align: center; color: #8A8F98; font-size: 0.9rem; }
        .acs-error b { display: block; color: #fff; margin-bottom: 6px; }
        .sidebar-footer .user-card { cursor: pointer; }
        @keyframes acsFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes acsPop { from { opacity: 0; transform: translateY(10px) scale(.98); } to { opacity: 1; transform: none; } }
        @media (max-width: 520px) { .acs-grid { grid-template-columns: repeat(2, 1fr); } .acs-list { grid-template-columns: 1fr; } }
        `;
        document.head.appendChild(css);
    }

    function icons() { if (window.lucide && window.lucide.createIcons) window.lucide.createIcons(); }

    function meter(label, used, limit, fmt, leftText) {
        if (!limit) return `<div class="acs-meter"><div class="acs-meter-top"><span>${esc(label)}</span><b>Unlimited</b></div></div>`;
        const pct = Math.min(100, Math.round((used / limit) * 100));
        const cls = pct >= 100 ? 'is-full' : pct >= 80 ? 'is-warn' : '';
        return `<div class="acs-meter">
            <div class="acs-meter-top"><span>${esc(label)}</span><b>${fmt(used)} / ${fmt(limit)}</b></div>
            <div class="acs-bar ${cls}"><i style="width:${pct}%"></i></div>
            <div class="acs-plan-sub">${esc(leftText)}</div>
        </div>`;
    }

    /** License status for the popup (the summary's user merged over the signed-in user) */
    function licenseOf(u) {
        const base = Object.assign({}, (window.Auth && window.Auth.user) || {}, u || {});
        if (typeof window.vpLicenseStatus === 'function') return window.vpLicenseStatus(base);
        return { kind: 'none', expiresAt: null, daysLeft: 0, lifetime: false };
    }

    function render(d) {
        const u = d.user || {}, p = d.plan || {}, t = d.today || {}, v = d.videos || {};
        const initial = esc((u.name || '?').trim().charAt(0).toUpperCase());
        const avatar = u.avatar ? `<img src="${esc(u.avatar)}" alt="">` : initial;
        const lic = licenseOf(u);
        const licName = lic.kind === 'trial' ? 'Free trial'
            : lic.kind === 'active' ? (lic.lifetime ? 'Lifetime license' : 'Unlimited license')
            : lic.kind === 'admin' ? 'Admin access' : 'No active license';
        const licSub = lic.kind === 'trial' ? `${lic.trialVideosLeft} free video${lic.trialVideosLeft === 1 ? '' : 's'} left`
            : lic.kind === 'active' ? (lic.lifetime ? 'Never expires' : `Expires ${date(lic.expiresAt)}`)
            : lic.kind === 'admin' ? 'No license needed'
            : 'Activate a license key to keep creating videos.';
        const licDays = lic.kind === 'active'
            ? (lic.lifetime || lic.daysLeft === null ? '∞' : `${num(lic.daysLeft)} <small>day${lic.daysLeft === 1 ? '' : 's'} left</small>`)
            : '';
        const successRate = (v.completed || 0) + (v.failed || 0) > 0 ? Math.round((v.completed / (v.completed + v.failed)) * 100) + '%' : '—';
        const feats = (p.features || []).filter((f) => !/credit/i.test(String(f))).slice(0, 8).map((f) => `<span class="acs-feat">${esc(f)}</span>`).join('');
        const actionLabel = lic.kind === 'active' ? 'Renew license' : 'Activate license';

        return `
        <div class="acs-head">
            <div class="acs-avatar">${avatar}</div>
            <div class="acs-who">
                <div class="acs-name">${esc(u.name)}</div>
                <div class="acs-mail">${esc(u.email)}</div>
            </div>
            <button class="acs-close" data-acs-close title="Close"><i data-lucide="x"></i></button>
        </div>
        <div class="acs-body">
            <div class="acs-plan">
                <div>
                    <div class="acs-plan-name"><i data-lucide="key"></i>${esc(licName)}</div>
                    <div class="acs-plan-sub">${esc(licSub)}</div>
                </div>
                <div class="acs-price">${licDays}</div>
            </div>

            <div>
                <div class="acs-label">Today</div>
                ${meter('Videos today', t.videos, t.videos_limit, (n) => num(n), t.videos_limit ? `${num(t.videos_left)} more video(s) today` : '')}
                ${meter('Video time today', t.minutes_used, t.minutes_limit, mins, t.minutes_limit ? `${mins(t.minutes_left)} left today, resets at midnight` : '')}
            </div>

            <div>
                <div class="acs-label">Your videos</div>
                <div class="acs-grid">
                    <div class="acs-stat is-hi"><b>${num(v.completed)}</b><span>Videos made</span></div>
                    <div class="acs-stat"><b>${mins(v.minutes_made)}</b><span>Total video time</span></div>
                    <div class="acs-stat"><b>${num(v.this_month)}</b><span>This month</span></div>
                    <div class="acs-stat"><b>${num(v.in_progress)}</b><span>In progress</span></div>
                    <div class="acs-stat"><b>${num(v.failed)}</b><span>Failed</span></div>
                    <div class="acs-stat"><b>${successRate}</b><span>Success rate</span></div>
                </div>
            </div>

            <div>
                <div class="acs-label">Plan details</div>
                <div class="acs-list">
                    <div><span>Longest video</span><b>${p.max_video_mins ? mins(p.max_video_mins) : 'Unlimited'}</b></div>
                    <div><span>Videos per day</span><b>${p.daily_video_limit || 'Unlimited'}</b></div>
                    <div><span>Video time per day</span><b>${p.daily_hours ? mins(p.daily_hours * 60) : 'Unlimited'}</b></div>
                    <div><span>Member since</span><b>${date(u.joined)}</b></div>
                    <div><span>Last video</span><b>${date(v.last_at)}</b></div>
                </div>
            </div>

            ${feats && lic.kind !== 'trial' ? `<div><div class="acs-label">Included</div><div class="acs-feats">${feats}</div></div>` : ''}

            <div class="acs-actions">
                <button class="acs-btn" data-acs-videos><i data-lucide="film"></i> My Videos</button>
                ${lic.kind === 'admin' ? '' : `<button class="acs-btn is-primary" data-acs-upgrade><i data-lucide="key"></i> ${actionLabel}</button>`}
            </div>
        </div>`;
    }

    function openPricing() {
        // Desktop app: the license key screen; website: the license plans
        if (window.Dashboard && typeof window.Dashboard.openLicenseActivation === 'function') return window.Dashboard.openLicenseActivation();
        const url = api('pricing');
        if (window.electronAPI && window.electronAPI.openExternal) window.electronAPI.openExternal(url);
        else window.location.href = url;
    }

    function close() {
        const o = document.getElementById('acs-overlay');
        if (o) o.remove();
        document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }

    async function open() {
        injectStyles();
        close();
        const overlay = document.createElement('div');
        overlay.className = 'acs-overlay';
        overlay.id = 'acs-overlay';
        overlay.innerHTML = '<div class="acs" role="dialog" aria-label="My account"><div class="acs-loading">Loading your account...</div></div>';
        document.body.appendChild(overlay);
        document.addEventListener('keydown', onKey);
        const box = overlay.querySelector('.acs');
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay || e.target.closest('[data-acs-close]')) return close();
            if (e.target.closest('[data-acs-upgrade]')) { close(); return openPricing(); }
            if (e.target.closest('[data-acs-videos]')) { close(); if (typeof window.showView === 'function') window.showView('history'); }
        });

        try {
            const token = localStorage.getItem(window.AUTH_TOKEN_KEY || 'vidrush_token') || '';
            const res = await fetch(api('api/auth.php?action=summary&_=' + Date.now()), { headers: { Authorization: 'Bearer ' + token } });
            const data = await res.json();
            if (!data || !data.success) throw new Error((data && data.message) || 'Could not load your account.');
            box.innerHTML = render(data);
        } catch (err) {
            box.innerHTML = `<button class="acs-close" data-acs-close title="Close"><i data-lucide="x"></i></button>
                <div class="acs-error"><b>Could not load your account</b>${esc(err.message || 'Local-only mode: account details are kept on this PC.')}</div>`;
        }
        icons();
    }

    function bind() {
        injectStyles();
        document.querySelectorAll('.sidebar-footer .user-card').forEach((card) => {
            if (card.dataset.acsBound) return;
            card.dataset.acsBound = '1';
            card.setAttribute('role', 'button');
            card.setAttribute('tabindex', '0');
            card.title = 'View my license and usage';
            card.addEventListener('click', open);
            card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
        });
    }

    window.AccountSummary = { open, close, bind };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
})();
