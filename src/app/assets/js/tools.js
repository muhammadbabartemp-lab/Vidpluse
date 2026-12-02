/**
 * VidPulse Desktop - Tools hub and the Multi-language Dub tool.
 * Dub sources: a YouTube link, a video file from this PC, or a video made in VidPulse.
 */
const ToolsHub = {
    LANGS: [['en-US', 'English'], ['de-DE', 'German'], ['es-ES', 'Spanish'], ['it-IT', 'Italian'], ['fr-FR', 'French'], ['pt-BR', 'Portuguese'], ['nl-NL', 'Dutch'], ['pl-PL', 'Polish'], ['tr-TR', 'Turkish'], ['ru-RU', 'Russian'], ['ar-SA', 'Arabic'], ['ur-PK', 'Urdu'], ['hi-IN', 'Hindi'], ['bn-BD', 'Bengali'], ['id-ID', 'Indonesian'], ['ja-JP', 'Japanese'], ['ko-KR', 'Korean'], ['zh-CN', 'Chinese']],
    ui: { lang: 'dub-lang', voices: 'dub-voices' },
    state: { source: 'link', file: null, jobId: null, locale: 'de-DE', voiceId: null, voices: [] },
    audio: null,

    esc(t) { return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },

    renderHub() {
        const el = document.getElementById('tools-grid');
        if (!el) return;
        const tools = [
            { id: 'dub', icon: 'languages', name: 'Multi-language Dub', desc: 'Dub a YouTube video, your own video file or a VidPulse video into another language with a native voice.', ready: true },
            { id: 'voice', icon: 'mic', name: 'Voice Studio', desc: 'Paste a script, pick any voice and get a ready MP3 voiceover saved in your Voiceovers folder.', ready: true },
            { id: 'image', icon: 'image', name: 'Image Generator', desc: 'Add one visual prompt per line, then generate every image with Google Flow. Saved in Videos\\VidPulse\\Images.', ready: true },
            { id: 'niche', icon: 'copy', name: 'Niche Copier', desc: 'Paste a YouTube link: the app learns that channel\'s format and makes fresh, original videos in the same style.', ready: true }
        ];
        el.innerHTML = tools.map(t => `
            <div class="tool-card${t.ready ? '' : ' is-soon'}" ${t.ready ? `role="button" tabindex="0" onclick="ToolsHub.open('${t.id}')"` : ''}>
                <div class="tool-icon"><i data-lucide="${t.icon}"></i></div>
                <div class="tool-body"><div class="tool-name">${t.name}${t.ready ? '' : ' <span class="tool-soon">Coming soon</span>'}</div><div class="tool-desc">${t.desc}</div></div>
            </div>`).join('');
        if (!el.dataset.keyNavBound) {
            el.dataset.keyNavBound = '1';
            el.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                const card = e.target && e.target.closest && e.target.closest('.tool-card[role="button"]');
                if (!card || !el.contains(card)) return;
                e.preventDefault();
                card.click();
            });
        }
        if (window.lucide) lucide.createIcons();
    },

    open(id) {
        if (id === 'niche' && window.NicheTool) { NicheTool.open(); return; }
        if (id === 'voice' && window.VoiceTool) { VoiceTool.open(); return; }
        if (id === 'image' && window.ImageGeneratorTool) { ImageGeneratorTool.open(); return; }
        if (id !== 'dub') return;
        this.ui = { lang: 'dub-lang', voices: 'dub-voices' };
        showView('dub');
        this.setSource(this.state.source);
        this.renderLangs();
        this.loadVoices();
    },

    setSource(src) {
        this.state.source = src;
        document.querySelectorAll('#dub-sources [data-src]').forEach(b => b.classList.toggle('is-active', b.dataset.src === src));
        document.querySelectorAll('#view-dub [data-pane]').forEach(p => { p.style.display = p.dataset.pane === src ? '' : 'none'; });
        if (src === 'mine') this.renderMyVideos();
    },

    async pickFile() {
        const f = await window.electronAPI.selectVideoFile();
        if (!f) return;
        this.state.file = f;
        const n = document.getElementById('dub-file-name');
        if (n) n.textContent = String(f).split(/[\\/]/).pop();
    },

    renderMyVideos() {
        const box = document.getElementById('dub-my-videos');
        if (!box) return;
        const jobs = ((typeof DesktopAdapter !== 'undefined' && DesktopAdapter.jobs) || []).filter(j => (j.status === 'completed' || j.status === 'ready') && j.projectPath && j.task !== 'dub');
        if (!jobs.length) { box.innerHTML = '<div class="dub-empty">No videos yet. Videos you make in Create Video (ready or rendered) appear here.</div>'; return; }
        box.innerHTML = jobs.map(j => `
            <label class="dub-video${this.state.jobId === j.id ? ' is-selected' : ''}">
                <input type="radio" name="dub-job" value="${this.esc(j.id)}" ${this.state.jobId === j.id ? 'checked' : ''}>
                ${j.thumbnailPath ? `<img src="${this.esc(DesktopAdapter.fileUrl(j.thumbnailPath))}" alt="">` : '<span class="dub-thumb-ph"><i data-lucide="film"></i></span>'}
                <span class="dub-video-meta"><b title="${this.esc(j.title)}">${this.esc(j.title)}</b><small>${j.status === 'completed' ? 'Rendered' : 'Ready to edit'} · ${this.esc(j.aspectRatio || '16:9')}</small></span>
            </label>`).join('');
        box.querySelectorAll('input[name="dub-job"]').forEach(r => r.addEventListener('change', () => { this.state.jobId = r.value; this.renderMyVideos(); }));
        if (window.lucide) lucide.createIcons();
    },

    /** Every language the voice providers offer (popular first), with readable names */
    allLangs() {
        if (this._langs) return this._langs;
        const codes = new Set(this.LANGS.map(l => l[0]));
        try { (window.Dashboard && Dashboard.availableLocales || []).forEach(c => { if (c && String(c).toLowerCase() !== 'all') codes.add(c); }); } catch (_) {}
        let dn = null;
        try { dn = new Intl.DisplayNames(['en'], { type: 'language' }); } catch (_) {}
        const label = (c) => (window.Dashboard && Dashboard.LOCALE_LABELS && Dashboard.LOCALE_LABELS[c])
            || (this.LANGS.find(l => l[0] === c) || [])[1]
            || (dn ? `${dn.of(c.split('-')[0])}${c.includes('-') ? ` (${c.split('-').slice(1).join('-')})` : ''}` : c);
        const popular = this.LANGS.map(l => l[0]);
        const list = [...codes].map(c => [c, label(c)]);
        list.sort((a, b) => {
            const pa = popular.indexOf(a[0]), pb = popular.indexOf(b[0]);
            if (pa !== -1 || pb !== -1) return (pa === -1 ? 999 : pa) - (pb === -1 ? 999 : pb);
            return a[1].localeCompare(b[1]);
        });
        if ((window.Dashboard && Dashboard.availableLocales || []).length) this._langs = list;
        return list;
    },

    /** Searchable language picker (custom, matches the app style) */
    renderLangs() {
        const box = document.getElementById(this.ui.lang);
        if (!box || box.dataset.ready) return;
        box.dataset.ready = '1';
        const langs = this.allLangs();
        const name = (c) => (langs.find(l => l[0] === c) || [c, c])[1];
        box.innerHTML = `<button type="button" class="lang-combo-btn"><i data-lucide="globe" class="icon-xs"></i><span class="lang-current">${name(this.state.locale)}</span><i data-lucide="chevron-down" class="icon-xs chev"></i></button>
            <div class="lang-combo-pop"><input type="text" placeholder="Search ${langs.length} languages..."><div class="lang-combo-list"></div></div>`;
        const btn = box.querySelector('.lang-combo-btn'), input = box.querySelector('input'), list = box.querySelector('.lang-combo-list');
        const draw = () => {
            const q = input.value.trim().toLowerCase();
            const items = langs.filter(([c, n]) => !q || n.toLowerCase().includes(q) || c.toLowerCase().includes(q));
            list.innerHTML = items.length ? items.map(([c, n]) => `<div class="lang-combo-item${c === this.state.locale ? ' is-active' : ''}" data-c="${c}">${n}<small>${c}</small></div>`).join('') : '<div class="dub-empty">No language found</div>';
        };
        const close = () => box.classList.remove('is-open');
        btn.addEventListener('click', () => { box.classList.toggle('is-open'); input.value = ''; draw(); if (box.classList.contains('is-open')) setTimeout(() => input.focus(), 0); });
        input.addEventListener('input', draw);
        input.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter') list.querySelector('.lang-combo-item')?.click(); });
        list.addEventListener('click', (e) => {
            const it = e.target.closest('.lang-combo-item');
            if (!it) return;
            this.state.locale = it.dataset.c;
            this.state.voiceId = null;
            box.querySelector('.lang-current').textContent = name(it.dataset.c);
            close();
            this.loadVoices();
        });
        document.addEventListener('click', (e) => { if (!box.contains(e.target)) close(); });
        if (window.lucide) lucide.createIcons();
        // YouTube link: show title, thumbnail and length as soon as it is pasted
        const url = document.getElementById('dub-url');
        if (url && !url.dataset.bound) {
            url.dataset.bound = '1';
            let t = null;
            url.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => this.showYoutubeInfo(url.value.trim()), 500); });
        }
    },

    async showYoutubeInfo(link) {
        const box = document.getElementById('yt-info');
        if (!box) return;
        if (!/^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(link)) { box.classList.remove('is-on'); return; }
        box.classList.add('is-on');
        box.innerHTML = '<div class="dub-empty">Getting video details...</div>';
        const res = window.electronAPI.youtubeInfo ? await window.electronAPI.youtubeInfo(link).catch(() => null) : null;
        if (!res || !res.ok) { box.innerHTML = `<div class="dub-empty">${this.esc((res && res.message) || 'Could not read this link.')}</div>`; return; }
        const d = Math.round(res.duration || 0);
        const len = d ? `${Math.floor(d / 3600) ? Math.floor(d / 3600) + ':' : ''}${String(Math.floor(d / 60) % 60).padStart(Math.floor(d / 3600) ? 2 : 1, '0')}:${String(d % 60).padStart(2, '0')}` : '';
        this.state.ytTitle = res.title || '';
        box.innerHTML = `${res.thumbnail ? `<img src="${this.esc(res.thumbnail)}" alt="">` : ''}<div style="min-width:0"><b>${this.esc(res.title || 'YouTube video')}</b><small>${this.esc(res.channel || '')}${len ? ` · ${len}` : ''}</small></div>`;
    },

    async loadVoices() {
        const box = document.getElementById(this.ui.voices);
        if (!box) return;
        box.innerHTML = '<div class="dub-empty">Loading voices...</div>';
        let voices = [];
        try {
            const res = window.Dashboard && Dashboard.fetchVoices ? await Dashboard.fetchVoices(this.state.locale) : null;
            const lang = this.state.locale.split('-')[0];
            voices = (res && res.voices || []).filter(v => {
                const vl = String(v.locale || '').split('-')[0];
                // Google Vids voices are multilingual ('multi') and must stay visible in every language
                return vl === lang || (vl === 'multi' && v.provider === 'gvids');
            });
        } catch (e) { voices = []; }
        this.state.voices = voices;
        // Filter bar (search by name + gender) above the list, one per list
        let bar = document.getElementById(this.ui.voices + '-filter');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = this.ui.voices + '-filter';
            bar.className = 'voice-filter';
            bar.innerHTML = `<label class="vs-field voice-filter-search"><i data-lucide="search" class="icon-xs"></i><input type="text" placeholder="Search voices by name..."></label>
                <div class="dub-seg voice-filter-g"><button data-g="all" class="is-active">All</button><button data-g="male">Male</button><button data-g="female">Female</button></div>`;
            box.parentNode.insertBefore(bar, box);
            const ui = this.ui.voices;
            bar.querySelector('input').addEventListener('input', () => { this.ui = { ...this.ui, voices: ui }; this.drawVoices(); });
            bar.querySelectorAll('[data-g]').forEach(b => b.addEventListener('click', () => {
                bar.querySelectorAll('[data-g]').forEach(x => x.classList.toggle('is-active', x === b));
                this.ui = { ...this.ui, voices: ui };
                this.drawVoices();
            }));
        }
        if (!voices.length) { box.innerHTML = '<div class="dub-empty">No voices found for this language. The best native voice will be used.</div>'; return; }
        if (!this.state.voiceId || !voices.some(v => v.voice_id === this.state.voiceId)) this.state.voiceId = voices[0].voice_id;
        this.drawVoices();
    },

    drawVoices() {
        const box = document.getElementById(this.ui.voices);
        const bar = document.getElementById(this.ui.voices + '-filter');
        if (!box) return;
        const q = (bar && bar.querySelector('input').value || '').trim().toLowerCase();
        const g = (bar && bar.querySelector('[data-g].is-active') || {}).dataset?.g || 'all';
        const isFemale = (v) => /female/i.test(v.gender || '');
        const voices = this.state.voices.filter(v => (!q || `${v.name} ${v.voice_id} ${v.provider}`.toLowerCase().includes(q))
            && (g === 'all' || (g === 'female' ? isFemale(v) : !isFemale(v))));
        if (!voices.length) { box.innerHTML = '<div class="dub-empty">No voices match. Clear the search or change the filter.</div>'; return; }
        box.innerHTML = voices.map(v => `
            <div class="dub-voice${v.voice_id === this.state.voiceId ? ' is-selected' : ''}" data-id="${this.esc(v.voice_id)}" role="button" tabindex="0">
                <span class="dub-voice-av">${this.esc((v.name || 'V')[0])}</span>
                <span class="dub-voice-meta"><b>${this.esc(v.name || v.voice_id)}</b><small>${this.esc((Dashboard.PROVIDER_LABELS || {})[v.provider] || v.provider || '')} · ${/female/i.test(v.gender || '') ? 'Female' : (/male/i.test(v.gender || '') ? 'Male' : 'Neural')} · ${this.esc(v.locale || '')}</small></span>
                ${v.sample_url ? `<button class="dub-play" data-play="${this.esc(v.voice_id)}" title="Listen"><i data-lucide="play" class="ic-play"></i><i data-lucide="pause" class="ic-pause"></i></button>` : ''}
            </div>`).join('');
        box.querySelectorAll('.dub-voice').forEach(c => c.addEventListener('click', (e) => {
            const id = c.dataset.id;
            if (e.target.closest('.dub-play')) { this.preview(id); return; }
            this.state.voiceId = id;
            box.querySelectorAll('.dub-voice').forEach(x => x.classList.toggle('is-selected', x === c));
        }));
        if (window.lucide) lucide.createIcons();
    },

    async preview(id) {
        const v = this.state.voices.find(x => x.voice_id === id);
        if (!v || !v.sample_url) return;
        const btns = () => document.querySelectorAll('#' + this.ui.voices + ' .dub-play');
        const wasPlaying = this.playingId === id;
        if (this.audio) { this.audio.pause(); this.audio = null; }
        this.playingId = null;
        btns().forEach(b => b.classList.remove('is-playing'));
        if (wasPlaying) return;   // second click = pause
        const btn = document.querySelector(`#${this.ui.voices} .dub-play[data-play="${CSS.escape(id)}"]`);
        if (btn) btn.classList.add('is-playing');
        this.playingId = id;
        let url = v.sample_url;
        if (/^(tiktok|gvids):/.test(url)) {
            // These previews are synthesized by the desktop engine (takes a few seconds)
            const api = window.electronAPI && (url.startsWith('tiktok:') ? window.electronAPI.tiktokPreview : window.electronAPI.gvidsPreview);
            const res = api ? await api({ voiceId: v.voice_id }).catch(() => null) : null;
            url = (res && res.ok && res.path) ? ((window.DesktopAdapter && DesktopAdapter.fileUrl) ? DesktopAdapter.fileUrl(res.path) : res.path) : null;
        }
        else if (url.startsWith('edge:')) url = window.electronAPI.previewVoice ? await window.electronAPI.previewVoice(v.voice_id, v.name).catch(() => null) : null;
        else if (!/^https?:/.test(url) && window.resolveUrl) url = resolveUrl(url);
        if (!url || this.playingId !== id) { if (btn) btn.classList.remove('is-playing'); return; }
        const audio = new Audio(url);
        this.audio = audio;
        const done = () => { if (this.audio === audio) { this.audio = null; this.playingId = null; } if (btn) btn.classList.remove('is-playing'); };
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
    },

    async start() {
        const s = this.state;
        const lang = s.locale.split('-')[0];
        let res;
        if (s.source === 'link') {
            const url = (document.getElementById('dub-url')?.value || '').trim();
            if (!url) return Toast.error('Paste a YouTube link first.');
            res = await window.electronAPI.dubExternal({ url, lang, voiceId: s.voiceId, title: s.ytTitle || '' });
        } else if (s.source === 'file') {
            if (!s.file) return Toast.error('Choose a video file first.');
            res = await window.electronAPI.dubExternal({ file: s.file, lang, voiceId: s.voiceId });
        } else {
            if (!s.jobId) return Toast.error('Pick one of your videos first.');
            res = await window.electronAPI.dubVideo(s.jobId, lang, s.voiceId);
        }
        if (!res || !res.ok) return Toast.error('Could not start the dub: ' + ((res && res.message) || 'unknown error'));
        Toast.success('Dubbing started. Follow it in Active Jobs; the finished video appears in My Videos.');
        showView('jobs');
    }
};
window.ToolsHub = ToolsHub;

