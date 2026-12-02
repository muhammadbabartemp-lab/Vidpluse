/**
 * VidPulse: Help & Tutorials page (website dashboard and desktop app).
 * Shows the tutorial videos and guides published in Admin > Help & Tutorials.
 * Videos open on YouTube in the browser; guides download in the browser. Both go through
 * /api/help.php so the admin sees how often each one is used.
 */
(function () {
    'use strict';
    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const api = (path) => (typeof window.resolveUrl === 'function' ? window.resolveUrl(path) : path);
    const FILE_ICONS = { pdf: 'file-text', zip: 'file-archive', docx: 'file-type', doc: 'file-type', xlsx: 'file-spreadsheet', csv: 'file-spreadsheet',
        pptx: 'presentation', txt: 'file-text', png: 'file-image', jpg: 'file-image', jpeg: 'file-image', webp: 'file-image', mp3: 'file-audio', mp4: 'file-video' };

    function injectStyles() {
        if (document.getElementById('hc-css')) return;
        const css = document.createElement('style');
        css.id = 'hc-css';
        css.textContent = `
        .hc { display: flex; flex-direction: column; gap: 1.4rem; }
        .hc-hero { position: relative; overflow: hidden; border-radius: 20px; padding: 1.6rem 1.6rem 1.4rem; border: 1px solid rgba(190,255,0,0.22);
            background: radial-gradient(600px 220px at 100% 0%, rgba(190,255,0,0.14), transparent 60%), linear-gradient(180deg, rgba(255,255,255,0.03), rgba(255,255,255,0.01)); }
        .hc-hero h2 { margin: 0 0 6px; font-size: 1.45rem; font-weight: 900; letter-spacing: -0.02em; color: #fff; }
        .hc-hero p { margin: 0; color: var(--text-secondary); font-size: 0.9rem; max-width: 620px; }
        .hc-tools { display: flex; gap: 0.7rem; flex-wrap: wrap; align-items: center; margin-top: 1.1rem; }
        .hc-search { flex: 1; min-width: 220px; display: flex; align-items: center; gap: 8px; padding: 0 0.9rem; border-radius: 12px;
            background: rgba(0,0,0,0.35); border: 1px solid var(--border); }
        .hc-search svg { width: 16px; height: 16px; color: var(--text-muted); flex-shrink: 0; }
        .hc-search input { flex: 1; background: transparent; border: 0; outline: 0; color: #fff; padding: 0.7rem 0; font-size: 0.9rem; font-family: inherit; }
        .hc-counts { display: flex; gap: 0.5rem; flex-wrap: wrap; }
        .hc-count { font-size: 0.75rem; font-weight: 700; padding: 6px 10px; border-radius: 999px; background: rgba(255,255,255,0.04); border: 1px solid var(--border); color: var(--text-secondary); }
        .hc-count b { color: var(--primary); }
        .hc-tabs { display: flex; gap: 0.45rem; flex-wrap: wrap; }
        .hc-tab { cursor: pointer; border: 1px solid var(--border); background: rgba(255,255,255,0.02); color: var(--text-secondary); font-family: inherit;
            font-size: 0.8rem; font-weight: 700; padding: 7px 13px; border-radius: 999px; transition: all .15s; }
        .hc-tab:hover { color: #fff; border-color: rgba(190,255,0,0.35); }
        .hc-tab.is-active { background: var(--primary); color: #0A0D02; border-color: var(--primary); }
        .hc-tab span { opacity: 0.65; margin-left: 4px; font-weight: 800; }
        .hc-section-title { display: flex; align-items: center; gap: 8px; font-size: 0.74rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--primary); font-weight: 800; margin: 0 0 0.75rem; }
        .hc-section-title svg { width: 15px; height: 15px; }
        .hc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1rem; }
        .hc-card { cursor: pointer; text-align: left; font-family: inherit; color: inherit; padding: 0; display: flex; flex-direction: column; overflow: hidden;
            border-radius: 16px; background: rgba(255,255,255,0.025); border: 1px solid var(--border); transition: transform .18s, border-color .18s, box-shadow .18s; }
        .hc-card:hover { transform: translateY(-3px); border-color: rgba(190,255,0,0.4); box-shadow: 0 16px 40px -18px rgba(190,255,0,0.35); }
        .hc-thumb { position: relative; aspect-ratio: 16/9; background: #000; overflow: hidden; }
        .hc-thumb img { width: 100%; height: 100%; object-fit: cover; transition: transform .35s; }
        .hc-card:hover .hc-thumb img { transform: scale(1.05); }
        .hc-play { position: absolute; inset: 0; display: grid; place-items: center; background: linear-gradient(180deg, transparent 40%, rgba(0,0,0,0.55)); }
        .hc-play span { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; background: rgba(190,255,0,0.95); color: #0A0D02;
            box-shadow: 0 0 30px rgba(190,255,0,0.5); transition: transform .18s; }
        .hc-card:hover .hc-play span { transform: scale(1.1); }
        .hc-play svg { width: 22px; height: 22px; margin-left: 3px; }
        .hc-file { width: 100%; aspect-ratio: 16/9; display: flex; align-items: center; justify-content: center; position: relative; overflow: hidden;
            background: radial-gradient(260px 160px at 85% 10%, rgba(190,255,0,0.18), transparent 70%), linear-gradient(160deg, #15161A, #0C0D10); }
        .hc-file::before { content: ''; position: absolute; inset: 0; opacity: .5;
            background-image: linear-gradient(rgba(190,255,0,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(190,255,0,.07) 1px, transparent 1px);
            background-size: 22px 22px; mask-image: radial-gradient(ellipse at 50% 50%, #000 30%, transparent 80%); }
        .hc-doc { position: relative; width: 74px; height: 92px; border-radius: 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px;
            background: linear-gradient(180deg, #1D1F24, #141519); border: 1px solid rgba(190,255,0,0.35);
            box-shadow: 0 14px 30px -10px rgba(0,0,0,0.8), 0 0 30px -8px rgba(190,255,0,0.35); transform: rotate(-4deg); transition: transform .25s; }
        .hc-doc::after { content: ''; position: absolute; top: -1px; right: -1px; width: 18px; height: 18px; border-radius: 0 10px 0 6px;
            background: linear-gradient(225deg, #0C0D10 50%, rgba(190,255,0,0.45) 50%); }
        .hc-card:hover .hc-doc { transform: rotate(0deg) translateY(-3px) scale(1.04); }
        .hc-doc svg { width: 30px; height: 30px; color: var(--primary); }
        .hc-ext { font-family: var(--font-mono, monospace); font-size: 0.62rem; font-weight: 900; letter-spacing: .06em; color: #0A0D02;
            background: var(--primary); padding: 2px 7px; border-radius: 5px; }
        .hc-file-side { position: absolute; right: 12px; bottom: 10px; font-size: 0.7rem; font-weight: 700; color: var(--text-muted);
            background: rgba(0,0,0,0.55); border: 1px solid rgba(255,255,255,0.08); padding: 3px 8px; border-radius: 6px; max-width: 55%;
            white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .hc-badges { position: absolute; left: 10px; top: 10px; display: flex; gap: 6px; }
        .hc-badge { font-size: 0.66rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; padding: 3px 8px; border-radius: 6px; background: rgba(0,0,0,0.7); color: #fff; border: 1px solid rgba(255,255,255,0.15); }
        .hc-badge.new { background: var(--primary); color: #0A0D02; border-color: transparent; }
        .hc-body { padding: 0.85rem 1rem 1rem; display: flex; flex-direction: column; gap: 5px; flex: 1; }
        .hc-cat { font-size: 0.68rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-muted); }
        .hc-title { font-size: 0.95rem; font-weight: 800; color: #fff; line-height: 1.35; }
        .hc-desc { font-size: 0.8rem; color: var(--text-secondary); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .hc-foot { margin-top: auto; padding-top: 8px; display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.75rem; color: var(--text-muted); }
        .hc-action { display: inline-flex; align-items: center; gap: 6px; font-weight: 800; color: var(--primary); }
        .hc-action svg { width: 14px; height: 14px; }
        .hc-empty { padding: 2.5rem 1rem; text-align: center; color: var(--text-muted); border: 1px dashed var(--border); border-radius: 16px; font-size: 0.9rem; }
        .hc-empty svg { width: 34px; height: 34px; color: var(--primary); margin-bottom: 8px; }
        @media (max-width: 600px) { .hc-hero { padding: 1.2rem; } .hc-grid { grid-template-columns: 1fr; } }`;
        document.head.appendChild(css);
    }

    const HelpCenter = {
        items: [],
        categories: [],
        filter: 'all',
        query: '',
        loaded: false,

        root() { return document.getElementById('help-center'); },

        async load(force) {
            const root = this.root();
            if (!root) return;
            injectStyles();
            if (!this.loaded || force) {
                if (!this.loaded) root.innerHTML = '<div class="hc-empty"><div class="spinner" style="margin:0 auto 10px"></div>Loading help...</div>';
                try {
                    const data = await apiGet('/api/help.php');
                    this.items = data.items || [];
                    this.categories = data.categories || [];
                    this.loaded = true;
                } catch (e) {
                    root.innerHTML = `<div class="hc-empty">Could not load help right now (local-only mode).<br><br><button class="btn btn-ghost btn-sm" style="border:1px solid var(--border)" onclick="HelpCenter.load(true)">Try again</button></div>`;
                    return;
                }
            }
            this.render();
        },

        open(item) {
            const url = api(`/api/help.php?action=${item.type === 'video' ? 'open' : 'download'}&id=${item.id}`);
            const full = /^https?:/i.test(url) ? url : new URL(url, window.location.href).href;
            if (window.electronAPI && window.electronAPI.openExternal) window.electronAPI.openExternal(full);
            else if (item.type === 'video') window.open(full, '_blank', 'noopener');
            else window.location.href = full;
            item.opens = (item.opens || 0) + 1;
            if (window.Toast && item.type !== 'video') Toast.success(`Downloading "${item.title}" in your browser...`);
        },

        matches(i) {
            const f = this.filter;
            const okFilter = f === 'all' || (f === 'videos' && i.type === 'video') || (f === 'guides' && i.type === 'file') || (f.startsWith('cat:') && i.category === f.slice(4));
            const q = this.query;
            return okFilter && (!q || `${i.title} ${i.description} ${i.category} ${i.file_name}`.toLowerCase().includes(q));
        },

        card(i) {
            const size = i.file_size ? `${(i.file_size / 1048576).toFixed(i.file_size > 10485760 ? 0 : 1)} MB` : 'Link';
            const badges = `<div class="hc-badges">${i.is_featured ? '<span class="hc-badge">Start here</span>' : ''}${i.is_new ? '<span class="hc-badge new">New</span>' : ''}</div>`;
            // A guide given as a link: its type comes from the link (…/playbook.pdf is a PDF), else it is a plain link
            const isLink = i.type !== 'video' && !i.file_size;
            let host = '';
            let ext = i.file_ext || '';
            if (isLink && i.url) {
                try { const u = new URL(i.url, location.href); host = u.hostname.replace(/^www\./, ''); ext = ext || (u.pathname.match(/\.([a-z0-9]{2,4})$/i) || [])[1] || ''; } catch (e) { /* not a full link */ }
            }
            ext = ext.toLowerCase();
            const icon = FILE_ICONS[ext] || (isLink ? 'link' : 'file-down');
            const side = isLink ? (host || 'Link') : size;
            const media = i.type === 'video'
                ? `<div class="hc-thumb"><img src="${esc(i.thumbnail)}" alt="" loading="lazy">${badges}<div class="hc-play"><span><i data-lucide="play"></i></span></div></div>`
                : `<div class="hc-file">${badges}<div class="hc-doc"><i data-lucide="${icon}"></i><span class="hc-ext">${esc((ext || 'link').toUpperCase())}</span></div><span class="hc-file-side">${esc(side)}</span></div>`;
            const action = i.type === 'video' ? '<i data-lucide="external-link"></i> Watch'
                : (isLink && !FILE_ICONS[ext] ? '<i data-lucide="external-link"></i> Open' : '<i data-lucide="download"></i> Download');
            return `<button type="button" class="hc-card" data-id="${i.id}">
                ${media}
                <div class="hc-body">
                    <div class="hc-cat">${esc(i.category)}</div>
                    <div class="hc-title">${esc(i.title)}</div>
                    ${i.description ? `<div class="hc-desc">${esc(i.description)}</div>` : ''}
                    <div class="hc-foot">
                        <span>${i.type === 'video' ? 'YouTube' : esc(isLink ? (ext ? ext.toUpperCase() + ' link' : 'Web link') : size)}</span>
                        <span class="hc-action">${action}</span>
                    </div>
                </div>
            </button>`;
        },

        render() {
            const root = this.root();
            if (!root) return;
            const items = this.items;
            const videos = items.filter(i => i.type === 'video').length;
            const guides = items.length - videos;
            const count = (fn) => items.filter(fn).length;
            const tabs = [['all', 'All', items.length], ['videos', 'Videos', videos], ['guides', 'Guides & Downloads', guides],
                ...this.categories.map(c => [`cat:${c}`, c, count(i => i.category === c)])].filter(t => t[0] === 'all' || t[2] > 0);
            if (!tabs.some(t => t[0] === this.filter)) this.filter = 'all';

            const shown = items.filter(i => this.matches(i));
            const featured = this.filter === 'all' && !this.query ? shown.filter(i => i.is_featured) : [];
            const rest = shown.filter(i => !featured.includes(i));
            // Group by category when showing everything, so it reads like a course
            let body;
            if (!items.length) {
                body = '<div class="hc-empty"><i data-lucide="life-buoy"></i><br>Tutorials and guides are coming soon.</div>';
            } else if (!shown.length) {
                body = '<div class="hc-empty"><i data-lucide="search-x"></i><br>Nothing matches your search. Try other words.</div>';
            } else {
                const groups = (this.filter === 'all' || this.filter === 'videos' || this.filter === 'guides') && !this.query
                    ? [...new Set(rest.map(i => i.category))].map(c => [c, rest.filter(i => i.category === c)])
                    : [[this.query ? `${shown.length} result${shown.length === 1 ? '' : 's'}` : (this.filter.startsWith('cat:') ? this.filter.slice(4) : ''), rest]];
                body = (featured.length ? `<div><div class="hc-section-title"><i data-lucide="sparkles"></i> Start here</div><div class="hc-grid">${featured.map(i => this.card(i)).join('')}</div></div>` : '')
                    + groups.filter(g => g[1].length).map(([title, list]) => `<div>${title ? `<div class="hc-section-title"><i data-lucide="folder-open"></i> ${esc(title)}</div>` : ''}<div class="hc-grid">${list.map(i => this.card(i)).join('')}</div></div>`).join('');
            }

            const hadFocus = document.activeElement && document.activeElement.id === 'hc-search-input';
            root.innerHTML = `<div class="hc">
                <div class="hc-hero">
                    <h2>Help &amp; Tutorials</h2>
                    <p>Learn VidPulse step by step: watch the tutorials on YouTube and download playbooks and guides for growing your channel.</p>
                    <div class="hc-tools">
                        <label class="hc-search"><i data-lucide="search"></i><input type="search" id="hc-search-input" placeholder="Search tutorials and guides..." value="${esc(this.query)}"></label>
                        <div class="hc-counts"><span class="hc-count"><b>${videos}</b> videos</span><span class="hc-count"><b>${guides}</b> guides</span></div>
                    </div>
                </div>
                ${items.length ? `<div class="hc-tabs">${tabs.map(([k, label, n]) => `<button type="button" class="hc-tab${k === this.filter ? ' is-active' : ''}" data-filter="${esc(k)}">${esc(label)}<span>${n}</span></button>`).join('')}</div>` : ''}
                ${body}
            </div>`;

            const input = root.querySelector('#hc-search-input');
            if (input) {
                if (hadFocus) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
                input.addEventListener('input', () => {
                    clearTimeout(this.searchTimer);
                    this.searchTimer = setTimeout(() => { this.query = input.value.toLowerCase().trim(); this.render(); }, 200);
                });
            }
            root.querySelectorAll('.hc-tab').forEach(b => b.addEventListener('click', () => { this.filter = b.dataset.filter; this.render(); }));
            root.querySelectorAll('.hc-card').forEach(c => c.addEventListener('click', () => {
                const item = this.items.find(i => String(i.id) === c.dataset.id);
                if (item) this.open(item);
            }));
            if (typeof lucide !== 'undefined') lucide.createIcons();
        },
    };

    window.HelpCenter = HelpCenter;
})();