/**
 * Niche Copier: learn a channel's format from one YouTube video, save it, and make new original
 * videos in that style. Everything is pre-filled from the niche and can be changed before creating.
 */
const NicheTool = {
    result: null,       // last analysis (not saved yet)
    niches: [],
    tab: 'analyze',
    createFor: null,    // niche id of the open "Create video" panel
    mode: 'topic',      // 'topic' (AI writes) | 'script' (own script)
    busy: false,
    opts: null,         // editable settings of the open create panel
    voices: [],
    audio: null,
    playingId: null,
    SOURCE_LABELS: { web: 'Web photos', stock_images: 'Stock photos', videos: 'Stock video clips', ai_images: 'AI images', ai_videos: 'AI video clips' },
    PACING_LABELS: { '0': 'Whole sentence', '2': 'Dynamic (4-6 words)', '1': 'Fast (1-3 words)' },
    MOTION_LABELS: { static: 'Static', subtle: 'Subtle', dynamic: 'Dynamic' },
    // The renderer's camera-motion values (DesktopAdapter payload.animation_effect); 'none' = pictures stay still
    MOTION_EFFECTS: { static: 'none', subtle: 'camera_push,drift', dynamic: 'random' },
    LENGTHS: [30, 60, 120, 180, 300, 480, 600, 900, 1200, 1800],
    STEPS: [['details', 'Reading video details'], ['transcript', 'Getting the transcript'], ['analyze', 'AI: hook, script & visual style'], ['profile', 'Building the niche profile']],

    esc(t) { return ToolsHub.esc(t); },
    $(id) { return document.getElementById(id); },
    vis(a) { return typeof a.visual_style === 'string' ? { summary: a.visual_style } : (a.visual_style && typeof a.visual_style === 'object' ? a.visual_style : {}); },
    list(a) { return Array.isArray(a) ? a.filter(x => x != null && x !== '') : (a ? [a] : []); },

    open() {
        showView('niche');
        const url = this.$('niche-url');
        if (url && !url.dataset.bound) {
            url.dataset.bound = '1';
            let t = null;
            url.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => this.showInfo(url.value.trim()), 500); });
            url.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.analyze(); });
        }
        if (!this.progressBound && window.electronAPI.onNicheProgress) {
            this.progressBound = true;
            window.electronAPI.onNicheProgress((p) => this.progress(p || {}));
        }
        if (!this.docBound) {
            this.docBound = true;
            document.addEventListener('click', (e) => document.querySelectorAll('#view-niche .lang-combo.is-open').forEach(c => { if (!c.contains(e.target)) c.classList.remove('is-open'); }));
        }
        this.setTab(this.tab);
        this.renderResult();
        this.loadNiches();
    },

    setTab(tab) {
        this.tab = tab;
        document.querySelectorAll('#niche-tabs [data-tab]').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab));
        document.querySelectorAll('#view-niche [data-npane]').forEach(p => { p.style.display = p.dataset.npane === tab ? '' : 'none'; });
        if (tab === 'saved' && !this.createFor) this.showSavedList();
    },

    async showInfo(link) {
        const box = this.$('niche-yt-info');
        if (!box) return;
        if (!/^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(link)) { box.classList.remove('is-on'); return; }
        box.classList.add('is-on');
        box.innerHTML = '<div class="dub-empty">Getting video details...</div>';
        const res = await window.electronAPI.youtubeInfo(link).catch(() => null);
        if (this.$('niche-url').value.trim() !== link) return;
        if (!res || !res.ok) { box.innerHTML = `<div class="dub-empty">${this.esc((res && res.message) || 'Could not read this link.')}</div>`; return; }
        box.innerHTML = `${res.thumbnail ? `<img src="${this.esc(res.thumbnail)}" alt="">` : ''}<div style="min-width:0"><b>${this.esc(res.title || 'YouTube video')}</b><small>${this.esc(res.channel || '')}${res.duration ? ` · ${this.fmtLen(res.duration)}` : ''}</small></div>`;
    },

    fmtLen(s) {
        s = Math.round(s || 0);
        const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
        return `${h ? h + ':' + String(m).padStart(2, '0') : m}:${String(x).padStart(2, '0')}`;
    },
    lenLabel(s) { return s < 60 ? `${s} seconds` : `${Math.round(s / 6) / 10} min`; },

    // ------------------------------------------------------------------ step tracker
    renderTracker() {
        const box = this.$('niche-tracker');
        if (!box) return;
        box.innerHTML = `<div class="niche-bar"><i></i></div><ol class="niche-track">${this.STEPS.map(([id, label], i) => `
            <li data-step="${id}" class="is-pending"><span class="nt-dot"><b>${i + 1}</b><i data-lucide="check" class="nt-check"></i><span class="nt-spin"></span></span><span class="nt-label">${label}</span></li>`).join('')}</ol><div class="niche-progress-msg"></div>`;
        if (window.lucide) lucide.createIcons();
    },

    progress({ percent = null, message = '', step = null }) {
        const box = this.$('niche-tracker');
        if (!box) return;
        if (percent == null) { box.style.display = 'none'; return; }
        box.style.display = '';
        if (!box.querySelector('.niche-track')) this.renderTracker();
        const bar = box.querySelector('.niche-bar i');
        if (bar) bar.style.width = `${Math.max(3, Math.min(100, percent))}%`;
        if (message) box.querySelector('.niche-progress-msg').textContent = message;
        // Step from the event (older engines send none: worked out from the percent); never goes back
        let idx = step === 'done' ? this.STEPS.length : this.STEPS.findIndex(s => s[0] === step);
        if (idx < 0) idx = percent >= 100 ? this.STEPS.length : percent >= 95 ? 3 : percent >= 60 ? 2 : percent >= 15 ? 1 : 0;
        idx = Math.max(idx, this.stepIdx || 0);
        this.stepIdx = idx;
        box.querySelectorAll('.niche-track li').forEach((li, i) => { li.classList.remove('is-done', 'is-active', 'is-pending'); li.classList.add(i < idx ? 'is-done' : i === idx ? 'is-active' : 'is-pending'); });
    },

    /** Caption and AI picture style names the app offers, so the AI can pick the closest */
    async loadStyles() {
        const D = window.Dashboard;
        if (D && (!Array.isArray(D.captionPresets) || !D.captionPresets.length) && D.loadCaptionPresets) { try { await D.loadCaptionPresets(); } catch (e) {} }
        const A = window.AiImages;
        if (A && !A.presetsLoaded && A.loadPresets) { try { await A.loadPresets(); } catch (e) {} }
        return {
            captionStyles: ((D && D.captionPresets) || []).map(p => p.name).filter(Boolean),
            imageStyles: ((A && A.presets) || []).filter(p => String(p.id) !== 'none').map(p => p.name).filter(Boolean)
        };
    },

    async analyze() {
        if (this.busy) return;
        const url = (this.$('niche-url')?.value || '').trim();
        if (!/^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(url)) return Toast.error('Paste a YouTube video link first.');
        this.busy = true;
        const btn = this.$('niche-analyze-btn');
        if (btn) btn.disabled = true;
        this.result = null;
        this.renderResult();
        this.stepIdx = 0;
        this.renderTracker();
        this.progress({ percent: 2, message: 'Starting...', step: 'details' });
        let ok = false;
        try {
            const res = await window.electronAPI.nicheAnalyze(url, await this.loadStyles());
            if (!res || !res.ok) throw new Error((res && res.message) || 'unknown error');
            this.progress({ percent: 100, message: 'Done', step: 'done' });
            ok = true;
            this.result = res;
            this.renderResult();
        } catch (e) {
            const m = String(e.message || e);
            Toast.error(/AG_|Antigravity|AI engine/i.test(m) ? 'The AI engine is not ready. Open "Connect Accounts & AI Models" and check it, then try again.' : 'Could not analyse this video: ' + m);
        } finally {
            this.busy = false;
            if (btn) btn.disabled = false;
            if (!ok) this.progress({ percent: null });
        }
    },

    // ------------------------------------------------------------------ analysis view
    chips(items, cls = '') { return `<div class="niche-chips">${this.list(items).map(t => `<span class="niche-chip ${cls}">${this.esc(typeof t === 'object' ? JSON.stringify(t) : t)}</span>`).join('')}</div>`; },
    row(label, val) { return val ? `<div class="niche-kv"><span>${label}</span><p>${this.esc(val)}</p></div>` : ''; },
    sec(icon, title, body, open) { return body.trim() ? `<details class="niche-sec"${open ? ' open' : ''}><summary><i data-lucide="${icon}" class="icon-xs"></i>${title}<i data-lucide="chevron-down" class="icon-xs chev"></i></summary><div class="niche-sec-body">${body}</div></details>` : ''; },

    settingChips(a) {
        const r = a.recommended || {};
        return [
            ['image', this.SOURCE_LABELS[r.image_source] || r.image_source],
            ['captions', r.caption_style ? `Captions: ${r.caption_style}` : ''],
            ['mic', `${r.voice_gender === 'female' ? 'Female' : 'Male'} voice · ${r.voice_locale || 'en-US'}`],
            ['monitor', r.aspect_ratio],
            ['clock', this.lenLabel(r.video_length_secs || 300)],
            ['zap', `Pacing: ${this.PACING_LABELS[r.pacing] || r.pacing}`]
        ].filter(c => c[1]).map(([i, t]) => `<span class="niche-chip"><i data-lucide="${i}" class="icon-xs"></i>${this.esc(t)}</span>`).join('');
    },

    analysisHtml(a) {
        const hook = a.hook_pattern || {}, p = a.pacing || {}, v = this.vis(a);
        const nums = [p.words_per_minute && `${p.words_per_minute} words/min`, p.avg_sentence_words && `~${p.avg_sentence_words} words/sentence`, p.scene_change_seconds && `new visual every ~${p.scene_change_seconds}s`, a.vocabulary_level && `Vocabulary: ${a.vocabulary_level}`];
        return `
            <div class="niche-summary">${this.esc(a.summary || '')}</div>
            <div class="niche-chips" style="margin-bottom:12px">${this.settingChips(a)}</div>
            ${this.sec('user', 'Audience & tone', this.row('Audience', a.audience) + this.row('Tone', a.tone) + this.row('Language', a.language), true)}
            ${this.sec('magnet', 'Hook & first seconds', `
                ${this.row('How it hooks', hook.description)}
                ${hook.template ? `<p class="niche-template">${this.esc(hook.template)}</p>` : ''}
                ${this.list(a.hook_examples).length ? `<div class="niche-kv"><span>Opening lines (paraphrased)</span></div>${this.list(a.hook_examples).map(h => `<p class="niche-quote">${this.esc(h)}</p>`).join('')}` : ''}
                ${this.list(a.opening_seconds).length ? `<div class="niche-timeline">${this.list(a.opening_seconds).map(o => `<div><b>${this.esc(o.time || '')}</b><span>${this.esc(o.what_happens || o.description || '')}</span></div>`).join('')}</div>` : ''}`, true)}
            ${this.sec('list-ordered', 'Script structure', `<ol class="niche-steps">${this.list(a.script_structure).map(s => `<li><b>${this.esc(s.section)}</b>${s.timestamp ? ` <em>${this.esc(s.timestamp)}</em>` : ''}${s.percent ? ` <small>${this.esc(s.percent)}%</small>` : ''}<span>${this.esc(s.purpose || '')}</span></li>`).join('')}</ol>`)}
            ${this.sec('activity', 'Pacing & retention', `
                ${this.chips(nums)}
                ${this.row('Sentences', p.sentence_length)}
                ${this.list(a.retention_techniques).length ? `<div class="niche-kv"><span>Retention techniques</span></div>${this.chips(a.retention_techniques)}` : ''}
                ${this.list(a.storytelling_devices).length ? `<div class="niche-kv"><span>Storytelling devices</span></div>${this.chips(a.storytelling_devices)}` : ''}
                ${this.list(a.recurring_patterns).length ? `<div class="niche-kv"><span>Recurring patterns (paraphrased)</span></div>${this.list(a.recurring_patterns).map(h => `<p class="niche-quote">${this.esc(h)}</p>`).join('')}` : ''}
                ${this.row('Call to action', a.cta_style)}`)}
            ${this.sec('palette', 'Visual style', `
                ${this.row('Look', v.summary)}${this.row('Source', v.source)}
                ${this.list(v.subject_types).length ? `<div class="niche-kv"><span>Subjects</span></div>${this.chips(v.subject_types)}` : ''}
                ${this.list(v.shot_types).length ? `<div class="niche-kv"><span>Shots</span></div>${this.chips(v.shot_types)}` : ''}
                ${this.row('Colour palette', v.color_palette)}${this.row('Lighting', v.lighting)}${this.row('Art style', v.art_style)}
                ${a.image_prompt_style ? `<div class="niche-kv"><span>AI image style (added to every picture)</span></div><p class="niche-template">${this.esc(a.image_prompt_style)}</p>` : ''}
                ${this.row('Motion', a.motion_style)}${this.row('Captions', a.caption_style)}${this.row('Music', a.music_mood)}`)}
            ${this.sec('type', 'Titles & thumbnails', `
                ${this.row('Title formula', a.title_formula)}
                ${this.list(a.example_titles).length ? `<div class="niche-kv"><span>Title ideas</span></div>${this.chips(a.example_titles)}` : ''}
                ${this.row('Thumbnails', a.thumbnail_style)}`)}`;
    },

    renderResult() {
        const box = this.$('niche-result');
        if (!box) return;
        if (!this.result) { box.style.display = 'none'; box.innerHTML = ''; return; }
        const { analysis: a, video: v = {} } = this.result;
        box.style.display = '';
        box.innerHTML = `
            <div class="niche-head">
                <div style="min-width:0"><div class="dub-label" style="margin:0">Niche found</div><h3 class="niche-title">${this.esc(a.niche_name)}</h3><small class="niche-muted">From "${this.esc(v.title || '')}"</small></div>
                <button class="btn btn-primary" onclick="NicheTool.save()"><i data-lucide="bookmark-plus" class="icon-xs"></i> Save this niche</button>
            </div>
            ${this.analysisHtml(a)}`;
        if (window.lucide) lucide.createIcons();
    },

    async save() {
        if (!this.result) return;
        const res = await window.electronAPI.nicheSave(this.result);
        if (!res || !res.ok) return Toast.error('Could not save: ' + ((res && res.message) || 'unknown error'));
        Toast.success('Niche saved. Click "Create video on this" to make a new video in this style.');
        this.result = null;
        this.renderResult();
        this.progress({ percent: null });
        const url = this.$('niche-url');
        if (url) url.value = '';
        this.$('niche-yt-info')?.classList.remove('is-on');
        this.createFor = null;
        await this.loadNiches();
        this.setTab('saved');
    },

    // ------------------------------------------------------------------ saved niches
    async loadNiches() {
        this.niches = (await window.electronAPI.nichesList().catch(() => [])) || [];
        const c = this.$('niche-count');
        if (c) c.textContent = this.niches.length;
        this.renderNiches();
    },

    renderNiches() {
        const box = this.$('niche-saved');
        if (!box) return;
        if (!this.niches.length) { box.innerHTML = '<div class="dub-empty">No saved niches yet. Analyse a video in "Analyze a video" and save it.</div>'; return; }
        box.innerHTML = this.niches.map(n => `
            <div class="niche-card">
                <div class="niche-card-top">
                    ${n.thumbnail ? `<img src="${this.esc(n.thumbnail)}" alt="">` : '<span class="dub-thumb-ph"><i data-lucide="film"></i></span>'}
                    <div class="niche-card-meta"><b title="${this.esc(n.analysis && n.analysis.niche_name)}">${this.esc(n.analysis && n.analysis.niche_name)}</b><small title="${this.esc(n.videoTitle)}">${this.esc(n.videoTitle)}</small><small>${new Date(n.createdAt).toLocaleDateString()}</small></div>
                </div>
                <div class="niche-card-actions">
                    <button class="btn btn-primary btn-sm" onclick="NicheTool.openCreate('${this.esc(n.id)}')"><i data-lucide="sparkles" class="icon-xs"></i> Create video on this</button>
                    <button class="btn btn-ghost btn-sm" title="View the analysis" onclick="NicheTool.view('${this.esc(n.id)}')"><i data-lucide="eye" class="icon-xs"></i></button>
                    <button class="btn btn-ghost btn-sm" title="Delete" onclick="NicheTool.remove('${this.esc(n.id)}')"><i data-lucide="trash-2" class="icon-xs"></i></button>
                </div>
            </div>`).join('');
        if (window.lucide) lucide.createIcons();
    },

    /** A saved niche's full analysis, read-only */
    view(id) {
        const n = this.niches.find(x => x.id === id);
        if (!n) return;
        this.createFor = null;
        this.$('niche-saved-list').style.display = 'none';
        this.$('niche-create').style.display = 'none';
        const box = this.$('niche-view');
        box.style.display = '';
        box.innerHTML = `<div class="niche-head"><div style="min-width:0"><div class="dub-label" style="margin:0">Saved niche</div><h3 class="niche-title">${this.esc(n.analysis.niche_name)}</h3><small class="niche-muted">From "${this.esc(n.videoTitle)}"</small></div>
            <div style="display:flex;gap:6px"><button class="btn btn-primary btn-sm" onclick="NicheTool.openCreate('${this.esc(n.id)}')"><i data-lucide="sparkles" class="icon-xs"></i> Create video on this</button><button class="btn btn-ghost btn-sm" style="border:1px solid var(--border)" onclick="NicheTool.showSavedList()"><i data-lucide="arrow-left" class="icon-xs"></i> Back</button></div></div>
            ${this.analysisHtml(n.analysis)}`;
        if (window.lucide) lucide.createIcons();
    },

    showSavedList() {
        this.createFor = null;
        this.stopPreview();
        ['niche-create', 'niche-view'].forEach(id => { const el = this.$(id); if (el) el.style.display = 'none'; });
        const l = this.$('niche-saved-list');
        if (l) l.style.display = '';
    },

    async remove(id) {
        const n = this.niches.find(x => x.id === id);
        if (!confirm(`Delete the niche "${(n && n.analysis && n.analysis.niche_name) || ''}"?`)) return;
        await window.electronAPI.nicheDelete(id);
        if (this.createFor === id) this.showSavedList();
        this.loadNiches();
    },

    // ------------------------------------------------------------------ create panel
    /** Custom dropdown in the lang-combo style. items: [[value, label, sub]] */
    combo(el, items, current, onChange, searchable = false) {
        if (!el) return;
        const label = (v) => (items.find(i => String(i[0]) === String(v)) || [v, v])[1];
        el.classList.add('lang-combo');
        el.innerHTML = `<button type="button" class="lang-combo-btn"><span class="lang-current">${this.esc(label(current))}</span><i data-lucide="chevron-down" class="icon-xs chev"></i></button>
            <div class="lang-combo-pop">${searchable ? '<input type="text" placeholder="Search...">' : ''}<div class="lang-combo-list"></div></div>`;
        const btn = el.querySelector('.lang-combo-btn'), input = el.querySelector('input'), list = el.querySelector('.lang-combo-list');
        const draw = () => {
            const q = input ? input.value.trim().toLowerCase() : '';
            const shown = items.filter(([v, l, s]) => !q || `${l} ${s || ''} ${v}`.toLowerCase().includes(q));
            list.innerHTML = shown.length ? shown.map(([v, l, s]) => `<div class="lang-combo-item${String(v) === String(current) ? ' is-active' : ''}" data-v="${this.esc(v)}">${this.esc(l)}${s ? `<small>${this.esc(s)}</small>` : ''}</div>`).join('') : '<div class="dub-empty">Nothing found</div>';
        };
        btn.addEventListener('click', () => {
            const open = !el.classList.contains('is-open');
            document.querySelectorAll('#view-niche .lang-combo.is-open').forEach(c => c.classList.remove('is-open'));
            el.classList.toggle('is-open', open);
            if (input) input.value = '';
            draw();
            if (open && input) setTimeout(() => input.focus(), 0);
        });
        if (input) {
            input.addEventListener('input', draw);
            input.addEventListener('keydown', (e) => { if (e.key === 'Escape') el.classList.remove('is-open'); if (e.key === 'Enter') list.querySelector('.lang-combo-item')?.click(); });
        }
        list.addEventListener('click', (e) => {
            const it = e.target.closest('.lang-combo-item');
            if (!it) return;
            current = it.dataset.v;
            el.querySelector('.lang-current').textContent = label(current);
            el.classList.remove('is-open');
            onChange(current);
        });
        if (window.lucide) lucide.createIcons();
    },

    seg(el, items, current, onChange) {
        if (!el) return;
        el.innerHTML = items.map(([v, l]) => `<button type="button" data-v="${this.esc(v)}" class="${String(v) === String(current) ? 'is-active' : ''}">${this.esc(l)}</button>`).join('');
        el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            el.querySelectorAll('button').forEach(x => x.classList.toggle('is-active', x === b));
            onChange(b.dataset.v);
        }));
    },

    async openCreate(id) {
        const n = this.niches.find(x => x.id === id);
        if (!n) return;
        if (this.tab !== 'saved') this.setTab('saved');
        this.createFor = id;
        const a = n.analysis, r = a.recommended || {};
        this.opts = {
            locale: r.voice_locale || 'en-US', gender: r.voice_gender || 'male', voiceId: null,
            caption: r.caption_style || '', aspect: r.aspect_ratio || '16:9',
            length: r.video_length_secs || 300, pacing: String(r.pacing || '0'),
            // Drawn / explainer niches can only be made with AI pictures
            source: this.isIllustrated(a) && !/^ai_/.test(r.image_source || '') ? 'ai_images' : (r.image_source || 'web'),
            motion: this.motionOf(a)
        };
        this.$('niche-saved-list').style.display = 'none';
        this.$('niche-view').style.display = 'none';
        const panel = this.$('niche-create');
        panel.style.display = '';
        this.$('niche-create-name').textContent = a.niche_name || '';
        this.$('niche-topic').value = '';
        this.$('niche-ideas').innerHTML = this.list(a.example_titles).slice(0, 5).map(t => `<span class="niche-chip is-click" onclick="NicheTool.$('niche-topic').value=this.textContent">${this.esc(t)}</span>`).join('');
        this.setMode(this.mode);

        const o = this.opts;
        const { captionStyles } = await this.loadStyles();
        if (this.createFor !== id) return;
        if (captionStyles.length && !captionStyles.includes(o.caption)) o.caption = captionStyles.includes('mrbeast') ? 'mrbeast' : captionStyles[0];
        this.combo(this.$('niche-opt-caption'), captionStyles.length ? captionStyles.map(c => [c, c]) : [[o.caption || 'mrbeast', o.caption || 'mrbeast']], o.caption, v => { o.caption = v; }, true);
        this.combo(this.$('niche-opt-lang'), ToolsHub.LANGS.some(l => l[0] === o.locale) ? ToolsHub.LANGS.map(([c, nm]) => [c, nm, c]) : [[o.locale, o.locale, o.locale], ...ToolsHub.LANGS.map(([c, nm]) => [c, nm, c])], o.locale, v => { o.locale = v; o.voiceId = null; this.loadVoices(); }, true);
        this.combo(this.$('niche-opt-source'), Object.entries(this.SOURCE_LABELS).map(([k, l]) => [k, l]), o.source, v => { o.source = v; });
        const lens = [...new Set([...this.LENGTHS, o.length])].sort((x, y) => x - y);
        this.combo(this.$('niche-opt-length'), lens.map(s => [s, this.lenLabel(s), s === (r.video_length_secs || 300) ? 'niche' : '']), o.length, v => { o.length = parseInt(v, 10); });
        this.seg(this.$('niche-opt-aspect'), [['16:9', '16:9 Landscape'], ['9:16', '9:16 Vertical'], ['1:1', '1:1 Square']], o.aspect, v => { o.aspect = v; });
        this.seg(this.$('niche-opt-pacing'), Object.entries(this.PACING_LABELS), o.pacing, v => { o.pacing = v; });
        this.seg(this.$('niche-opt-motion'), Object.entries(this.MOTION_LABELS), o.motion, v => { o.motion = v; });
        this.loadVoices();
        if (window.lucide) lucide.createIcons();
    },

    setMode(m) {
        this.mode = m;
        document.querySelectorAll('#niche-mode [data-mode]').forEach(b => b.classList.toggle('is-active', b.dataset.mode === m));
        document.querySelectorAll('#niche-create [data-mpane]').forEach(p => { p.style.display = p.dataset.mpane === m ? '' : 'none'; });
        const len = this.$('niche-opt-length-wrap');
        if (len) len.style.display = m === 'script' ? 'none' : '';
    },

    /** Voices for the chosen language; the niche's gender is pre-selected */
    async loadVoices() {
        const box = this.$('niche-voices');
        if (!box || !this.opts) return;
        const o = this.opts, locale = o.locale;
        box.innerHTML = '<div class="dub-empty">Loading voices...</div>';
        let voices = [];
        try {
            const res = window.Dashboard && Dashboard.fetchVoices ? await Dashboard.fetchVoices(locale) : null;
            const lang = locale.split('-')[0];
            voices = ((res && res.voices) || []).filter(v => {
                const vl = String(v.locale || '').split('-')[0];
                return vl === lang || (vl === 'multi' && v.provider === 'gvids');
            });
        } catch (e) { voices = []; }
        if (!this.opts || this.opts.locale !== locale) return;
        const isF = (v) => /female/i.test(v.gender || '');
        const want = (v) => o.gender === 'female' ? isF(v) : !isF(v);
        voices.sort((x, y) => (want(y) - want(x)) || ((y.locale === locale) - (x.locale === locale)));
        this.voices = voices;
        if (!o.voiceId || !voices.some(v => v.voice_id === o.voiceId)) o.voiceId = voices[0] ? voices[0].voice_id : null;
        this.drawVoices();
    },

    drawVoices() {
        const box = this.$('niche-voices');
        if (!box) return;
        const q = (this.$('niche-voice-search')?.value || '').trim().toLowerCase();
        const shown = this.voices.filter(v => !q || `${v.name} ${v.locale} ${v.gender} ${v.provider}`.toLowerCase().includes(q));
        if (!this.voices.length) { box.innerHTML = '<div class="dub-empty">No voices found for this language. The best native voice will be used.</div>'; return; }
        if (!shown.length) { box.innerHTML = '<div class="dub-empty">No voice matches your search.</div>'; return; }
        box.innerHTML = shown.map(v => `
            <div class="dub-voice${v.voice_id === this.opts.voiceId ? ' is-selected' : ''}" data-id="${this.esc(v.voice_id)}" role="button" tabindex="0">
                <span class="dub-voice-av">${this.esc((v.name || 'V')[0])}</span>
                <span class="dub-voice-meta"><b>${this.esc(v.name || v.voice_id)}</b><small>${this.esc(((window.Dashboard && Dashboard.PROVIDER_LABELS) || {})[v.provider] || v.provider || '')} · ${/female/i.test(v.gender || '') ? 'Female' : (/male/i.test(v.gender || '') ? 'Male' : 'Neural')} · ${this.esc(v.locale || '')}</small></span>
                ${v.sample_url ? `<button class="dub-play${this.playingId === v.voice_id ? ' is-playing' : ''}" data-play="${this.esc(v.voice_id)}" title="Listen"><i data-lucide="play" class="ic-play"></i><i data-lucide="pause" class="ic-pause"></i></button>` : ''}
            </div>`).join('');
        box.querySelectorAll('.dub-voice').forEach(c => c.addEventListener('click', (e) => {
            const id = c.dataset.id;
            if (e.target.closest('.dub-play')) { this.preview(id); return; }
            this.opts.voiceId = id;
            box.querySelectorAll('.dub-voice').forEach(x => x.classList.toggle('is-selected', x === c));
        }));
        if (window.lucide) lucide.createIcons();
    },

    stopPreview() {
        if (this.audio) { this.audio.pause(); this.audio = null; }
        this.playingId = null;
        document.querySelectorAll('#niche-voices .dub-play').forEach(b => b.classList.remove('is-playing'));
    },

    async preview(id) {
        const v = this.voices.find(x => x.voice_id === id);
        if (!v || !v.sample_url) return;
        const wasPlaying = this.playingId === id;
        this.stopPreview();
        if (wasPlaying) return;   // second click = pause
        const btn = document.querySelector(`#niche-voices .dub-play[data-play="${CSS.escape(id)}"]`);
        if (btn) btn.classList.add('is-playing');
        this.playingId = id;
        let url = v.sample_url;
        if (/^(tiktok|gvids):/.test(url)) {
            // These previews are synthesized by the desktop engine (takes a few seconds)
            const api = window.electronAPI && (url.startsWith('tiktok:') ? window.electronAPI.tiktokPreview : window.electronAPI.gvidsPreview);
            const res = api ? await api({ voiceId: v.voice_id }).catch(() => null) : null;
            url = (res && res.ok && res.path) ? ((window.DesktopAdapter && DesktopAdapter.fileUrl) ? DesktopAdapter.fileUrl(res.path) : res.path) : null;
        }
        else if (url.startsWith('edge:')) url = window.electronAPI.previewVoice ? await window.electronAPI.previewVoice(v.voice_id, v.name).catch(() => null) : null;
        else if (!/^https?:/.test(url) && window.resolveUrl) url = resolveUrl(url);
        if (!url || this.playingId !== id) { if (btn) btn.classList.remove('is-playing'); return; }
        const audio = new Audio(url);
        this.audio = audio;
        const done = () => { if (this.audio === audio) { this.audio = null; this.playingId = null; } if (btn) btn.classList.remove('is-playing'); };
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
    },

    async create() {
        if (this.busy) return;
        const n = this.niches.find(x => x.id === this.createFor);
        if (!n || !this.opts) return;
        const DA = window.DesktopAdapter;
        if (!window.Auth || !Auth.isLoggedIn()) return Toast.warning('Please sign in or activate with a license key.');
        const gate = DA && DA.generateGate ? DA.generateGate() : 'ok';
        if (gate === 'trial-busy') return Toast.info('Your free trial video is already in My Jobs. Activate a license key to make more videos.');
        if (gate !== 'ok') { if (DA && DA.showTrialEnded) DA.showTrialEnded(); return Toast.warning('Your free trial has ended. Please activate a license key to continue.'); }

        let title = '', script = '';
        if (this.mode === 'script') {
            script = (this.$('niche-own-script')?.value || '').trim();
            title = (this.$('niche-own-title')?.value || '').trim();
            if (script.split(/\s+/).length < 20) return Toast.error('Paste your script first (at least a few sentences).');
        } else if (!(this.$('niche-topic')?.value || '').trim()) {
            return Toast.error('Type a title or topic first.');
        }

        // AI pictures are made with the Google Flow account: it must be connected first
        if (this.opts.source.includes('ai_images') && window.AiImages && AiImages.checkStatus) {
            const s = await AiImages.checkStatus(false).catch(() => null);
            if (!(s && s.connected)) { if (AiImages.openModal) AiImages.openModal('This niche uses AI images. Connect your Google account to make them.'); return; }
        }

        this.busy = true;
        this.stopPreview();
        const btn = this.$('niche-create-btn');
        const label = btn ? btn.innerHTML : '';
        if (btn) btn.disabled = true;
        try {
            if (this.mode === 'topic') {
                if (btn) btn.innerHTML = '<span class="nt-spin is-inline"></span> AI is writing the script in this style...';
                const res = await window.electronAPI.nicheScript({ nicheId: n.id, title: this.$('niche-topic').value.trim(), lengthSecs: this.opts.length });
                if (!res || !res.ok) throw new Error((res && res.message) || 'The script could not be written.');
                title = res.title; script = res.script;
            }
            if (btn) btn.innerHTML = '<span class="nt-spin is-inline"></span> Starting the video...';
            const payload = await this.buildPayload(n, title, script, this.opts, this.mode === 'topic');
            if (Auth.token && window.electronAPI.saveAuth) await window.electronAPI.saveAuth(Auth.token, Auth.user);
            const trialRun = DA && !(window.activeLicense && window.activeLicense.key_code) && DA.isTrialUser && DA.isTrialUser();
            const job = await window.electronAPI.enqueueJob(payload);
            if (job && job.id && DA) {
                if (DA.knownStatus) DA.knownStatus[job.id] = job.status;
                if (trialRun && DA.setTrialJobId) { DA.setTrialJobId(job.id); window.trialVideosRemaining = 0; }
            }
            Toast.success('Video added to My Jobs in the "' + (n.analysis.niche_name || 'niche') + '" style.');
            showView('jobs');
        } catch (e) {
            const m = String(e.message || e);
            Toast.error(/AG_|Antigravity|AI engine/i.test(m) ? 'The AI engine is not ready. Open "Connect Accounts & AI Models" and check it, then try again.' : 'Could not create the video: ' + m);
        } finally {
            this.busy = false;
            if (btn) { btn.disabled = false; btn.innerHTML = label; if (window.lucide) lucide.createIcons(); }
        }
    },

    /** The look added to every AI image prompt (same rule as the engine's NicheCopier.imageStyleText) */
    imageStyleText(a = {}) {
        const v = this.vis(a);
        const parts = [a.image_prompt_style || (a.recommended && a.recommended.image_style_prompt), v.art_style, v.color_palette && `colour palette: ${v.color_palette}`, v.lighting && `lighting: ${v.lighting}`]
            .map(x => String(x || '').trim().replace(/[.\s]+$/, '')).filter(Boolean);
        return [...new Set(parts)].join('; ').slice(0, 600);
    },

    /** Drawn / animated / explainer visuals (same rule as the engine's NicheCopier.isIllustrated) */
    isIllustrated(a = {}) {
        if (a.illustrated === true || a.illustrated === 'true') return true;
        const v = this.vis(a);
        const txt = [v.summary, v.source, v.art_style, a.image_prompt_style, a.recommended && a.recommended.image_style_prompt].join(' ').toLowerCase();
        return /illustrat|animat|cartoon|explainer|flat (design|vector|colou?r)|vector|2d|motion graphic|doodle|whiteboard|hand[- ]drawn|drawing|anime|infographic|stick figure|comic/.test(txt)
            && !/photoreal|stock footage|real footage/.test(String(v.source || '').toLowerCase());
    },

    /** Static / subtle / dynamic camera motion from the niche */
    motionOf(a = {}) {
        const r = a.recommended || {};
        if (this.MOTION_LABELS[r.motion]) return r.motion;
        const t = String(a.motion_style || '').toLowerCase();
        return /static|still|no camera|no motion|none|no movement/.test(t) ? 'static' : /dynamic|fast|zoom|whip|crash/.test(t) ? 'dynamic' : 'subtle';
    },

    /** What the scene planner should match: source, subjects, shots, palette, motion */
    visualBrief(a = {}) {
        const v = this.vis(a);
        return [v.summary, v.source && `visuals: ${v.source}`, this.list(v.subject_types).length && `subjects: ${this.list(v.subject_types).join(', ')}`,
            this.list(v.shot_types).length && `shots: ${this.list(v.shot_types).join(', ')}`, v.color_palette && `palette: ${v.color_palette}`, a.motion_style && `motion: ${a.motion_style}`]
            .filter(Boolean).join('; ').slice(0, 500);
    },

    /** Same job shape as Create Video (DesktopAdapter.queueLocalVideo), from the chosen settings */
    async buildPayload(n, title, script, o, lengthFixed) {
        const a = n.analysis;
        const wpm = (a.pacing && parseInt(a.pacing.words_per_minute, 10)) || 150;
        const words = script.split(/\s+/).filter(Boolean).length;
        const estimated = Math.min(3600, Math.max(15, Math.round(words / Math.max(90, Math.min(220, wpm)) * 60)));
        const pacing = ['0', '1', '2'].includes(String(o.pacing)) ? String(o.pacing) : '0';
        let voiceId = o.voiceId;
        if (!voiceId) voiceId = String(o.locale).startsWith('en') ? 'en-US-CoraNeural' : '';

        // Caption style: the website preset with this name (fonts/colours for the local renderer)
        const D = window.Dashboard;
        const presets = (D && Array.isArray(D.captionPresets)) ? D.captionPresets : [];
        const pickStyle = (p) => ({
            name: p.name, font_family: p.font_family, font_size: p.font_size, font_weight: p.font_weight,
            font_color: p.font_color, stroke_color: p.stroke_color, stroke_width: p.stroke_width, shadow_blur: p.shadow_blur,
            highlight_color: p.highlight_color, highlight_stroke: p.highlight_stroke, position: p.position, uppercase: p.uppercase,
            animation: p.animation, shadow_color: p.shadow_color, border_style: p.border_style, back_color: p.back_color,
            back_alpha: p.back_alpha, box_color: p.box_color
        });
        const captionPresets = presets.map(pickStyle);
        const captionTemplate = presets.some(p => p.name === o.caption) ? o.caption : (o.caption || 'mrbeast');

        // AI pictures / clips: the niche's look is the style instruction added to every prompt
        const ai = /ai_/.test(o.source);
        const look = this.imageStyleText(a);
        const style = ai && look
            ? { image_preset_id: '', image_preset_name: `${a.niche_name || 'Niche'} look`.slice(0, 60), image_preset_instruction: look }
            : { image_preset_id: '', image_preset_name: '', image_preset_instruction: '' };

        return {
            script_type: 'script',
            user_script: script,
            topic: title || script.substring(0, 80) + '...',
            video_length: lengthFixed ? o.length : estimated,
            voice_id: voiceId,
            aspect_ratio: ['16:9', '9:16', '1:1'].includes(o.aspect) ? o.aspect : '16:9',
            caption_template: captionTemplate,
            animation_effect: this.MOTION_EFFECTS[o.motion] || 'random',
            caption_animation: '',
            caption_font: '',
            voice_speed: 1,
            voice_providers: (D && D.voiceProviders) || null,
            custom_audio_path: null,
            image_source: o.source || 'web',
            image_duration: parseInt(pacing, 10) || 0,
            image_pacing: pacing,
            ...style,
            bg_music_url: '',
            bg_music_title: '',
            bg_music_volume: 0.15,
            caption_presets: captionPresets,
            caption_preset: captionPresets.find(p => p.name === captionTemplate) || null,
            niche_id: n.id,
            niche_name: a.niche_name || '',
            niche_visual_style: this.visualBrief(a),
            // The niche look leads every AI picture prompt (photo/cinematic wording removed)
            niche_style_lock: ai && !!look,
            niche_negative: ai ? (a.image_avoid || (this.isIllustrated(a) ? 'photorealistic, photograph, cinematic, 3D render, film still' : '')) : ''
        };
    }
};
window.NicheTool = NicheTool;

/** Voice Studio: script -> MP3 voiceover with any voice (saved in Videos\VidPulse\Voiceovers) */
const VoiceTool = {
    speed: 1,
    busy: false,
    open() {
        showView('voice');
        ToolsHub.ui = { lang: 'vt-lang', voices: 'vt-voices' };
        ToolsHub.renderLangs();
        ToolsHub.loadVoices();
        const ta = document.getElementById('vt-script');
        if (ta && !ta.dataset.bound) {
            ta.dataset.bound = '1';
            const count = () => {
                const t = ta.value.trim();
                const words = t ? t.split(/\s+/).length : 0;
                document.getElementById('vt-count').textContent = `${words} words · ~${Math.max(0, Math.round(words / 2.5))} s`;
            };
            ta.addEventListener('input', count);
            count();
        }
        document.querySelectorAll('#vt-speed button').forEach(b => {
            b.classList.toggle('is-active', Number(b.dataset.v) === this.speed);
            b.onclick = () => { this.speed = Number(b.dataset.v); document.querySelectorAll('#vt-speed button').forEach(x => x.classList.toggle('is-active', x === b)); };
        });
        if (window.lucide) lucide.createIcons();
    },
    async generate() {
        if (this.busy) return;
        const text = (document.getElementById('vt-script')?.value || '').trim();
        if (!text) return Toast.error('Paste your script first.');
        const voiceId = ToolsHub.state.voiceId;
        if (!voiceId) return Toast.error('Pick a voice first.');
        this.busy = true;
        const btn = document.getElementById('vt-go'), bar = document.getElementById('vt-bar'), msg = document.getElementById('vt-msg'), out = document.getElementById('vt-result');
        btn.disabled = true;
        out.innerHTML = '';
        document.getElementById('vt-progress').style.display = '';
        const off = window.electronAPI.onVoiceStudioProgress ? window.electronAPI.onVoiceStudioProgress(({ percent, message }) => { bar.style.width = `${percent}%`; msg.textContent = message; }) : null;
        try {
            const res = await window.electronAPI.voiceStudioGenerate({ text, voiceId, speed: this.speed, lang: ToolsHub.state.locale.split('-')[0] });
            if (!res || !res.ok) throw new Error((res && res.message) || 'Voice could not be made.');
            const url = DesktopAdapter.fileUrl(res.path);
            out.innerHTML = `<div class="vt-done"><div class="vt-done-head"><i data-lucide="check-circle-2"></i><b title="${ToolsHub.esc(res.name)}">${ToolsHub.esc(res.name)}</b><small>${Math.round(res.duration || 0)} s</small></div>
                <audio controls src="${ToolsHub.esc(url)}" style="width:100%;"></audio>
                <div class="vt-done-actions"><button class="btn btn-secondary btn-sm" id="vt-open"><i data-lucide="folder-open" class="icon-xs"></i> Show in folder</button></div></div>`;
            document.getElementById('vt-open').onclick = () => window.electronAPI.openFolder ? window.electronAPI.openFolder(res.path) : null;
            Toast.success('Voiceover saved in the Voiceovers folder.');
        } catch (e) {
            Toast.error(e.message);
        } finally {
            if (off) off();
            this.busy = false;
            btn.disabled = false;
            document.getElementById('vt-progress').style.display = 'none';
            bar.style.width = '0%';
            if (window.lucide) lucide.createIcons();
        }
    }
};
window.VoiceTool = VoiceTool;
