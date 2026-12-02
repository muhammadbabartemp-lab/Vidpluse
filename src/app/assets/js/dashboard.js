/**
 * VidRush - Main Dashboard Logic
 * Handles: video generation, history, progress polling
 */

// Dashboard is initialized dynamically by index.html when user is authenticated.

// Video length shown as "12 min" / "1 h 30 min"
function formatVideoTime(mins) {
    mins = Math.max(0, Math.floor(mins || 0));
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    if (h >= 10 || m === 0) return `${h} hour${h === 1 ? '' : 's'}`;
    return `${h} h ${m} min`;
}

// ---------------------------------------------------------------------------
// Video library: rename videos and organise them in folders (History / My Videos).
// One UI for both apps; the backend is the website API or, in the desktop app, the local job list.
// ---------------------------------------------------------------------------
window.VideoLibrary = {
    folders: [],        // [{ id, name, video_count }]
    active: '',         // '' = all videos, 'none' = not in a folder, otherwise a folder id
    backend: null,

    /** Website backend: folders and names live on the server */
    webBackend: {
        async listFolders() { return (await apiGet('/api/history.php?action=folders')).folders || []; },
        async createFolder(name) { return (await apiPost('/api/history.php?action=folder_create', { name })).folder; },
        async renameFolder(id, name) { await apiPost('/api/history.php?action=folder_rename', { folder_id: id, name }); },
        async deleteFolder(id) { await apiPost('/api/history.php?action=folder_delete', { folder_id: id }); },
        async renameVideo(id, title) { await apiPost('/api/history.php?action=rename', { video_id: id, title }); },
        async moveVideo(id, folderId) { await apiPost('/api/history.php?action=move', { video_id: id, folder_id: folderId || null }); },
        titleOf(id) { return document.querySelector(`#vcard-${CSS.escape(id)} .video-card-title`)?.textContent?.trim() || ''; },
        folderOf(id) { const el = document.getElementById('vcard-' + id); return el ? (el.dataset.folder || '') : ''; },
        reload() { return window.Dashboard && Dashboard.loadHistory(1); },
    },

    ensureBackend() {
        if (!this.backend) this.backend = this.webBackend;
        return this.backend;
    },

    /** Query-string part for the website history list */
    folderParam() {
        return this.active ? `&folder=${encodeURIComponent(this.active)}` : '';
    },

    async refreshFolders() {
        try {
            this.folders = await this.ensureBackend().listFolders();
        } catch (e) {
            this.folders = [];
        }
        if (this.active && this.active !== 'none' && !this.folders.some(f => String(f.id) === String(this.active))) this.active = '';
        this.renderBar();
    },

    renderBar() {
        const bar = document.getElementById('history-folder-bar');
        if (!bar) return;
        const esc = (v) => escapeHtml(String(v));
        const chip = (id, label, count, extra = '') =>
            `<button type="button" class="vl-folder${String(this.active) === String(id) ? ' active' : ''}" data-folder="${esc(id)}">${extra}${esc(label)}${count !== null ? ` <span class="vl-count">${count}</span>` : ''}</button>`;
        const current = this.folders.find(f => String(f.id) === String(this.active));
        bar.innerHTML = chip('', 'All videos', null, '<i data-lucide="layout-grid" class="icon-xs"></i>')
            + this.folders.map(f => chip(f.id, f.name, f.video_count ?? null, '<i data-lucide="folder" class="icon-xs"></i>')).join('')
            + (this.folders.length ? chip('none', 'Not in a folder', null) : '')
            + `<button type="button" class="vl-folder vl-folder-new" data-action="new"><i data-lucide="folder-plus" class="icon-xs"></i> New folder</button>`
            + (current ? `<span class="vl-folder-tools">
                    <button type="button" class="vl-icon-btn" data-action="rename-folder" title="Rename this folder"><i data-lucide="pencil" class="icon-xs"></i></button>
                    <button type="button" class="vl-icon-btn" data-action="delete-folder" title="Delete this folder (its videos are kept)"><i data-lucide="trash-2" class="icon-xs"></i></button>
               </span>` : '');
        bar.querySelectorAll('[data-folder]').forEach(b => b.addEventListener('click', () => this.select(b.dataset.folder)));
        bar.querySelector('[data-action="new"]')?.addEventListener('click', () => this.newFolder());
        bar.querySelector('[data-action="rename-folder"]')?.addEventListener('click', () => this.renameFolder(current));
        bar.querySelector('[data-action="delete-folder"]')?.addEventListener('click', () => this.deleteFolder(current));
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    select(folder) {
        this.active = folder || '';
        this.renderBar();
        this.ensureBackend().reload();
    },

    async newFolder(thenMoveVideoId = null) {
        const name = await this.askText('New folder', 'Folder name', '', 'Create');
        if (!name) return;
        try {
            const folder = await this.ensureBackend().createFolder(name);
            if (thenMoveVideoId && folder) await this.ensureBackend().moveVideo(thenMoveVideoId, folder.id);
            Toast.success(thenMoveVideoId ? `Moved to ${name}` : `Folder "${name}" created`);
            await this.refreshFolders();
            this.ensureBackend().reload();
        } catch (e) { Toast.error(e.message); }
    },

    async renameFolder(folder) {
        if (!folder) return;
        const name = await this.askText('Rename folder', 'Folder name', folder.name, 'Save');
        if (!name || name === folder.name) return;
        try {
            await this.ensureBackend().renameFolder(folder.id, name);
            await this.refreshFolders();
        } catch (e) { Toast.error(e.message); }
    },

    async deleteFolder(folder) {
        if (!folder) return;
        if (!await this.confirmBox(`Delete the folder "${folder.name}"? Its videos are kept and move back to "Not in a folder".`)) return;
        try {
            await this.ensureBackend().deleteFolder(folder.id);
            this.active = '';
            await this.refreshFolders();
            this.ensureBackend().reload();
        } catch (e) { Toast.error(e.message); }
    },

    async renameVideo(id) {
        const backend = this.ensureBackend();
        const current = backend.titleOf(id);
        const title = await this.askText('Rename video', 'Video name', current, 'Save');
        if (!title || title === current) return;
        try {
            await backend.renameVideo(id, title);
            Toast.success('Video renamed');
            backend.reload();
        } catch (e) { Toast.error(e.message); }
    },

    /** Small menu next to the card's folder button */
    openMoveMenu(id, anchor) {
        document.querySelector('.vl-menu')?.remove();
        const backend = this.ensureBackend();
        const currentFolder = String(backend.folderOf(id) || '');
        const menu = document.createElement('div');
        menu.className = 'vl-menu';
        menu.innerHTML = this.folders.map(f => `<button type="button" data-id="${escapeHtml(String(f.id))}" class="${String(f.id) === currentFolder ? 'is-current' : ''}"><i data-lucide="folder" class="icon-xs"></i> ${escapeHtml(f.name)}</button>`).join('')
            + (this.folders.length ? '<hr>' : '')
            + `<button type="button" data-id="" class="${currentFolder ? '' : 'is-current'}"><i data-lucide="folder-x" class="icon-xs"></i> Not in a folder</button>`
            + `<button type="button" data-new="1"><i data-lucide="folder-plus" class="icon-xs"></i> New folder...</button>`;
        document.body.appendChild(menu);
        const r = anchor.getBoundingClientRect();
        menu.style.top = Math.min(window.innerHeight - menu.offsetHeight - 8, r.bottom + 4) + 'px';
        menu.style.left = Math.max(8, Math.min(window.innerWidth - menu.offsetWidth - 8, r.right - menu.offsetWidth)) + 'px';
        if (typeof lucide !== 'undefined') lucide.createIcons();
        const close = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('mousedown', close); } };
        setTimeout(() => document.addEventListener('mousedown', close), 0);
        menu.querySelectorAll('button').forEach(b => b.addEventListener('click', async () => {
            menu.remove();
            document.removeEventListener('mousedown', close);
            if (b.dataset.new) return this.newFolder(id);
            try {
                await backend.moveVideo(id, b.dataset.id || null);
                const target = this.folders.find(f => String(f.id) === b.dataset.id);
                Toast.success(target ? `Moved to ${target.name}` : 'Removed from its folder');
                await this.refreshFolders();
                backend.reload();
            } catch (e) { Toast.error(e.message); }
        }));
    },

    /** Text input dialog (Electron has no window.prompt) */
    askText(title, label, value = '', confirmLabel = 'Save') {
        return new Promise((resolve) => {
            const wrap = document.createElement('div');
            wrap.className = 'vl-modal';
            wrap.innerHTML = `<form class="vl-modal-box"><h4>${escapeHtml(title)}</h4>
                <input type="text" maxlength="200" aria-label="${escapeHtml(label)}" placeholder="${escapeHtml(label)}">
                <div class="vl-modal-actions"><button type="button" class="btn btn-ghost btn-sm" data-cancel>Cancel</button><button type="submit" class="btn btn-primary btn-sm">${escapeHtml(confirmLabel)}</button></div></form>`;
            document.body.appendChild(wrap);
            const input = wrap.querySelector('input');
            input.value = value;
            setTimeout(() => { input.focus(); input.select(); }, 20);
            const done = (v) => { wrap.remove(); resolve(v); };
            wrap.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done(input.value.trim() || null); });
            wrap.querySelector('[data-cancel]').addEventListener('click', () => done(null));
            wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) done(null); });
            input.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(null); });
        });
    },

    /** opts: { yes, no, title, warning } (warning = a highlighted line under the text) */
    confirmBox(text, opts = {}) {
        return new Promise((resolve) => {
            const wrap = document.createElement('div');
            wrap.className = 'vl-modal';
            const title = opts.title ? `<h4 style="margin:0 0 0.5rem; font-size:1rem; display:flex; align-items:center; gap:8px;">${opts.warning ? '<i data-lucide="triangle-alert" style="width:18px; height:18px; color:#f5b84a;"></i>' : ''}${escapeHtml(opts.title)}</h4>` : '';
            const warning = opts.warning ? `<div style="margin-top:0.75rem; padding:0.65rem 0.8rem; border-radius:8px; background:rgba(245,184,74,0.1); border:1px solid rgba(245,184,74,0.35); color:#f5c977; font-size:0.82rem; line-height:1.5;">${escapeHtml(opts.warning)}</div>` : '';
            wrap.innerHTML = `<div class="vl-modal-box">${title}<p style="margin:0; color:var(--text-secondary); font-size:0.88rem; line-height:1.5;">${escapeHtml(text)}</p>${warning}
                <div class="vl-modal-actions"><button type="button" class="btn btn-ghost btn-sm" data-no>${escapeHtml(opts.no || 'Cancel')}</button><button type="button" class="btn btn-danger btn-sm" data-yes>${escapeHtml(opts.yes || 'Delete')}</button></div></div>`;
            if (typeof lucide !== 'undefined') setTimeout(() => lucide.createIcons(), 0);
            document.body.appendChild(wrap);
            const done = (v) => { wrap.remove(); resolve(v); };
            wrap.querySelector('[data-yes]').addEventListener('click', () => done(true));
            wrap.querySelector('[data-no]').addEventListener('click', () => done(false));
            wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) done(false); });
        });
    },

    /** Rename / move buttons shown next to a card title */
    cardTools(id) {
        const safe = escapeHtml(String(id)).replace(/'/g, '&#39;');
        return `<span class="vl-card-tools">
            <button type="button" class="vl-icon-btn" title="Rename" onclick="event.stopPropagation(); VideoLibrary.renameVideo('${safe}')"><i data-lucide="pencil" class="icon-xs"></i></button>
            <button type="button" class="vl-icon-btn" title="Move to folder" onclick="event.stopPropagation(); VideoLibrary.openMoveMenu('${safe}', this)"><i data-lucide="folder-input" class="icon-xs"></i></button>
        </span>`;
    },
};

window.Dashboard = {
    currentPage: 1,
    pollingIntervals: {},
    selectedRatio: '16:9',
    captionPresets: [],
    // Names/styling mirror the caption preset library (src/engine/captionStyle.js) so the wizard
    // gallery still works when /api/presets.php cannot be reached (offline, signed out, server down)
    BUILTIN_CAPTION_PRESETS: [
        { name: 'Viral Beast', font_family: 'Impact', font_size: 78, font_weight: 'bold', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 4, shadow_color: 'rgba(0,0,0,0.85)', shadow_blur: 0, highlight_color: '#FFE500', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0, is_system: 1 },
        { name: 'Hormozi', font_family: 'Montserrat', font_size: 72, font_weight: '900', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 3, shadow_color: 'rgba(0,0,0,0.8)', shadow_blur: 8, highlight_color: '#55FF00', highlight_stroke: '#000000', animation: 'bounce', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0, is_system: 1 },
        { name: 'Ali Abdaal', font_family: 'Montserrat', font_size: 58, font_weight: '700', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.7)', shadow_blur: 10, highlight_color: '#FBBF24', highlight_stroke: '#000000', animation: 'fade', position: 'bottom-center', uppercase: 0, border_style: 1, back_color: '#000000', back_alpha: 0, is_system: 1 },
        { name: 'Luxury', font_family: 'Playfair Display', font_size: 64, font_weight: '900', font_color: '#FDFBF7', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.85)', shadow_blur: 12, highlight_color: '#F59E0B', highlight_stroke: '#000000', animation: 'fade', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0, is_system: 1 },
        { name: 'News Ticker', font_family: 'Arial', font_size: 48, font_weight: '700', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.7)', shadow_blur: 6, highlight_color: '#FF0000', highlight_stroke: '#FFFFFF', animation: 'slide-up', position: 'bottom', uppercase: 1, border_style: 3, back_color: '#000000', back_alpha: 0.75, is_system: 1 },
        { name: 'Cyber Cyan', font_family: 'Impact', font_size: 74, font_weight: 'bold', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 3.5, shadow_color: 'rgba(0,0,0,0.85)', shadow_blur: 0, highlight_color: '#00F5FF', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0, is_system: 1 },
        { name: 'Viral Red', font_family: 'Impact', font_size: 74, font_weight: 'bold', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 3.5, shadow_color: 'rgba(0,0,0,0.85)', shadow_blur: 0, highlight_color: '#FF1744', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0, is_system: 1 },
        { name: 'Submagic', font_family: 'Poppins', font_size: 74, font_weight: '800', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.8)', shadow_blur: 10, highlight_color: '#E040FB', highlight_stroke: '#000000', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0, is_system: 1 },
        { name: 'Word Pill', font_family: 'Montserrat', font_size: 72, font_weight: '800', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.6)', shadow_blur: 10, highlight_color: '#FFFFFF', highlight_stroke: '#7C3AED', animation: 'pop', position: 'bottom-center', uppercase: 1, border_style: 4, back_color: '#7C3AED', back_alpha: 1, box_color: '#7C3AED', is_system: 1 },
        { name: 'Karaoke Sweep', font_family: 'Poppins', font_size: 74, font_weight: '800', font_color: '#FFFFFF', stroke_color: '#000000', stroke_width: 0, shadow_color: 'rgba(0,0,0,0.8)', shadow_blur: 12, highlight_color: '#FFD400', highlight_stroke: '#000000', animation: 'fade', position: 'bottom-center', uppercase: 1, border_style: 1, back_color: '#000000', back_alpha: 0, is_system: 1 }
    ],
    scriptType: 'script',

    currentWizardStep: 1,

    toggleMobileSidebar(force) {
        const sidebar = document.getElementById('sidebar');
        const backdrop = document.getElementById('sidebar-backdrop');
        if (!sidebar) return;
        const isOpen = force !== undefined ? force : !sidebar.classList.contains('mobile-open');
        if (isOpen) {
            sidebar.classList.add('mobile-open');
            if (backdrop) backdrop.classList.add('active');
        } else {
            sidebar.classList.remove('mobile-open');
            if (backdrop) backdrop.classList.remove('active');
        }
    },

    /** Who is signed in now (used to notice a different account after sign-out / sign-in) */
    sessionUserKey() {
        const u = (typeof Auth !== 'undefined' && Auth.user) ? Auth.user : null;
        return u ? String(u.id || u.email || '') : '';
    },

    async init() {
        if (this._initialized) {
            this.updateUserUI();
            // A different account signed in: drop the last account's voice, style, videos and jobs
            const key = this.sessionUserKey();
            if (key && key !== this._sessionUserKey) {
                this._sessionUserKey = key;
                this.reloadAccountData();
            }
            return;
        }
        this._initialized = true;
        this._sessionUserKey = this.sessionUserKey();
        this.updateUserUI();
        // Paint the caption styles immediately, with no network. The gallery used to be rendered
        // only at the END of a long chain of awaits, so one slow/failing API left it empty for good.
        try { this.primeCaptionPresets(); } catch (e) {
            console.warn('[Dashboard] Could not paint built-in caption styles:', e && e.message);
        }
        Promise.resolve(this.loadCaptionPresets()).catch(() => {});
        // ROUND 67: restore the last visual source / voice the user actually used.
        this.createVideoDefaults = this.loadCreateVideoDefaults();
        this.applyCreateVideoDefaultsToInputs();
        const channelStyleRequest = this.fetchChannelStyle();
        this.bindEvents();
        this.applyScriptModeSettings();
        this.applyImagePacingSettings();
        this.applyVisualSourceSettings();
        this.applyCreateVideoDefaults();
        this.setupRatioSelector();
        this.setupWizard();
        this.setupPresets();
        this.setupMusicPicker();
        this.goToWizardStep(1);
        this.buildAnimPicker();
        this.buildCaptionAnimPicker();
        this.buildCaptionFontPicker();
        this.setupSpeedPresets();
        this.setupLongFormPacing();
        this.setupShotTemplates();

        // Load data asynchronously in the background
        if (typeof Auth !== 'undefined' && Auth.isLoggedIn()) {
            Auth.sync().then(() => {
                this.applyScriptModeSettings();
                this.applyImagePacingSettings();
                this.applyVisualSourceSettings();
            }).catch(() => {});
        }
        this.channelStyle = await channelStyleRequest;
        if (this.channelStyle && this.channelStyle.language) this.currentLocale = this.channelStyle.language;
        // Last explicit user choice wins over the channel style; the style remains the fallback.
        this.preferredVoice = (this.createVideoDefaults && this.createVideoDefaults.voiceId)
            || (this.channelStyle && this.channelStyle.voice_id) || null;
        await this.loadVoices();
        Promise.resolve(this.loadHistory()).catch(() => {}).then(() => this.setupFirstRun());
        this.loadJobs();
        await this.loadImagePresets();
        this.applyChannelStyle(this.channelStyle);
        this.renderPresets(this.defaultPreset || '');
        document.getElementById('channel-style-save')?.addEventListener('click', () => this.saveChannelStyle());
        document.getElementById('channel-style-reset')?.addEventListener('click', () => this.resetChannelStyle());

        // Keep the side-panel "Active Jobs" badge fresh (e.g. jobs added from the
        // browser extension or another session while this tab is open).
        setInterval(() => this.refreshActiveJobCount(), 30000);

        // Build static custom dropdowns
        ['json-length-select'].forEach(id => {
            const el = document.getElementById(id);
            if (el && el.tagName === 'SELECT') this.buildCustomSelect(el);
        });
    },

    /** Reloads everything that belongs to the signed-in account (after an account change) */
    async reloadAccountData() {
        try {
            // Stop following the previous account's jobs
            Object.keys(this.pollingIntervals || {}).forEach(id => {
                clearTimeout(this.pollingIntervals[id]);
                delete this.pollingIntervals[id];
            });
            this._pausedPolls = {};
            if (this.logPollingInterval) { clearInterval(this.logPollingInterval); this.logPollingInterval = null; }
            this.historyPage = 1;
            this.preferredVoice = null;
            this.channelStyle = await this.fetchChannelStyle();
            if (this.channelStyle && this.channelStyle.language) this.currentLocale = this.channelStyle.language;
            this.preferredVoice = (this.createVideoDefaults && this.createVideoDefaults.voiceId)
                || (this.channelStyle && this.channelStyle.voice_id) || null;
            await this.loadVoices();
            Promise.resolve(this.loadHistory()).catch(() => {});
            Promise.resolve(this.loadJobs()).catch(() => {});
            await this.loadCaptionPresets();
            await this.loadImagePresets();
            this.applyChannelStyle(this.channelStyle);
            this.renderPresets(this.defaultPreset || '');
        } catch (e) {
            console.warn('[Dashboard] Could not reload account data:', e && e.message);
        }
    },

    updateUserUI() {
        const user = Auth.user;
        if (!user) return;
        document.querySelectorAll('[data-user-name]').forEach(el => el.textContent = user.name || user.email);

        // License status in place of credits (top bar pill, sidebar card)
        const st = window.vpLicenseStatus ? window.vpLicenseStatus(user) : { kind: 'none', daysLeft: 0 };
        const label = window.vpLicenseLabel ? window.vpLicenseLabel(st) : '';
        const fmtDate = window.vpFormatDate || ((d) => d || '—');
        const setAll = (sel, text) => document.querySelectorAll(sel).forEach(el => { el.textContent = text; });
        setAll('[data-user-plan]', st.kind === 'trial' ? '✨ Free Trial'
            : st.kind === 'active' ? (st.lifetime ? '💎 Lifetime License' : '💎 Unlimited License')
            : st.kind === 'admin' ? 'Admin' : 'No License');
        setAll('[data-license-label]', label);
        setAll('[data-license-expiry]', st.kind === 'trial' ? 'Free trial'
            : st.kind === 'active' ? (st.lifetime ? 'Never' : fmtDate(st.expiresAt))
            : '—');
        setAll('[data-license-days]', st.kind === 'trial' ? `${st.trialVideosLeft} video${st.trialVideosLeft === 1 ? '' : 's'}`
            : st.kind === 'active' ? (st.lifetime ? '∞' : (st.daysLeft === null ? '∞' : String(st.daysLeft)))
            : st.kind === 'admin' ? '∞' : '0');
        // "Activate" buttons only while there is no license running
        document.querySelectorAll('[data-license-action]').forEach(el => {
            el.style.display = (st.kind === 'active' || st.kind === 'admin') ? 'none' : '';
        });
        document.querySelectorAll('[data-license-pill]').forEach(el => {
            el.classList.toggle('is-license-off', st.kind === 'none');
        });
        document.querySelectorAll('[data-user-avatar]').forEach(el => {
            el.textContent = (user.name || user.email || 'U')[0].toUpperCase();
        });

        // Show Admin Panel link in sidebar if user is an admin
        const adminLink = document.getElementById('admin-link');
        if (adminLink) {
            adminLink.style.display = (user.role === 'admin') ? 'flex' : 'none';
        }
    },

    applyScriptModeSettings() {
        const isAiEnabled = (window.enableAiScriptGenerator === '1');
        const modeTopicBtn = document.getElementById('mode-topic-btn');
        if (modeTopicBtn) {
            if (!isAiEnabled) {
                modeTopicBtn.style.display = 'none';
                if (this.scriptType === 'topic') {
                    if (typeof this.setScriptMode === 'function') {
                        this.setScriptMode('script');
                    } else {
                        this.scriptType = 'script';
                    }
                }
            } else {
                modeTopicBtn.style.display = 'inline-flex';
            }
        }
    },

    applyImagePacingSettings() {
        const isPacingEnabled = (window.enableImagePacing !== '0' && window.enableImagePacing !== 0 && window.enableImagePacing !== false && window.enableImagePacing !== 'false');
        const pacingGroup = document.getElementById('image-duration-group');
        if (pacingGroup) {
            pacingGroup.style.display = isPacingEnabled ? '' : 'none';
        }
    },

    // ROUND 67: Create Video remembers the last source and voice until the user changes them.
    createVideoDefaultsKey: 'vp-create-video-defaults-v1',

    loadCreateVideoDefaults() {
        try {
            const raw = localStorage.getItem(this.createVideoDefaultsKey);
            const parsed = raw ? JSON.parse(raw) : null;
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (e) {
            return {};
        }
    },

    saveCreateVideoDefaults() {
        const source = document.getElementById('image-source-select');
        const voice = document.getElementById('voice-select');
        const voiceId = voice && voice.value ? String(voice.value) : '';
        // Never overwrite a saved voice with an empty value during the async voice load.
        if (!voiceId) return;
        const value = {
            imageSource: (source && source.value) || 'ai_images',
            voiceId,
            language: this.currentLocale || document.getElementById('language-select')?.value || 'en-US',
            updatedAt: new Date().toISOString()
        };
        try { localStorage.setItem(this.createVideoDefaultsKey, JSON.stringify(value)); } catch (e) { /* storage can be full */ }
    },

    applyCreateVideoDefaultsToInputs() {
        const saved = this.createVideoDefaults || {};
        const source = document.getElementById('image-source-select');
        if (source && saved.imageSource) source.value = saved.imageSource;
    },

    applyCreateVideoDefaults() {
        const saved = this.createVideoDefaults || {};
        if (saved.imageSource && typeof this.setImageSources === 'function') {
            this.setImageSources(saved.imageSource);
        }
    },

    applyVisualSourceSettings() {
        const isAiVideosEnabled = (window.enableAiVideos === '1');
        const aiVideoBtn = document.querySelector('#visual-source-cards .visual-source-btn[data-source="ai_videos"]');
        if (aiVideoBtn) {
            aiVideoBtn.style.display = isAiVideosEnabled ? '' : 'none';
        }
        const imgSourceInput = document.getElementById('image-source-select');
        if (!isAiVideosEnabled && imgSourceInput && imgSourceInput.value.includes('ai_videos')) {
            const parts = imgSourceInput.value.split(',').map(s => s.trim()).filter(s => s && s !== 'ai_videos' && s !== 'ai_video');
            const fallback = parts.length ? parts.join(',') : 'ai_images';
            imgSourceInput.value = fallback;
            if (typeof this.setImageSources === 'function') {
                this.setImageSources(fallback);
            }
        }
    },

    bindEvents() {
        // Generate form
        const form = document.getElementById('generate-form');
        if (form) form.addEventListener('submit', (e) => { e.preventDefault(); this.generateVideo(); });

        // ROUND 67: remember the user's source + voice choices for the next session.
        const defaultsSource = document.getElementById('image-source-select');
        if (defaultsSource && !defaultsSource._vpDefaultsBound) {
            defaultsSource._vpDefaultsBound = true;
            defaultsSource.addEventListener('change', () => this.saveCreateVideoDefaults());
        }
        const defaultsVoice = document.getElementById('voice-select');
        if (defaultsVoice && !defaultsVoice._vpDefaultsBound) {
            defaultsVoice._vpDefaultsBound = true;
            defaultsVoice.addEventListener('change', () => this.saveCreateVideoDefaults());
        }

        // Topic input char count
        const topic = document.getElementById('topic-input');
        const counter = document.getElementById('topic-count');
        if (topic && counter) {
            topic.addEventListener('input', () => {
                counter.textContent = topic.value.length + '/500';
            });
        }

        // Script input char count + estimate
        const scriptArea = document.getElementById('script-input');
        const scriptCounter = document.getElementById('script-count');
        const estDuration = document.getElementById('est-duration');
        const estImages = document.getElementById('est-images');
        function updateScriptEstimate() {
            const text = scriptArea.value.trim();
            if (!text) {
                if (estDuration) estDuration.textContent = '0:00';
                if (estImages) estImages.textContent = '0';
                return;
            }
            const words = text.split(/\s+/).filter(Boolean).length;
            const sec = Math.max(10, Math.min(600, Math.ceil(words / 2.2)));
            if (estDuration) estDuration.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
            const pacingVal = document.getElementById('image-duration-select')?.value || '0';
            let imgSec = 4;
            if (pacingVal === '1') imgSec = 1.8;
            else if (pacingVal === '2') imgSec = 2.8;
            else if (pacingVal === '3') imgSec = 3.0;
            else if (pacingVal === '4') imgSec = 4.0;
            else if (pacingVal === '5') imgSec = 5.0;
            else imgSec = 4.0;
            const scenesByWords = Math.max(1, Math.round(words / (imgSec * 2.5)));
            const scenesByDuration = Math.max(1, Math.floor(sec / imgSec));
            const scenes = Math.min(scenesByWords, scenesByDuration);
            const perScene = window.promptMode === 'ai' ? 1 : 4;
            if (estImages) estImages.textContent = scenes * perScene;

        }
        if (scriptArea && scriptCounter) {
            scriptArea.addEventListener('input', () => {
                scriptCounter.textContent = scriptArea.value.length + ' characters';
                updateScriptEstimate();
            });
        }
        const durSelect = document.getElementById('image-duration-select');
        const pacingBadge = document.getElementById('pacing-badge');
        
        const setPacingVal = (val) => {
            const chips = document.querySelectorAll('#visual-pacing-chips .btn-pacing-chip');
            chips.forEach(c => {
                const isMatch = (String(c.dataset.pacing) === String(val));
                c.classList.toggle('active', isMatch);
                if (isMatch && pacingBadge) {
                    const text = c.innerText.split('\n')[0].trim();
                    pacingBadge.textContent = text;
                }
            });
            if (durSelect) {
                durSelect.value = String(val);
            }
            updateScriptEstimate();
            // Keep the side recap in sync with the chip the user just picked.
            if (typeof this.updateLongFormPacing === 'function') this.updateLongFormPacing();
        };

        // Each chip owns its click handler (with stopPropagation), so the old
        // container-level delegation never fired and would double-fire later.
        document.querySelectorAll('.btn-pacing-chip').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                setPacingVal(btn.dataset.pacing || '0');
            });
        });
        if (durSelect) {
            durSelect.addEventListener('change', () => {
                const curVal = durSelect.value;
                const chips = document.querySelectorAll('#visual-pacing-chips .btn-pacing-chip');
                chips.forEach(c => {
                    const isMatch = (String(c.dataset.pacing) === String(curVal));
                    c.classList.toggle('active', isMatch);
                    if (isMatch && pacingBadge) {
                        const text = c.innerText.split('\n')[0].trim();
                        pacingBadge.textContent = text;
                    }
                });
                updateScriptEstimate();
                if (typeof this.updateLongFormPacing === 'function') this.updateLongFormPacing();
            });
        }

        // Creation Mode Buttons
        const modeTopicBtn = document.getElementById('mode-topic-btn');
        const modeScriptBtn = document.getElementById('mode-script-btn');
        const modeJsonBtn = document.getElementById('mode-json-btn');
        const modeAudioBtn = document.getElementById('mode-audio-btn');
        const modeAvatarBtn = document.getElementById('mode-avatar-btn');
        const groupAvatarInput = document.getElementById('group-avatar-input');
        const groupTopicInput = document.getElementById('group-topic-input');
        const groupScriptInput = document.getElementById('group-script-input');
        const groupJsonInput = document.getElementById('group-json-input');
        const groupAudioInput = document.getElementById('group-audio-input');
        const groupDuration = document.getElementById('group-duration');

        const setMode = (mode) => {
            this.scriptType = mode;
            [modeTopicBtn, modeScriptBtn, modeJsonBtn, modeAudioBtn, modeAvatarBtn].forEach(btn => {
                if (btn) btn.classList.remove('active');
            });
            [groupTopicInput, groupScriptInput, groupJsonInput, groupAudioInput, groupAvatarInput].forEach(g => {
                if (g) g.classList.add('hidden');
            });

            const step1NextBtn = document.getElementById('step1-next-btn');
            const step2Banner = document.getElementById('step2-custom-audio-banner');

            if (mode === 'script' && modeScriptBtn) {
                modeScriptBtn.classList.add('active');
                groupScriptInput?.classList.remove('hidden');
                groupDuration?.classList.add('hidden');
                if (step1NextBtn) { step1NextBtn.dataset.nextStep = '2'; step1NextBtn.innerHTML = 'Next: Voice & Audio <i data-lucide="arrow-right" class="icon-xs"></i>'; }
                if (step2Banner) step2Banner.classList.add('hidden');
            }
            if (mode === 'audio' && modeAudioBtn) {
                modeAudioBtn.classList.add('active');
                groupAudioInput?.classList.remove('hidden');
                groupDuration?.classList.add('hidden');
                // Automatically jump past Step 2 directly to Step 3 (Visuals & Motion)
                if (step1NextBtn) { step1NextBtn.dataset.nextStep = '3'; step1NextBtn.innerHTML = 'Next: Visuals & Motion <i data-lucide="arrow-right" class="icon-xs"></i>'; }
                if (step2Banner) step2Banner.classList.remove('hidden');
            }
            if (mode === 'avatar' && modeAvatarBtn) {
                // Your own avatar video: its voice is the voiceover, so the voice step is skipped
                modeAvatarBtn.classList.add('active');
                groupAvatarInput?.classList.remove('hidden');
                groupDuration?.classList.add('hidden');
                if (step1NextBtn) { step1NextBtn.dataset.nextStep = '3'; step1NextBtn.innerHTML = 'Next: Visuals & Motion <i data-lucide="arrow-right" class="icon-xs"></i>'; }
                if (step2Banner) step2Banner.classList.remove('hidden');
            }
            if (window.AvatarPicker) window.AvatarPicker.onModeChange(mode);
            if (mode === 'json' && modeJsonBtn) {
                modeJsonBtn.classList.add('active');
                groupJsonInput?.classList.remove('hidden');
                groupDuration?.classList.add('hidden');
                if (step1NextBtn) { step1NextBtn.dataset.nextStep = '2'; step1NextBtn.innerHTML = 'Next: Voice & Audio <i data-lucide="arrow-right" class="icon-xs"></i>'; }
                if (step2Banner) step2Banner.classList.add('hidden');
            }
            if (mode === 'topic' && modeTopicBtn) {
                modeTopicBtn.classList.add('active');
                groupTopicInput?.classList.remove('hidden');
                groupDuration?.classList.add('hidden');
                if (step1NextBtn) { step1NextBtn.dataset.nextStep = '2'; step1NextBtn.innerHTML = 'Next: Voice & Audio <i data-lucide="arrow-right" class="icon-xs"></i>'; }
                if (step2Banner) step2Banner.classList.add('hidden');
            }
            if (window.lucide) lucide.createIcons();
        };

        this.setScriptMode = setMode;
        if (modeTopicBtn) modeTopicBtn.addEventListener('click', () => setMode('topic'));
        if (modeScriptBtn) modeScriptBtn.addEventListener('click', () => setMode('script'));
        if (modeJsonBtn) modeJsonBtn.addEventListener('click', () => setMode('json'));
        if (modeAudioBtn) modeAudioBtn.addEventListener('click', () => setMode('audio'));
        if (modeAvatarBtn) modeAvatarBtn.addEventListener('click', () => setMode('avatar'));

        // Default initial active mode: script (Paste Script)
        setMode('script');

        // Audio File Dropzone & Upload Handler
        const audioDropzone = document.getElementById('audio-dropzone');
        const audioFileInput = document.getElementById('audio-file-input');
        const audioTranscribingState = document.getElementById('audio-transcribing-state');
        const audioResultContainer = document.getElementById('audio-result-container');
        const audioPlayerElement = document.getElementById('audio-player-element');
        const audioFileName = document.getElementById('audio-file-name');
        const audioFileMeta = document.getElementById('audio-file-meta');
        const audioTranscribedScript = document.getElementById('audio-transcribed-script');
        const audioScriptCount = document.getElementById('audio-script-count');
        const audioEstScenes = document.getElementById('audio-est-scenes');

        const handleAudioUpload = async (file) => {
            if (!file) return;

            this.selectedAudioFile = file;
            this.uploadedAudioPath = null;
            window.customAudioFilePath = null;

            // 1. INSTANT LOCAL PREVIEW (<0.1s) - Never blocks user navigation
            const localBlobUrl = URL.createObjectURL(file);
            if (audioFileName) audioFileName.textContent = file.name;
            if (audioFileMeta) audioFileMeta.textContent = `File: ${(file.size / 1048576).toFixed(1)} MB • Loading duration...`;
            if (audioPlayerElement) audioPlayerElement.src = localBlobUrl;

            // Measure duration immediately in browser
            const audioTester = new Audio();
            audioTester.src = localBlobUrl;
            audioTester.onloadedmetadata = () => {
                const dur = audioTester.duration || 30;
                this.uploadedAudioDuration = dur;
                const mins = Math.floor(dur / 60);
                const secs = Math.round(dur % 60);
                if (audioFileMeta) audioFileMeta.textContent = `Duration: ${mins}:${String(secs).padStart(2, '0')} • ${(file.size / 1048576).toFixed(1)} MB`;
                syncDurationState(dur, 'audio-upload');
            };

            // Show audio player card immediately
            if (audioResultContainer) audioResultContainer.classList.remove('hidden');

            // Desktop app: the voiceover stays on this PC and is transcribed by the app itself
            // (any language, no upload). Only the website sends it to the server.
            if (window.electronAPI && typeof window.electronAPI.getPathForFile === 'function') {
                let localPath = '';
                try { localPath = window.electronAPI.getPathForFile(file) || ''; } catch (e) { localPath = ''; }
                if (localPath) {
                    window.customAudioFilePath = localPath;
                    this.uploadedAudioPath = localPath;
                    this.preSplitScenes = [];
                    if (audioTranscribingState) audioTranscribingState.classList.add('hidden');
                    Toast.success('Voiceover attached. It will be transcribed on this PC when the video starts.');
                    return;
                }
            }
            if (audioTranscribingState) audioTranscribingState.classList.remove('hidden');

            Toast.success('Voiceover audio attached! You can proceed to next steps immediately.');

            const authToken = Auth?.token || localStorage.getItem(window.AUTH_TOKEN_KEY || 'vidrush_token') || '';

            // 2a. INSTANT SERVER UPLOAD (<100ms, non-blocking). Saves the audio file to
            // disk immediately so video generation can be submitted RIGHT AWAY without
            // waiting for transcription. Transcription below runs purely in the background
            // to populate the editable script preview.
            const fastUploadData = new FormData();
            fastUploadData.append('audio', file);
            fetch(resolveUrl('api/upload_audio.php'), {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + authToken },
                body: fastUploadData
            }).then(r => r.json()).then(data => {
                if (data && data.success) {
                    this.uploadedAudioPath = data.audio_path;
                    this.uploadedAudioDuration = data.duration || this.uploadedAudioDuration || 30;
                }
            }).catch(() => {
                // If fast upload fails, transcription will still set the path below.
            });

            // 2b. BACKGROUND TRANSCRIBE VIA MULTI-ENGINE STT (<3-8s) - preview only
            const formData = new FormData();
            formData.append('audio', file);
            const langSelect = document.getElementById('language-select');
            if (langSelect && langSelect.value) {
                formData.append('language', langSelect.value);
            }
            
            this.audioUploadPromise = fetch(resolveUrl('api/transcribe_audio.php'), {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + authToken
                },
                body: formData
            }).then(r => r.json()).then(data => {
                if (data && data.success) {
                    if (!this.uploadedAudioPath) this.uploadedAudioPath = data.audio_path;
                    this.uploadedAudioDuration = data.duration || this.uploadedAudioDuration || 30;
                    this.preSplitScenes = data.scenes || [];
                    
                    if (audioTranscribedScript && data.script) {
                        audioTranscribedScript.value = data.script;
                    }
                    if (audioScriptCount) {
                        const words = data.word_count || (data.script ? data.script.trim().split(/\s+/).filter(Boolean).length : 0);
                        audioScriptCount.textContent = words + ' words';
                    }
                    if (audioEstScenes) {
                        const scenesCount = (data.scenes && data.scenes.length) ? data.scenes.length : Math.ceil((data.duration || 30) / 5);
                        audioEstScenes.textContent = scenesCount + ' scenes';
                    }
                    if (audioTranscribingState) {
                        audioTranscribingState.classList.add('hidden');
                    }
                    Toast.success(`Voiceover transcribed into script (${data.word_count || 0} words)!`);
                } else {
                    console.warn('Audio transcribe note:', data?.error);
                    // Fallback to simple upload if transcription fails
                    this.fallbackSimpleAudioUpload(file, authToken, audioTranscribingState);
                }
            }).catch(err => {
                console.warn('Audio transcribe error:', err);
                this.fallbackSimpleAudioUpload(file, authToken, audioTranscribingState);
            });
        };

        this.fallbackSimpleAudioUpload = (file, authToken, transcribingStateEl) => {
            const formData = new FormData();
            formData.append('audio', file);
            fetch(resolveUrl('api/upload_audio.php'), {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + authToken },
                body: formData
            }).then(r => r.json()).then(data => {
                if (data && data.success) {
                    this.uploadedAudioPath = data.audio_path;
                    this.uploadedAudioDuration = data.duration || this.uploadedAudioDuration || 30;
                }
                if (transcribingStateEl) transcribingStateEl.classList.add('hidden');
            }).catch(() => {
                if (transcribingStateEl) transcribingStateEl.classList.add('hidden');
            });
        };

        if (audioDropzone && audioFileInput) {
            audioDropzone.addEventListener('click', () => audioFileInput.click());
            audioFileInput.addEventListener('change', () => {
                if (audioFileInput.files && audioFileInput.files[0]) {
                    handleAudioUpload(audioFileInput.files[0]);
                }
            });
            audioDropzone.addEventListener('dragover', (e) => {
                e.preventDefault();
                audioDropzone.style.borderColor = 'var(--primary)';
                audioDropzone.style.background = 'rgba(190,255,0,0.06)';
            });
            audioDropzone.addEventListener('dragleave', () => {
                audioDropzone.style.borderColor = 'rgba(190,255,0,0.3)';
                audioDropzone.style.background = 'rgba(14,16,23,0.7)';
            });
            audioDropzone.addEventListener('drop', (e) => {
                e.preventDefault();
                audioDropzone.style.borderColor = 'rgba(190,255,0,0.3)';
                audioDropzone.style.background = 'rgba(14,16,23,0.7)';
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    handleAudioUpload(e.dataTransfer.files[0]);
                }
            });
        }

        if (audioTranscribedScript) {
            audioTranscribedScript.addEventListener('input', () => {
                const words = audioTranscribedScript.value.trim().split(/\s+/).filter(Boolean).length;
                if (audioScriptCount) audioScriptCount.textContent = words + ' words';
            });
        }

        // Target Duration synchronization across Step 1 & Step 2
        const syncDurationState = (seconds, source = '') => {
            let secs = Math.max(10, Math.min(3600, Math.round(seconds)));
            let mins = parseFloat((secs / 60).toFixed(2));
            if (secs % 30 === 0 && secs % 60 !== 0) mins = parseFloat((secs / 60).toFixed(1));
            else if (secs % 60 === 0) mins = secs / 60;

            const topicMinsInput = document.getElementById('topic-mins-input');
            const durationMinsInput = document.getElementById('duration-mins-input');
            const lengthSlider = document.getElementById('length-select');
            const durationDisplay = document.getElementById('duration-display');
            const recapDuration = document.getElementById('recap-duration');

            if (topicMinsInput && source !== 'topic-mins') {
                topicMinsInput.value = mins;
            }
            if (durationMinsInput && source !== 'duration-mins') {
                durationMinsInput.value = mins;
            }
            if (lengthSlider && source !== 'slider') {
                lengthSlider.value = secs;
            }
            if (durationDisplay) {
                durationDisplay.textContent = mins >= 60 ? `(${mins / 60} hrs / ${secs}s)` : `(${secs}s)`;
            }
            if (recapDuration) {
                if (mins >= 60) {
                    const hrs = mins / 60;
                    recapDuration.textContent = hrs % 1 === 0 ? `${hrs} hr${hrs === 1 ? '' : 's'} (${mins}m)` : `${hrs.toFixed(1)} hrs (${mins}m)`;
                } else if (mins >= 1) {
                    recapDuration.textContent = `${mins} min${mins === 1 ? '' : 's'}`;
                } else {
                    recapDuration.textContent = `${secs}s`;
                }
            }


            // Sync active chip state
            document.querySelectorAll('.btn-duration-chip').forEach(chip => {
                const chipSecs = parseInt(chip.dataset.secs || '0');
                if (chipSecs === secs) {
                    chip.classList.add('active');
                } else {
                    chip.classList.remove('active');
                }
            });
        };

        const topicMinsIn = document.getElementById('topic-mins-input');
        if (topicMinsIn) {
            topicMinsIn.addEventListener('input', () => {
                const val = parseFloat(topicMinsIn.value);
                if (!isNaN(val) && val > 0) {
                    syncDurationState(val * 60, 'topic-mins');
                }
            });
        }

        const durationMinsIn = document.getElementById('duration-mins-input');
        if (durationMinsIn) {
            durationMinsIn.addEventListener('input', () => {
                const val = parseFloat(durationMinsIn.value);
                if (!isNaN(val) && val > 0) {
                    syncDurationState(val * 60, 'duration-mins');
                }
            });
        }

        const lengthSliderEl = document.getElementById('length-select');
        if (lengthSliderEl) {
            lengthSliderEl.addEventListener('input', () => {
                syncDurationState(parseInt(lengthSliderEl.value || 60), 'slider');
            });
        }

        document.querySelectorAll('.btn-duration-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                const secs = parseInt(chip.dataset.secs || '60');
                syncDurationState(secs, 'chip');
            });
        });

        // Initialize duration state
        syncDurationState(60);

        // Script input: Auto-detect pasted JSON
        if (scriptArea) {
            const checkAndAutoDetectJson = (text) => {
                const trimmed = (text || '').trim();
                if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('```')) {
                    try {
                        const result = this.parseJsonPayload(trimmed);
                        if (result && result.scenes && result.scenes.length > 0) {
                            setMode('json');
                            const jsonIn = document.getElementById('json-input');
                            if (jsonIn) {
                                jsonIn.value = trimmed;
                                jsonIn.dispatchEvent(new Event('input'));
                            }
                            Toast.success(`✨ Detected JSON format! Loaded ${result.scenes.length} scenes.`);
                            return true;
                        }
                    } catch (e) {
                        // Not valid JSON yet, keep in script mode
                    }
                }
                return false;
            };

            scriptArea.addEventListener('paste', (e) => {
                const pasted = (e.clipboardData || window.clipboardData)?.getData('text');
                if (pasted && checkAndAutoDetectJson(pasted)) {
                    e.preventDefault();
                }
            });

            scriptArea.addEventListener('blur', () => {
                checkAndAutoDetectJson(scriptArea.value);
            });
        }

        // JSON Mode: char count + bulletproof validation (matching extension)
        const jsonInput = document.getElementById('json-input');
        const jsonCount = document.getElementById('json-count');
        if (jsonInput && jsonCount) {
            const validateJsonInput = () => {
                const text = jsonInput.value.trim();
                jsonCount.textContent = text.length + ' characters';
                const statusEl = document.getElementById('json-validation-status');
                if (!statusEl) return;
                if (!text) {
                    statusEl.textContent = 'Empty';
                    statusEl.style.color = 'var(--text-muted)';
                    return;
                }
                try {
                    const result = this.parseJsonPayload(text);
                    if (!result || !result.scenes || result.scenes.length === 0) {
                        statusEl.textContent = '❌ Missing or empty "scenes" array';
                        statusEl.style.color = '#ef4444';
                        return;
                    }
                    for (let i = 0; i < result.scenes.length; i++) {
                        const s = result.scenes[i];
                        if (s.scene_number === undefined) {
                            statusEl.textContent = `❌ Scene ${i + 1} missing "scene_number"`;
                            statusEl.style.color = '#ef4444';
                            return;
                        }
                        if (s.narration === undefined || s.narration === '') {
                            statusEl.textContent = `❌ Scene ${i + 1} missing "narration"`;
                            statusEl.style.color = '#ef4444';
                            return;
                        }
                    }
                    statusEl.textContent = `✅ Valid JSON (${result.scenes.length} scenes)`;
                    statusEl.style.color = '#22c55e';
                } catch (err) {
                    statusEl.textContent = '❌ ' + (err.message.length > 45 ? 'Invalid JSON syntax' : err.message);
                    statusEl.style.color = '#ef4444';
                }
            };

            jsonInput.addEventListener('input', validateJsonInput);
            jsonInput.addEventListener('paste', () => setTimeout(validateJsonInput, 50));
        }

        // JSON Mode: Flexible Duration Controller (Max 1 Hour)
        const jsonMinsIn = document.getElementById('json-mins-input');
        const jsonEstimateText = document.getElementById('json-duration-estimate-text');

        const syncJsonDuration = (valMins, source = '') => {
            let mins = parseFloat(valMins);
            if (isNaN(mins) || mins <= 0) mins = 1;
            mins = Math.max(0.25, Math.min(60, mins)); // Max 60 mins (1 Hour)
            const secs = Math.round(mins * 60);

            if (jsonMinsIn && source !== 'input') {
                jsonMinsIn.value = mins;
            }

            if (jsonEstimateText) {
                const words = Math.round(mins * (window.wordsPerMin || 150));
                const minScenes = Math.max(4, Math.round(mins * 8));
                const maxScenes = Math.max(6, Math.round(mins * 15));
                const timeLabel = mins >= 60 ? '1 Hour (Max)' : (mins >= 1 ? `${mins} Min${mins === 1 ? '' : 's'}` : `${secs}s`);
                jsonEstimateText.textContent = `~${words.toLocaleString()} words total • ~${minScenes}-${maxScenes} short scenes (${timeLabel})`;
            }

            // Sync active state in JSON duration chips
            const jsonChips = document.getElementById('json-duration-chips');
            if (jsonChips) {
                jsonChips.querySelectorAll('.btn-duration-chip').forEach(chip => {
                    const chipMins = parseFloat(chip.dataset.mins || '0');
                    const chipSecs = parseInt(chip.dataset.secs || '0');
                    if (chipMins === mins || chipSecs === secs) {
                        chip.classList.add('active');
                    } else {
                        chip.classList.remove('active');
                    }
                });
            }
        };

        if (jsonMinsIn) {
            jsonMinsIn.addEventListener('input', () => {
                const val = parseFloat(jsonMinsIn.value);
                if (!isNaN(val) && val > 0) {
                    if (val > 60) {
                        jsonMinsIn.value = 60;
                        Toast.warning('Maximum duration is 1 hour (60 minutes).');
                    }
                    syncJsonDuration(Math.min(60, val), 'input');
                }
            });
        }

        const jsonChipsRow = document.getElementById('json-duration-chips');
        if (jsonChipsRow) {
            jsonChipsRow.querySelectorAll('.btn-duration-chip').forEach(chip => {
                chip.addEventListener('click', () => {
                    const mins = parseFloat(chip.dataset.mins || '1');
                    syncJsonDuration(mins, 'chip');
                });
            });
        }

        // Initialize JSON duration to 1 minute
        syncJsonDuration(1);

        // Copy LLM Prompt button
        const copyLlmPromptBtn = document.getElementById('copy-llm-prompt-btn');
        if (copyLlmPromptBtn) {
            copyLlmPromptBtn.addEventListener('click', () => {
                const titleInput = document.getElementById('json-title-input');
                const topic = (titleInput?.value || '').trim();
                if (!topic) {
                    Toast.error('Please enter a video title or topic first.');
                    titleInput?.focus();
                    return;
                }

                // 1. Flexible Duration (Max 1 Hour)
                let mins = parseFloat(document.getElementById('json-mins-input')?.value || '1');
                if (isNaN(mins) || mins <= 0) mins = 1;
                mins = Math.min(60, Math.max(0.25, mins)); // strictly capped at 1 hour (60 mins)
                const durationSecs = Math.round(mins * 60);

                let durationText = '';
                let wordCountEst = Math.round(mins * (window.wordsPerMin || 150));
                let sceneCountEst = `${Math.max(4, Math.round(mins * 8))} to ${Math.max(6, Math.round(mins * 15))}`;

                if (mins < 1) {
                    durationText = `${durationSecs}-second`;
                } else if (mins === 1) {
                    durationText = `1-minute (${durationSecs} seconds)`;
                } else if (mins === 60) {
                    durationText = `60-minute / 1-hour (${durationSecs} seconds, feature-length)`;
                } else {
                    durationText = `${mins}-minute (${durationSecs} seconds)`;
                }

                // 2. Custom Prompt Suffix
                const customPromptVal = document.getElementById('json-custom-prompt')?.value?.trim() || '';

                // 3. Image Source
                const jsonImageSourceSel = document.getElementById('json-image-source');
                const imageSource = jsonImageSourceSel?.value || 'web';
                const isVideos = imageSource === 'videos' || imageSource === 'video';

                const searchTermsRule = isVideos
                    ? `An array with exactly 1 search query in ENGLISH (2 to 4 words) suitable for cinematic HD stock video footage clips (e.g. "diplomatic handshake meeting", "military soldiers defense", "flags waving slow motion", "city skyline night", "business team discussion"). Focus on concrete actions, visual movements, and broad cinematic settings that exist in stock video libraries.${customPromptVal ? ` Style suffix: "${customPromptVal}".` : ''}`
                    : `An array with exactly 1 search query in ENGLISH (3 to 6 words) for real-world stock photography.

CRITICAL SEARCH TERM RULES (Applies to ANY video topic):
1. MANDATORY REAL ENTITY NAMES (NEVER USE GENERIC COLLECTIVE WORDS):
   - Whenever the narration refers to generic collective terms, pronouns, or unnamed groups (e.g. "both companies", "the two rivals", "the leaders", "all three nations", "the alliance", "the founder", "the product", "the team", "officials", "they", "them"), you MUST REPLACE those generic words in search_terms with the REAL named entities, brands, countries, or people from the video topic: "${topic}"!
   - ❌ BANNED (Generic): "both companies CEOs meeting" -> ✅ REQUIRED: "Apple Microsoft CEOs handshake"
   - ❌ BANNED (Generic): "three nations flags alliance" -> ✅ REQUIRED: "Saudi Arabia Pakistan Turkey flags"
   - ❌ BANNED (Generic): "modern electric car charging" -> ✅ REQUIRED: "Tesla Model S charging station"
   - ❌ BANNED (Generic): "ancient empire soldiers marching" -> ✅ REQUIRED: "Roman Legion soldiers marching battlefield"

2. TOPIC & ENTITY BINDING:
   - When a scene mentions a general noun or action (e.g. "agreement", "lawsuit", "processor", "rocket", "headquarters", "championship", "battle", "factory", "signing"), ALWAYS BIND IT with the specific subject/entity of "${topic}" so search engines fetch the exact on-topic images instead of generic stock photos!
   - Example (Business/Tech): "The CEO announced a breakthrough." -> "Nvidia CEO Jensen Huang Keynote"
   - Example (Geopolitics): "The treaty was officially signed." -> "${topic} signing ceremony document"
   - Example (Science/Space): "The rocket completed its orbital test." -> "SpaceX Starship orbital launch launchpad"

3. SENTENCE NOUN ANCHOR:
   - The query MUST include the specific noun, name, asset, or action from that exact scene sentence, bound to the video's subject entities.

4. STRICT SCENE-TO-SCENE UNIQUENESS:
   - Every single scene MUST have a completely distinct search query across the whole script. Scan your output before returning to ensure no two scenes share the same query.

5. ZERO GENERIC STOCK FILLER:
   - Absolutely NO generic placeholder terms like "people discussing", "room interior", "modern office", "handshake agreement", "signing ceremony" without the specific topic entities.
   - Length: 3 to 6 words, concrete, photographable in English.`;

                const fieldsDescription = `   - "scene_number": 1-based index (1, 2, 3, etc.).
   - "narration": the exact voiceover text for this scene (6-12 words).
   - "search_terms": ${searchTermsRule}
   - "highlight_words": An array of 2-4 key words or numbers that appear in the narration.`;

                const formatExample = `{\n  "scenes": [\n    {\n      "scene_number": 1,\n      "narration": "...",\n      "search_terms": ["..."],\n      "highlight_words": ["...", "..."]\n    }\n  ]\n}`;

                const prompt = `Write a comprehensive, engaging voice-over script for a ${durationText} video about: "${topic}".

Target Word Count: approximately ${wordCountEst.toLocaleString()} words total across ${sceneCountEst} scenes.
Split it directly into short scenes. Each scene = one visual idea.

RULES:
1. Split ONLY at natural subject or idea changes (not mid-sentence).
2. Each scene narration is SHORT: 6 to 12 words (max 15 words).
3. For each scene, generate:

${fieldsDescription}

IMPORTANT: Every search_term must be UNIQUE across ALL scenes. Scan your output before returning and replace any repeated search_term with a more scene-specific alternative.
DO NOT include a separate "script" field — the scenes' narrations together ARE the full script.
DO NOT include "duration" in each scene — the actual duration is determined automatically from the voiceover audio length.

Return ONLY a valid JSON object. No markdown, no conversational commentary.

Format:
${formatExample}`;

                const formattedTime = mins >= 60 ? '1 Hour' : (mins >= 1 ? `${mins} Min${mins === 1 ? '' : 's'}` : `${durationSecs}s`);
                navigator.clipboard.writeText(prompt)
                    .then(() => {
                        Toast.success(`📋 Copied Master LLM Prompt for "${topic}" (${formattedTime})! Paste it in ChatGPT, Claude, or Gemini.`);
                    })
                    .catch(() => {
                        // Fallback copy mechanism
                        const ta = document.createElement('textarea');
                        ta.value = prompt;
                        document.body.appendChild(ta);
                        ta.select();
                        Toast.success(`📋 Copied Master LLM Prompt for "${topic}" (${formattedTime})!`);
                    });
            });
        }

        // Voice Speed slider
        const voiceSpeedSelect = document.getElementById('voice-speed-select');
        const voiceSpeedLabel = document.getElementById('voice-speed-label');
        if (voiceSpeedSelect && voiceSpeedLabel) {
            voiceSpeedSelect.addEventListener('input', () => {
                voiceSpeedLabel.textContent = Number(voiceSpeedSelect.value).toFixed(2) + 'x';
            });
        }

        // Logout
        document.querySelectorAll('[data-action="logout"]').forEach(el => {
            el.addEventListener('click', () => Auth.logout());
        });

        // Image Preset is kept hidden and automatic based on script context
        const imagePresetGroup = document.getElementById('image-preset-group');
        const imagePresetSelect = document.getElementById('image-preset-select');
        if (imagePresetGroup) {
            imagePresetGroup.classList.add('hidden');
            imagePresetGroup.style.display = 'none';
        }

        // Visual Asset Source Cards Toggle
        const visualSourceCards = document.getElementById('visual-source-cards');
        const imgSourceInput = document.getElementById('image-source-select');
        if (visualSourceCards && imgSourceInput) {
            // The desktop app can mix sources (data-multi): the hidden value is a comma list and the
            // scenes take turns between them. The website picks one.
            const multi = visualSourceCards.dataset.multi === '1';
            const buttons = [...visualSourceCards.querySelectorAll('.visual-source-btn')];
            const alias = (v) => (v === 'video' || v === 'stock_videos') ? 'videos' : (v === 'images' ? 'stock_images' : v);

            // ROUND 26: each source owns its own compact provider row, revealed only when ticked.
            const GROUPS = [
                { key: 'web', panel: 'web-source-providers', status: 'web-provider-status',
                  labels: { bing: 'Bing', google: 'Google Images' },
                  ids: { bing: 'web-provider-bing', google: 'web-provider-google' } },
                { key: 'stock_images', panel: 'stock-source-providers', status: 'stock-provider-status',
                  labels: { gvids: 'Google Vids', commons: 'Commons', nasa: 'NASA' },
                  ids: { gvids: 'stock-provider-gvids', commons: 'stock-provider-commons', nasa: 'stock-provider-nasa' } },
                { key: 'videos', panel: 'video-source-providers', status: 'video-provider-status',
                  labels: { gvids: 'Google Vids', commons: 'Commons', archive: 'Archive.org' },
                  ids: { gvids: 'video-provider-gvids', commons: 'video-provider-commons', archive: 'video-provider-archive' } }
            ];
            const FALLBACK = {
                web: { bing: true, google: true },
                stock_images: { gvids: true, commons: true, nasa: true },
                stock_videos: { gvids: true, commons: true, archive: true }
            };
            const groupPrefs = (prefs, key) => {
                const source = (prefs && prefs[key]) || {};
                const out = {};
                Object.keys(FALLBACK[key]).forEach((name) => {
                    out[name] = typeof source[name] === 'boolean' ? source[name] : FALLBACK[key][name];
                });
                return out;
            };
            const describeGroup = (group, prefs) => {
                const values = groupPrefs(prefs, group.key === 'videos' ? 'stock_videos' : group.key);
                const on = Object.keys(values).filter((name) => values[name]);
                if (!on.length) return group.key === 'web'
                    ? 'No web image provider selected. Turn one on above.'
                    : 'No provider selected. Turn one on above.';
                if (on.length === Object.keys(values).length) {
                    const names = Object.keys(values).map((k) => group.labels[k]);
                    return group.key === 'web' && names.length === 2
                        ? names[0] + ' and ' + names[1] + ' are both on.'
                        : names.join(', ') + ' all on.';
                }
                return on.map((k) => group.labels[k]).join(', ') + ' on.';
            };
            const readPrefs = () => {
                const web = {}, stock_images = {}, stock_videos = {};
                GROUPS.forEach((group) => {
                    const dest = group.key === 'videos' ? stock_videos : (group.key === 'web' ? web : stock_images);
                    Object.keys(group.ids).forEach((name) => {
                        const input = document.getElementById(group.ids[name]);
                        dest[name] = !!(input && input.checked);
                    });
                });
                return { ok: true, bing: web.bing, google: web.google, web, stock_images, stock_videos };
            };
            const paintProviders = (prefs) => {
                GROUPS.forEach((group) => {
                    const values = groupPrefs(prefs, group.key === 'videos' ? 'stock_videos' : group.key);
                    Object.keys(group.ids).forEach((name) => {
                        const input = document.getElementById(group.ids[name]);
                        if (!input) return;
                        input.checked = values[name];
                        const chip = input.closest('.wz-provider-chip');
                        if (chip) chip.classList.toggle('is-on', values[name]);
                    });
                    const status = document.getElementById(group.status);
                    if (status) status.textContent = describeGroup(group, prefs);
                });
                window.__paintVisualProviders = paintProviders;
            };
            window.__paintVisualProviders = paintProviders;

            const paint = () => {
                const chosen = imgSourceInput.value.split(',').map(v => alias(v.trim()));
                buttons.forEach(b => {
                    const isMatch = chosen.includes(alias(b.dataset.source || 'web'));
                    b.classList.toggle('active', isMatch);
                    b.style.borderColor = isMatch ? 'var(--primary)' : 'rgba(255,255,255,0.08)';
                    b.style.background = isMatch ? 'rgba(190,255,0,0.05)' : 'rgba(255,255,255,0.02)';
                    b.style.boxShadow = isMatch ? '0 0 14px rgba(190,255,0,0.12)' : 'none';
                    const check = b.querySelector('.source-check-badge');
                    if (check) { check.classList.remove('hidden'); check.style.display = isMatch ? 'flex' : 'none'; }
                });
                GROUPS.forEach((group) => {
                    const panel = document.getElementById(group.panel);
                    if (panel) panel.hidden = !chosen.includes(group.key);
                });
                const note = document.getElementById('visual-source-note');
                if (note && multi) {
                    const n = chosen.filter(Boolean).length;
                    note.textContent = n > 1
                        ? `${n} sources picked: scenes take turns between them, and a scene that finds nothing tries the others.`
                        : 'Pick one or more sources. With several, scenes take turns between them.';
                }
                imgSourceInput.dispatchEvent(new Event('change'));
            };
            /** Set the source(s) from code (saved presets); unknown values are ignored */
            this.setImageSources = (value) => {
                const wanted = String(value || '').split(',').map(v => alias(v.trim())).filter(Boolean);
                const valid = buttons.map(b => b.dataset.source).filter(s => wanted.includes(alias(s)));
                if (!valid.length) return;
                imgSourceInput.value = multi ? valid.join(',') : valid[0];
                paint();
            };
            buttons.forEach(btn => {
                btn.addEventListener('click', () => {
                    const src = btn.dataset.source || 'web';
                    if (!multi) {
                        imgSourceInput.value = src;
                    } else {
                        const current = imgSourceInput.value.split(',').map(v => v.trim()).filter(Boolean);
                        const on = current.map(alias).includes(alias(src));
                        // At least one source stays picked
                        if (on && current.length === 1) return;
                        const next = on ? current.filter(v => alias(v) !== alias(src)) : [...current, src];
                        imgSourceInput.value = buttons.map(b => b.dataset.source).filter(s => next.map(alias).includes(alias(s))).join(',');
                    }
                    paint();
                });
            });

            // Every nested provider chip persists the whole preference set at once.
            GROUPS.forEach((group) => {
                Object.keys(group.ids).forEach((name) => {
                    const input = document.getElementById(group.ids[name]);
                    if (!input) return;
                    input.addEventListener('change', async () => {
                        const prefs = readPrefs();
                        paintProviders(prefs);
                        if (!window.electronAPI || typeof window.electronAPI.visualProviderPrefsSave !== 'function') return;
                        try {
                            const saved = await window.electronAPI.visualProviderPrefsSave(prefs);
                            if (saved && saved.ok !== false) paintProviders(saved);
                        } catch (e) {
                            const status = document.getElementById(group.status);
                            if (status) status.textContent = 'Could not save provider choice. ' + ((e && e.message) || e);
                        }
                    });
                });
            });
            paint();
            if (window.electronAPI && typeof window.electronAPI.visualProviderPrefsGet === 'function') {
                window.electronAPI.visualProviderPrefsGet().then((prefs) => {
                    if (prefs && prefs.ok !== false) paintProviders(prefs);
                }).catch(() => {
                    GROUPS.forEach((group) => {
                        const status = document.getElementById(group.status);
                        if (status) status.textContent = 'Provider settings unavailable.';
                    });
                });
            }
        }

        // Mobile sidebar toggle
        const menuBtn = document.getElementById('menu-toggle');
        const sidebar = document.getElementById('sidebar');
        if (menuBtn && sidebar) {
            menuBtn.addEventListener('click', () => sidebar.classList.toggle('open'));
        }

        // Advanced settings toggle
        const advBtn = document.getElementById('toggle-advanced-btn');
        const advContainer = document.getElementById('advanced-settings-container');
        if (advBtn && advContainer) {
            advBtn.addEventListener('click', () => {
                if (advContainer.style.display === 'none') {
                    advContainer.style.display = 'block';
                    advBtn.innerHTML = '<i data-lucide="settings" class="icon-sm"></i> Hide Advanced Settings';
                } else {
                    advContainer.style.display = 'none';
                    advBtn.innerHTML = '<i data-lucide="settings" class="icon-sm"></i> Show Advanced Settings';
                }
                if (window.lucide) window.lucide.createIcons();
            });
        }
    },

    buildAnimPicker() {
        const grid = document.getElementById('anim-picker');
        const hidden = document.getElementById('animation-select');
        if (!grid || !hidden) return;

        // Every card plays its camera move on the same sample photo, like the final video.
        // The shared registry is the single source of truth; the literal array is a
        // fallback for harnesses that do not load motion-profiles.js.
        const registry = window.MotionProfiles;
        const MOTIONS = (registry && Array.isArray(registry.MOTIONS) && registry.MOTIONS.length)
            ? registry.MOTIONS
            : [
            { value: 'random', label: 'Auto Mix', icon: 'shuffle', hint: 'A different cinematic move on every scene' },
            { value: 'zoom_in', label: 'Zoom In', icon: 'zoom-in', hint: 'Slow push into the picture' },
            { value: 'zoom_out', label: 'Zoom Out', icon: 'zoom-out', hint: 'Slow pull back to reveal the picture' },
            { value: 'pan_right', label: 'Pan Right', icon: 'arrow-right', hint: 'Camera glides to the right' },
            { value: 'pan_left', label: 'Pan Left', icon: 'arrow-left', hint: 'Camera glides to the left' },
            { value: 'pan_up', label: 'Pan Up', icon: 'arrow-up', hint: 'Camera tilts upward' },
            { value: 'pan_down', label: 'Pan Down', icon: 'arrow-down', hint: 'Camera tilts downward' },
            { value: 'dynamic_pan', label: 'Diagonal', icon: 'move-up-right', hint: 'Zoom while moving diagonally' },
            { value: 'camera_push', label: 'Push In', icon: 'scan', hint: 'Steady, subtle dolly push' },
            { value: 'punch_in', label: 'Punch In', icon: 'maximize-2', hint: 'Quick zoom on the scene start' },
            { value: 'crash_zoom', label: 'Crash Zoom', icon: 'zap', hint: 'Fast dramatic zoom' },
            { value: 'whip_pan', label: 'Whip Pan', icon: 'wind', hint: 'Fast swipe into the shot' },
            { value: 'drift', label: 'Drift', icon: 'waves', hint: 'Gentle floating movement' },
            { value: 'shake', label: 'Handheld', icon: 'vibrate', hint: 'Natural handheld camera shake' },
            { value: 'pulse', label: 'Pulse', icon: 'activity', hint: 'Rhythmic zoom in and out' },
            { value: 'rotation_spin', label: 'Sway', icon: 'rotate-cw', hint: 'Soft rotating sway' },
            { value: 'glitch', label: 'Glitch', icon: 'sparkles', hint: 'Zoom with quick glitch jumps' },
            { value: 'none', label: 'Static', icon: 'square', hint: 'No camera movement' }
        ];
        const sample = 'assets/img/motion-sample.svg';

        grid.className = 'mfx-grid';
        grid.removeAttribute('style');
        grid.innerHTML = MOTIONS.map(m => `
            <button type="button" class="mfx-card${m.value === 'random' ? ' is-selected' : ''}" data-val="${m.value}" title="${m.hint}">
                <span class="mfx-stage"><span class="mfx-img mfx-${m.value}" style="background-image:url('${sample}')"></span></span>
                <span class="mfx-foot"><i data-lucide="${m.icon}"></i><span>${m.label}</span></span>
                <span class="mfx-check"><i data-lucide="check"></i></span>
            </button>`).join('');

        const sync = () => {
            const sel = Array.from(grid.querySelectorAll('.mfx-card.is-selected')).map(c => c.dataset.val);
            hidden.value = (sel.length === 1 && sel[0] === 'random') ? 'random' : sel.join(',');
            if (window.Dashboard && typeof window.Dashboard.syncMotionNote === 'function') {
                window.Dashboard.syncMotionNote();
            }
        };

        grid.querySelectorAll('.mfx-card').forEach(card => {
            card.addEventListener('click', () => {
                const v = card.dataset.val;
                const auto = grid.querySelector('.mfx-card[data-val="random"]');
                if (v === 'random') {
                    grid.querySelectorAll('.mfx-card').forEach(c => c.classList.remove('is-selected'));
                    card.classList.add('is-selected');
                } else {
                    auto.classList.remove('is-selected');
                    card.classList.toggle('is-selected');
                    if (!grid.querySelector('.mfx-card.is-selected')) auto.classList.add('is-selected');
                }
                sync();
            });
        });
        sync();
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    /** Re-apply the camera-motion note from the current policy and selection. */
    syncMotionNote() {
        const note = document.getElementById('motion-selection-note');
        if (!note) return '';
        const toggle = document.getElementById('shot-templates-enabled');
        const templatesOn = !!(toggle && toggle.checked);
        const registry = window.MotionProfiles;
        const policy = registry && typeof registry.policy === 'function'
            ? registry.policy({
                shot_templates_enabled: templatesOn,
                ai_motion_enabled: !!(document.getElementById('ai-motion-enabled')?.checked)
            })
            : null;
        const managed = policy ? policy.templateEnabled : templatesOn;
        let text;
        if (managed) {
            text = 'Managed by shot templates — each scene gets its own move';
        } else {
            const grid = document.getElementById('anim-picker');
            const hidden = document.getElementById('animation-select');
            const sel = grid ? Array.from(grid.querySelectorAll('.mfx-card.is-selected')).map(c => c.dataset.val) : [];
            const value = hidden ? hidden.value : (sel.length === 1 && sel[0] === 'random' ? 'random' : sel.join(','));
            text = value === 'random'
                ? 'Auto Mix: each scene gets a different move'
                : `${sel.length} selected · scenes cycle through them`;
        }
        note.textContent = text;
        return text;
    },

    buildCaptionAnimPicker() {
        const grid = document.getElementById('caption-anim-picker');
        const select = document.getElementById('caption-animation-select');
        if (!grid || !select) return;

        const CAP_ANIMS = [
            { value: '', label: 'Preset Default', hint: "Use the caption style's own animation" },
            { value: 'pop', label: 'Pop', hint: 'Each line pops in with a quick scale' },
            { value: 'bounce', label: 'Bounce', hint: 'Lines bounce in with overshoot' },
            { value: 'slide-up', label: 'Slide Up', hint: 'Lines slide up into place' },
            { value: 'fade', label: 'Fade', hint: 'Lines fade in softly' },
            { value: 'none', label: 'Static', hint: 'No entry animation' }
        ];

        grid.className = 'crv-grid';
        grid.removeAttribute('style');
        grid.innerHTML = CAP_ANIMS.map(a => `
            <button type="button" class="crv-card${select.value === a.value ? ' is-selected' : ''}" data-val="${a.value}" title="${a.hint}">
                <span class="crv-stage"><span class="crv-line crv-${a.value || 'default'}">Your <b>caption</b> here</span></span>
                <span class="crv-label">${a.label}</span>
                <span class="mfx-check"><i data-lucide="check"></i></span>
            </button>`).join('');

        grid.querySelectorAll('.crv-card').forEach(card => {
            card.addEventListener('click', () => {
                grid.querySelectorAll('.crv-card').forEach(c => c.classList.remove('is-selected'));
                card.classList.add('is-selected');
                select.value = card.dataset.val;
                select.dispatchEvent(new Event('change'));
            });
        });
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    // Caption fonts shared with the renderer ("Family:weight", same list as the desktop engine)
    CAPTION_FONTS: [
        { value: '', label: 'Preset font', family: '', weight: 400 },
        { value: 'Montserrat:900', label: 'Montserrat Black', family: 'Montserrat', weight: 900 },
        { value: 'Poppins:800', label: 'Poppins ExtraBold', family: 'Poppins', weight: 800 },
        { value: 'Anton:400', label: 'Anton', family: 'Anton', weight: 400 },
        { value: 'Bebas Neue:400', label: 'Bebas Neue', family: 'Bebas Neue', weight: 400 },
        { value: 'Oswald:700', label: 'Oswald Bold', family: 'Oswald', weight: 700 },
        { value: 'Inter:900', label: 'Inter Black', family: 'Inter', weight: 900 },
        { value: 'Kanit:800', label: 'Kanit ExtraBold', family: 'Kanit', weight: 800 },
        { value: 'Rubik:900', label: 'Rubik Black', family: 'Rubik', weight: 900 },
        { value: 'Barlow Condensed:800', label: 'Barlow Condensed', family: 'Barlow Condensed', weight: 800 },
        { value: 'Bangers:400', label: 'Bangers', family: 'Bangers', weight: 400 },
        { value: 'Luckiest Guy:400', label: 'Luckiest Guy', family: 'Luckiest Guy', weight: 400 },
        { value: 'Lilita One:400', label: 'Lilita One', family: 'Lilita One', weight: 400 },
        { value: 'Permanent Marker:400', label: 'Permanent Marker', family: 'Permanent Marker', weight: 400 },
        { value: 'Righteous:400', label: 'Righteous', family: 'Righteous', weight: 400 },
        { value: 'Russo One:400', label: 'Russo One', family: 'Russo One', weight: 400 },
        { value: 'Archivo Black:400', label: 'Archivo Black', family: 'Archivo Black', weight: 400 },
        { value: 'Playfair Display:900', label: 'Playfair Display', family: 'Playfair Display', weight: 900 },
        { value: 'Impact:400', label: 'Impact', family: 'Impact', weight: 400 }
    ],

    buildCaptionFontPicker() {
        const host = document.getElementById('caption-font-picker');
        const input = document.getElementById('caption-font-select');
        if (!host || !input) return;
        const fonts = this.CAPTION_FONTS;
        const fontCss = (f) => f.family ? `font-family:'${f.family}',sans-serif; font-weight:${f.weight};` : '';

        host.className = 'cfp';
        host.innerHTML = `
            <button type="button" class="cfp-trigger" aria-haspopup="listbox">
                <span class="cfp-current"></span>
                <i data-lucide="chevron-down" class="cfp-caret"></i>
            </button>
            <div class="cfp-panel" role="listbox">
                ${fonts.map(f => `
                    <button type="button" class="cfp-option" data-val="${f.value}" role="option">
                        <span class="cfp-name" style="${fontCss(f)}">${f.label}</span>
                        <span class="cfp-sample" style="${fontCss(f)}">${f.family ? 'VIRAL CAPTION' : 'Uses the style’s font'}</span>
                    </button>`).join('')}
            </div>`;

        const trigger = host.querySelector('.cfp-trigger');
        const panel = host.querySelector('.cfp-panel');
        const render = () => {
            const f = fonts.find(x => x.value === input.value) || fonts[0];
            host.querySelector('.cfp-current').innerHTML = `<span style="${fontCss(f)}">${f.label}</span>`;
            panel.querySelectorAll('.cfp-option').forEach(o => o.classList.toggle('is-selected', o.dataset.val === input.value));
        };
        // The list opens on top of the page (moved to <body>, fixed to the trigger), so panels with
        // scrolling or clipped overflow never hide it; it opens upward when there is no room below
        const isOpen = () => host.classList.contains('open');
        const place = () => {
            if (!trigger.offsetParent) return close();
            const r = trigger.getBoundingClientRect();
            const vw = window.innerWidth, vh = window.innerHeight, gap = 6, margin = 8;
            const below = vh - r.bottom - gap - margin;
            const above = r.top - gap - margin;
            const up = below < 260 && above > below;
            const width = Math.min(Math.max(r.width, 300), vw - margin * 2);
            const left = Math.min(Math.max(margin, r.left), vw - width - margin);
            Object.assign(panel.style, {
                position: 'fixed', zIndex: '100000', display: 'grid', right: 'auto',
                left: left + 'px', width: width + 'px',
                maxHeight: Math.max(160, Math.min(360, up ? above : below)) + 'px',
                top: up ? 'auto' : (r.bottom + gap) + 'px',
                bottom: up ? (vh - r.top + gap) + 'px' : 'auto'
            });
        };
        const open = () => {
            if (panel.parentElement !== document.body) document.body.appendChild(panel);
            host.classList.add('open');
            place();
            panel.querySelector('.cfp-option.is-selected')?.scrollIntoView({ block: 'nearest' });
        };
        function close() {
            host.classList.remove('open');
            panel.style.display = 'none';
            if (panel.parentElement !== host) host.appendChild(panel);
        }
        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            if (isOpen()) close(); else open();
        });
        panel.querySelectorAll('.cfp-option').forEach(o => {
            o.addEventListener('click', (e) => {
                e.stopPropagation();
                input.value = o.dataset.val;
                close();
                render();
                const template = document.getElementById('template-select');
                if (template) this.updateCaptionPreview(template.value);
            });
        });
        document.addEventListener('click', (e) => {
            if (isOpen() && !host.contains(e.target) && !panel.contains(e.target)) close();
        });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) close(); });
        window.addEventListener('resize', () => { if (isOpen()) place(); });
        window.addEventListener('scroll', (e) => { if (isOpen() && !panel.contains(e.target)) place(); }, true);
        render();
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    setupSpeedPresets() {
        const slider = document.getElementById('voice-speed-select');
        const label = document.getElementById('voice-speed-label');
        const host = document.getElementById('voice-speed-presets');
        if (!slider || !host) return;
        const PRESETS = [0.8, 0.9, 1, 1.1, 1.25, 1.5];
        host.innerHTML = PRESETS.map(v => `<button type="button" data-speed="${v}">${v === 1 ? 'Normal' : v + 'x'}</button>`).join('');
        const mark = () => host.querySelectorAll('button').forEach(b => b.classList.toggle('is-active', Math.abs(parseFloat(b.dataset.speed) - parseFloat(slider.value)) < 0.001));
        host.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            slider.value = b.dataset.speed;
            if (label) label.textContent = Number(slider.value).toFixed(2) + 'x';
            mark();
        }));
        slider.addEventListener('input', mark);
        mark();
    },

    /** Best available estimate of the finished narration length, in minutes. */
    effectiveVideoMinutes() {
        const num = (id) => parseFloat(document.getElementById(id)?.value) || 0;
        const script = document.getElementById('script-input')?.value || '';
        const words = String(script).trim().split(/\s+/).filter(Boolean).length;
        let jsonMinutes = 0;
        try {
            const raw = document.getElementById('json-input')?.value;
            if (raw) {
                const parsed = JSON.parse(raw);
                const scenes = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.scenes) ? parsed.scenes : []);
                jsonMinutes = scenes.length * 0.4;
            }
        } catch (_) { /* malformed JSON is validated elsewhere */ }
        return Math.max(num('length-select'), num('topic-mins-input'), words / 150,
            jsonMinutes, (this.uploadedAudioDuration || 0) / 60);
    },

    /** ROUND 28: the compact pacing badge is a real, persistent on/off control. */
    setupLongFormPacing() {
        const STORAGE_KEY = 'vidpulse_long_form_pacing_enabled';
        const toggle = document.getElementById('long-form-pacing-enabled');
        const badge = document.getElementById('long-form-badge');
        if (!toggle) return;
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved === '0' || saved === 'false') toggle.checked = false;
            else if (saved === '1' || saved === 'true') toggle.checked = true;
        } catch (_) { /* storage is best-effort; the checkbox still works */ }
        const persist = () => {
            try { localStorage.setItem(STORAGE_KEY, toggle.checked ? '1' : '0'); } catch (_) {}
        };
        const summaryText = (show) => {
            if (show && toggle.checked) return '4/min after 25 min';
            const active = document.querySelector('#visual-pacing-chips .btn-pacing-chip.active');
            return String((active && (active.dataset.short || active.textContent)) || 'Whole sentence').trim();
        };
        const update = () => {
            const show = this.effectiveVideoMinutes() > 25;
            if (badge) {
                // Keep the "4 visuals per" textContent contract while giving the
                // toggle an unmistakable coloured On/off state.
                if (!badge.querySelector('.vm-pace-state')) {
                    badge.textContent = '4 visuals per ';
                    const stateChip = document.createElement('span');
                    stateChip.className = 'vm-pace-state';
                    badge.appendChild(stateChip);
                }
                badge.querySelector('.vm-pace-state').textContent = toggle.checked ? 'On' : 'off';
                badge.classList.toggle('is-inactive', !toggle.checked);
                badge.setAttribute('aria-pressed', toggle.checked ? 'true' : 'false');
                badge.setAttribute('aria-label', toggle.checked
                    ? 'Four visuals per minute after 25 minutes: on. Click to turn off.'
                    : 'Four visuals per minute after 25 minutes: off. Click to turn on.');
                badge.title = toggle.checked
                    ? (show
                        ? 'On for this video: after 25 minutes, scenes continue at four visuals per minute. Click to turn off.'
                        : 'On by default. Applies to videos over 25 minutes. Click to turn off.')
                    : 'Off. Click to turn four visuals per minute on for videos over 25 minutes.';
            }
            const summary = document.querySelector('[data-sum="pacing"]');
            if (summary) summary.textContent = summaryText(show);
        };
        if (badge && typeof badge.addEventListener === 'function') {
            badge.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                toggle.checked = !toggle.checked;
                persist();
                update();
            });
        }
        document.addEventListener('input', (e) => {
            if (e.target && ['script-input', 'json-input', 'topic-mins-input', 'length-select'].includes(e.target.id)) update();
        });
        document.addEventListener('change', (e) => {
            if (e.target === toggle) {
                persist();
                update();
            } else if (e.target && e.target.closest && e.target.closest('#visual-source-cards')) update();
        });
        const step3 = document.getElementById('wizard-step-3');
        if (step3) step3.addEventListener('change', update);
        this.updateLongFormPacing = update;
        update();
    },

    /** Create Video → Visuals & Motion: shot-template enable/disable + picker. */
    setupShotTemplates() {
        const api = window.ShotTemplateUI;
        const toggle = document.getElementById('shot-templates-enabled');
        const panel = document.getElementById('shot-template-panel');
        const openBtn = document.getElementById('stg-cv-open');
        const summary = document.getElementById('stg-cv-summary');
        const direction = document.getElementById('shot-direction-input');
        const source = document.getElementById('shot-direction-source');
        const favorites = document.getElementById('template-favorites-input');
        const step3 = document.getElementById('wizard-step-3');
        if (!toggle || !panel || !openBtn || !direction) return;

        const total = api && typeof api.count === 'function' ? api.count() : 0;
        const syncFavorites = () => {
            const bases = window.VPSourceTemplates && typeof window.VPSourceTemplates.getFavoriteBases === 'function'
                ? window.VPSourceTemplates.getFavoriteBases() : [];
            if (favorites) favorites.value = bases.join(',');
        };
        syncFavorites();
        // ROUND 65: mount the additive retention / sound picker on Create Video.
        const retentionHost = document.getElementById('retention-gallery');
        const retentionPick = document.getElementById('retention-template-pick');
        if (retentionHost && window.VPRetentionGallery && typeof window.VPRetentionGallery.mount === 'function') {
            window.VPRetentionGallery.mount(retentionHost, {
                onPick: (family, id) => {
                    if (retentionPick) retentionPick.value = family + ':' + id;
                    if (source) source.value = 'manual';
                    if (direction) {
                        direction.value = 'Retention ' + family + ': ' + id;
                        direction.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                    notify();
                }
            });
        }
        // ROUND 23: no manual selection. The engine resolves one template per category for each scene.
        if (source) source.value = '';
        if (direction.value) {
            direction.value = '';
            direction.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const notify = () => {
            if (step3) step3.dispatchEvent(new Event('change', { bubbles: true }));
            if (summary) summary.textContent = total
                ? total.toLocaleString() + ' templates · ' + (toggle.checked ? 'auto per scene' : 'off')
                : (toggle.checked ? 'Automatic per scene' : 'Off');
        };

        // Round 39: when templates are on they own per-scene motion, so the
        // manual picker is locked with a visible reason. The AI opt-in toggle
        // is a separate feature and stays usable. The hidden picker value is
        // never cleared, so turning templates back off restores the user's pick.
        const applyMotionPolicy = () => {
            const on = toggle.checked === true;
            const grid = document.getElementById('anim-picker');
            const group = document.getElementById('camera-motion-group');
            const managedNote = document.getElementById('motion-managed-note');
            if (grid) {
                grid.querySelectorAll('.mfx-card').forEach(card => {
                    card.disabled = on;
                    if (on) card.setAttribute('aria-disabled', 'true');
                    else card.removeAttribute('aria-disabled');
                });
            }
            if (group) group.classList.toggle('is-managed', on);
            if (managedNote) managedNote.hidden = !on;
            if (window.Dashboard && typeof window.Dashboard.syncMotionNote === 'function') {
                window.Dashboard.syncMotionNote();
            }
        };

        openBtn.addEventListener('click', () => {
            const opening = panel.hidden;
            panel.hidden = !opening;
            openBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
            if (opening && !panel.dataset.ready) {
                panel.dataset.ready = '1';
                const host = document.createElement('div');
                host.className = 'vp-source-gallery vp-source-gallery-create';
                host.setAttribute('data-vp-source-gallery', 'create');
                panel.innerHTML = '';
                panel.appendChild(host);
                if (window.VPSourceTemplates && typeof window.VPSourceTemplates.mount === 'function') {
                    window.VPSourceTemplates.mount(host, {
                        heading: 'Shot template library',
                        caption: 'Preview the exact videosprint catalogue. Pick a style here or leave Auto for per-scene selection.',
                        onFavorites: syncFavorites,
                        onPick: (category, id) => {
                            source.value = id ? 'manual' : '';
                            direction.value = id ? category + ': ' + id : '';
                            direction.dispatchEvent(new Event('input', { bubbles: true }));
                            notify();
                        }
                    });
                } else if (api) {
                    panel.innerHTML = api.renderGallery({
                        scope: 'create',
                        heading: 'Shot template library',
                        caption: 'Preview the catalogue. When enabled, each scene picks its own layouts, looks, motion and graphics automatically.',
                        mode: 'preview',
                        compact: true
                    });
                    if (typeof api.bind === 'function') api.bind(panel, { scope: 'create' });
                    if (typeof lucide !== 'undefined') lucide.createIcons();
                }
            }
        });

        toggle.addEventListener('change', () => {
            direction.value = '';
            direction.dispatchEvent(new Event('input', { bubbles: true }));
            applyMotionPolicy();
            notify();
        });

        applyMotionPolicy();
        notify();
    },

    setupRatioSelector() {
        const buttons = document.querySelectorAll('.aspect-ratio-selector .ratio-btn, .ratio-btn');
        buttons.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                const targetBtn = e.currentTarget || btn;
                buttons.forEach(b => b.classList.remove('active'));
                targetBtn.classList.add('active');
                this.selectedRatio = targetBtn.dataset.ratio || '16:9';
                const input = document.getElementById('selected-aspect-ratio-input');
                if (input) input.value = this.selectedRatio;
                const recapRatio = document.getElementById('recap-ratio');
                if (recapRatio) {
                    const ratioMap = { '16:9': '16:9 Landscape', '9:16': '9:16 Shorts', '1:1': '1:1 Square' };
                    recapRatio.textContent = ratioMap[this.selectedRatio] || this.selectedRatio;
                }
            });
        });
        const active = document.querySelector('.aspect-ratio-selector .ratio-btn.active, .ratio-btn.active');
        if (active && active.dataset.ratio) {
            this.selectedRatio = active.dataset.ratio;
            const input = document.getElementById('selected-aspect-ratio-input');
            if (input) input.value = this.selectedRatio;
        }
    },

    setupWizard() {
        // Next buttons
        document.querySelectorAll('.wizard-next-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const nextStep = parseInt(btn.dataset.nextStep, 10);
                // Next checks the step you are on; the stepper tabs and Back stay free to click
                this.goToWizardStep(nextStep, false);
            });
        });

        // Prev buttons
        document.querySelectorAll('.wizard-prev-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const prevStep = parseInt(btn.dataset.prevStep, 10);
                this.goToWizardStep(prevStep, true);
            });
        });

        // Stepper item direct clicks
        document.querySelectorAll('.wizard-step-item').forEach(item => {
            item.addEventListener('click', () => {
                const targetStep = parseInt(item.dataset.stepTarget, 10);
                this.goToWizardStep(targetStep, true);
            });
        });
    },

    /**
     * Quick video (default for new users): one page with script, format, voice and Generate.
     * "All settings" brings back the 4-step wizard. The choice is remembered.
     */
    // -------------------------------------------------------------------------
    // My channel style: voice, speed, format, pictures, motion and captions saved once,
    // then every new video (website and desktop app) starts with them
    // -------------------------------------------------------------------------
    async fetchChannelStyle() {
        try {
            const res = await apiGet('/api/preferences.php');
            this.presets = (res && res.presets) || [];
            this.defaultPreset = (res && res.default_preset) || '';
            return res && res.channel_style ? res.channel_style : null;
        } catch (e) {
            this.presets = [];
            return null;
        }
    },

    collectChannelStyle() {
        const val = (id) => document.getElementById(id)?.value || '';
        const activeRatio = document.querySelector('.ratio-btn.active')?.dataset?.ratio || this.selectedRatio || '16:9';
        return {
            aspect_ratio: activeRatio,
            image_source: val('image-source-select'),
            image_preset_id: val('image-preset-select'),
            image_duration: val('image-duration-select'),
            image_pacing: val('image-duration-select'),
            voice_id: val('voice-select'),
            voice_speed: val('voice-speed-select'),
            language: this.currentLocale || val('language-select'),
            animation_effect: val('animation-select'),
            caption_template: val('template-select'),
            caption_animation: val('caption-animation-select'),
            caption_font: val('caption-font-select'),
            bg_music_url: val('bg-music-url'),
            bg_music_title: val('bg-music-title'),
            bg_music_volume: val('bg-music-url') ? val('bg-music-volume') : '',
        };
    },

    // -------------------------------------------------------------------------
    // Presets: named sets of settings (voice, format, pictures, motion, captions, music).
    // The starred one is where every new video starts (website and desktop app).
    // -------------------------------------------------------------------------
    setupPresets() {
        const select = document.getElementById('preset-select');
        if (!select || select.dataset.ready) return;
        select.dataset.ready = '1';
        select.addEventListener('change', () => {
            const preset = (this.presets || []).find(p => p.name === select.value);
            if (preset) this.applyPreset(preset);
            this.renderPresets(select.value);
        });
        document.getElementById('preset-default-btn')?.addEventListener('click', () => this.togglePresetDefault());
        document.getElementById('preset-delete-btn')?.addEventListener('click', () => this.deletePreset());
    },

    renderPresets(selected) {
        const select = document.getElementById('preset-select');
        if (!select) return;
        const list = this.presets || [];
        const current = selected !== undefined ? selected : (this.activePreset || this.defaultPreset || '');
        select.innerHTML = '<option value="">' + (list.length ? 'No preset' : 'No presets yet') + '</option>' + list.map(p =>
            `<option value="${escapeHtml(p.name)}">${p.name === this.defaultPreset ? '★ ' : ''}${escapeHtml(p.name)}</option>`).join('');
        select.value = list.some(p => p.name === current) ? current : '';
        this.activePreset = select.value;
        const has = !!select.value;
        const star = document.getElementById('preset-default-btn');
        const del = document.getElementById('preset-delete-btn');
        if (star) {
            star.style.display = has ? '' : 'none';
            const isDefault = has && select.value === this.defaultPreset;
            star.classList.toggle('is-default', isDefault);
            star.title = isDefault ? 'New videos start with this preset (click to stop)' : 'Start every new video with this preset';
        }
        if (del) del.style.display = has ? '' : 'none';
        this.showChannelStyleStatus();
    },

    /** Put a preset into the form; the voice list reloads when the language changes */
    async applyPreset(preset) {
        const style = preset.style || {};
        this.preferredVoice = style.voice_id || this.preferredVoice;
        const lang = style.language || this.currentLocale;
        if (lang && lang !== this.currentLocale) {
            this.currentLocale = lang;
            const localeSelect = document.getElementById('language-select');
            if (localeSelect) localeSelect.value = lang;
            await this.loadVoiceOptions(lang);
        } else if (style.voice_id) {
            const voiceSelect = document.getElementById('voice-select');
            if (voiceSelect && [...voiceSelect.options].some(o => o.value === style.voice_id)) {
                voiceSelect.value = style.voice_id;
                voiceSelect.dispatchEvent(new Event('change'));
            } else {
                await this.loadVoiceOptions(this.currentLocale);
            }
        }
        this.applyChannelStyle(style);
        Toast.success(`Preset "${preset.name}" applied.`);
    },

    async savePresetRequest(body) {
        const res = await apiPost('/api/preferences.php', body);
        this.presets = res.presets || [];
        this.defaultPreset = res.default_preset || '';
        this.channelStyle = res.channel_style || null;
        return res;
    },

    async saveChannelStyle() {
        const ask = window.VideoLibrary && window.VideoLibrary.askText
            ? (t, l, v, c) => window.VideoLibrary.askText(t, l, v, c)
            : (t, l, v) => Promise.resolve(window.prompt(l, v));
        const name = (await ask('Save as preset', 'Preset name (saving with an existing name updates it)', this.activePreset || 'My preset', 'Save') || '').trim();
        if (!name) return;
        const btn = document.getElementById('channel-style-save');
        if (btn) btn.disabled = true;
        try {
            await this.savePresetRequest({ preset_save: { name, style: this.collectChannelStyle(), make_default: !this.defaultPreset } });
            this.renderPresets(name);
            Toast.success(this.defaultPreset === name
                ? `Preset "${name}" saved. New videos will start with it.`
                : `Preset "${name}" saved. Pick it from My presets any time.`);
        } catch (e) {
            Toast.error('Could not save the preset: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async togglePresetDefault() {
        const name = this.activePreset;
        if (!name) return;
        try {
            const res = await this.savePresetRequest({ preset_default: name === this.defaultPreset ? '' : name });
            this.renderPresets(name);
            Toast.success(res.message || 'Saved');
        } catch (e) {
            Toast.error(e.message);
        }
    },

    async deletePreset() {
        const name = this.activePreset;
        if (!name) return;
        const ok = window.VideoLibrary && window.VideoLibrary.confirmBox
            ? await window.VideoLibrary.confirmBox(`Delete the preset "${name}"? Your videos are not changed.`)
            : window.confirm(`Delete the preset "${name}"?`);
        if (!ok) return;
        try {
            await this.savePresetRequest({ preset_delete: name });
            this.renderPresets('');
            Toast.info(`Preset "${name}" deleted.`);
        } catch (e) {
            Toast.error(e.message);
        }
    },

    async resetChannelStyle() {
        if (this.activePreset) return this.deletePreset();
    },

    showChannelStyleStatus() {
        const bar = document.getElementById('channel-style-bar');
        const status = document.getElementById('channel-style-status');
        const active = this.activePreset;
        if (bar) bar.classList.toggle('is-saved', !!active);
        if (status) status.textContent = active
            ? `Using preset "${active}". Change anything and save with the same name to update it.`
            : 'Like these settings? Save them as a preset and pick it next time.';
    },

    /**
     * Put a saved style into the form. Voice and language are applied before the voice list loads
     * (preferredVoice / currentLocale); everything else once the pickers exist.
     */
    applyChannelStyle(style) {
        if (!style) return;
        const clickIf = (sel) => { const el = document.querySelector(sel); if (el) el.click(); return !!el; };
        const esc = (v) => (window.CSS && CSS.escape) ? CSS.escape(String(v)) : String(v).replace(/"/g, '\\"');

        if (style.aspect_ratio) clickIf(`.ratio-btn[data-ratio="${esc(style.aspect_ratio)}"]`);
        if (style.image_source) {
            if (this.setImageSources) this.setImageSources(style.image_source);
            else clickIf(`.visual-source-btn[data-source="${esc(style.image_source)}"]`);
        }
        const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== '') { el.value = v; el.dispatchEvent(new Event('change')); } };
        setVal('image-preset-select', style.image_preset_id);
        setVal('image-duration-select', style.image_duration);
        if (style.voice_speed) {
            const speed = document.getElementById('voice-speed-select');
            if (speed) { speed.value = style.voice_speed; speed.dispatchEvent(new Event('input')); }
        }
        if (style.caption_template) clickIf(`.caption-preset-card[data-preset-name="${esc(style.caption_template)}"]`);
        if (style.caption_animation !== undefined) clickIf(`.crv-card[data-val="${esc(style.caption_animation)}"]`);
        if (style.caption_font) clickIf(`.cfp-option[data-val="${esc(style.caption_font)}"]`);
        if (style.bg_music_url) {
            const vol = document.getElementById('bg-music-volume');
            if (vol && style.bg_music_volume) { vol.value = style.bg_music_volume; vol.dispatchEvent(new Event('input')); }
            this.setMusicTrack({ url: style.bg_music_url, title: style.bg_music_title || 'Saved music' });
        }

        // Camera motion: one or more moves
        const grid = document.getElementById('anim-picker');
        const hidden = document.getElementById('animation-select');
        if (style.animation_effect && grid && hidden) {
            const wanted = String(style.animation_effect).split(',').map(v => v.trim()).filter(Boolean);
            const cards = grid.querySelectorAll('.mfx-card');
            if (wanted.length && [...cards].some(c => wanted.includes(c.dataset.val))) {
                cards.forEach(c => c.classList.toggle('is-selected', wanted.includes(c.dataset.val)));
                hidden.value = style.animation_effect;
                const note = document.getElementById('motion-selection-note');
                if (note) note.textContent = hidden.value === 'random' ? 'Auto Mix: each scene gets a different move' : `${wanted.length} selected · scenes cycle through them`;
            }
        }
    },

    // -------------------------------------------------------------------------
    // Background music by mood (Pixabay, CC0 fallback): preview, pick, volume
    // -------------------------------------------------------------------------
    setupMusicPicker() {
        const moods = document.getElementById('bg-music-moods');
        if (!moods) return;
        moods.querySelectorAll('.music-mood').forEach(btn => {
            btn.addEventListener('click', () => {
                moods.querySelectorAll('.music-mood').forEach(b => b.classList.toggle('active', b === btn));
                if (!btn.dataset.mood) {
                    this.setMusicTrack(null);
                    document.getElementById('bg-music-list').innerHTML = '';
                    return;
                }
                this.loadMusicTracks(btn.dataset.mood);
            });
        });
        const vol = document.getElementById('bg-music-volume');
        vol?.addEventListener('input', () => {
            document.getElementById('bg-music-volume-label').textContent = Math.round(vol.value * 100) + '%';
            if (this.musicPreview) this.musicPreview.volume = Math.min(1, vol.value * 2.5);
        });
    },

    async loadMusicTracks(mood) {
        const list = document.getElementById('bg-music-list');
        if (!list) return;
        const token = (this.musicSearchToken || 0) + 1;
        this.musicSearchToken = token;
        list.innerHTML = '<div class="music-status">Finding ' + escapeHtml(mood) + ' music...</div>';
        try {
            const res = await apiGet('/api/music.php?action=search&mood=' + encodeURIComponent(mood));
            if (token !== this.musicSearchToken) return;
            const tracks = (res && res.tracks) || [];
            if (!tracks.length) {
                list.innerHTML = '<div class="music-status">No tracks found for this mood right now. Try another one.</div>';
                return;
            }
            this.musicTracks = tracks;
            const selectedUrl = document.getElementById('bg-music-url')?.value || '';
            const fmt = (s) => s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
            list.innerHTML = tracks.map((t, i) => `
                <div class="music-track${t.url === selectedUrl ? ' is-selected' : ''}" data-index="${i}">
                    <button type="button" class="mt-play" title="Listen"><i data-lucide="play" class="icon-xs"></i></button>
                    <div class="mt-info">
                        <div class="mt-title">${escapeHtml(t.title)}</div>
                        <div class="mt-meta">${[fmt(t.duration), t.artist, t.source].filter(Boolean).map(escapeHtml).join(' · ')}</div>
                    </div>
                    <button type="button" class="btn btn-ghost btn-sm mt-use">${t.url === selectedUrl ? 'Selected' : 'Use'}</button>
                </div>`).join('');
            list.querySelectorAll('.music-track').forEach(row => {
                const track = tracks[Number(row.dataset.index)];
                row.querySelector('.mt-play').addEventListener('click', () => this.toggleMusicPreview(track, row));
                row.querySelector('.mt-use').addEventListener('click', () => this.setMusicTrack(track));
            });
            if (typeof lucide !== 'undefined') lucide.createIcons();
        } catch (e) {
            if (token === this.musicSearchToken) list.innerHTML = '<div class="music-status">Could not load music: ' + escapeHtml(e.message) + '</div>';
        }
    },

    toggleMusicPreview(track, row) {
        const playing = this.musicPreview && this.musicPreview.dataset.url === track.url && !this.musicPreview.paused;
        if (this.musicPreview) this.musicPreview.pause();
        document.querySelectorAll('.music-track .mt-play').forEach(b => b.innerHTML = '<i data-lucide="play" class="icon-xs"></i>');
        if (!playing) {
            this.musicPreview = new Audio(track.url);
            this.musicPreview.dataset.url = track.url;
            this.musicPreview.volume = Math.min(1, (parseFloat(document.getElementById('bg-music-volume')?.value) || 0.15) * 2.5);
            this.musicPreview.play().catch(() => Toast.error('This track cannot be previewed right now.'));
            row.querySelector('.mt-play').innerHTML = '<i data-lucide="pause" class="icon-xs"></i>';
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    /** Pick a track (null = no music) */
    setMusicTrack(track) {
        document.getElementById('bg-music-url').value = track ? track.url : '';
        document.getElementById('bg-music-title').value = track ? track.title : '';
        document.getElementById('bg-music-current').textContent = track ? track.title : 'None';
        document.getElementById('bg-music-volume-row').style.display = track ? '' : 'none';
        document.querySelectorAll('.music-track').forEach(row => {
            const t = (this.musicTracks || [])[Number(row.dataset.index)];
            const on = !!(track && t && t.url === track.url);
            row.classList.toggle('is-selected', on);
            const use = row.querySelector('.mt-use');
            if (use) use.textContent = on ? 'Selected' : 'Use';
        });
        if (!track) {
            document.querySelectorAll('#bg-music-moods .music-mood').forEach(b => b.classList.toggle('active', !b.dataset.mood));
            if (this.musicPreview) this.musicPreview.pause();
        }
    },

    // -------------------------------------------------------------------------
    // First video guide: welcome card, sample script and a three-stop tour
    // -------------------------------------------------------------------------
    async setupFirstRun() {
        const card = document.getElementById('first-run-card');
        if (!card || card.dataset.ready) return;
        card.dataset.ready = '1';
        let done = false;
        try { done = localStorage.getItem('vp_first_run_done') === '1'; } catch (e) {}
        if (done) return;
        let hasVideos = (this.historyTotal || 0) > 0;
        if (!hasVideos && window.electronAPI && window.electronAPI.listJobs) {
            try { hasVideos = ((await window.electronAPI.listJobs()) || []).length > 0; } catch (e) {}
        }
        if (hasVideos) return this.finishFirstRun();

        card.style.display = '';
        document.getElementById('first-run-close')?.addEventListener('click', () => this.finishFirstRun());
        document.getElementById('first-run-sample')?.addEventListener('click', () => this.useSampleScript());
        document.getElementById('first-run-tour')?.addEventListener('click', () => this.startFirstRunTour());
        document.getElementById('generate-btn')?.addEventListener('click', () => this.finishFirstRun(), { once: true });
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    finishFirstRun() {
        try { localStorage.setItem('vp_first_run_done', '1'); } catch (e) {}
        const card = document.getElementById('first-run-card');
        if (card) card.style.display = 'none';
        this.endFirstRunTour();
    },

    useSampleScript() {
        document.getElementById('mode-script-btn')?.click();
        const area = document.getElementById('script-input');
        if (!area) return;
        area.value = 'Octopuses are some of the smartest animals in the ocean. They have three hearts and blue blood. ' +
            'Each of their eight arms can taste and touch on its own. They can change color in less than a second to hide from danger. ' +
            'Some even carry coconut shells to use as a portable home. Next time you see an octopus, remember that you are looking at one of the cleverest problem solvers in nature.';
        area.dispatchEvent(new Event('input', { bubbles: true }));
        area.scrollIntoView({ behavior: 'smooth', block: 'center' });
        Toast.success('Sample script added. Now pick a voice and press Generate Video.');
    },

    startFirstRunTour() {
        this.goToWizardStep(1);
        this.firstRunStops = [
            { el: document.getElementById('group-script-input'), title: '1. Your script', text: 'Paste what the voice should say. A few sentences make a short video, or press "Use a sample script".' },
            { el: document.getElementById('wizard-stepper'), title: '2. Voice, pictures, captions', text: 'Press Next to pick a voice, then how pictures, motion and captions look. The last step has the Generate Video button.' },
            { el: document.getElementById('preset-bar'), title: '3. Save it for next time', text: 'Happy with your settings? Save them as a preset at the end, then pick it here for your next video.' }
        ].filter(s => s.el && s.el.offsetParent !== null);
        this.firstRunIndex = 0;
        this.showFirstRunStop();
    },

    showFirstRunStop() {
        this.endFirstRunTour(true);
        const stop = (this.firstRunStops || [])[this.firstRunIndex];
        if (!stop) return this.endFirstRunTour();
        stop.el.classList.add('fr-spot');
        stop.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const last = this.firstRunIndex === this.firstRunStops.length - 1;
        const bubble = document.createElement('div');
        bubble.className = 'fr-bubble';
        bubble.id = 'fr-bubble';
        bubble.innerHTML = `<div class="frb-title">${escapeHtml(stop.title)}</div><div>${escapeHtml(stop.text)}</div>
            <div class="frb-foot"><span class="frb-count">${this.firstRunIndex + 1} of ${this.firstRunStops.length}</span>
            <span style="display:flex; gap:6px;"><button type="button" class="btn btn-ghost btn-sm" data-fr="skip">${last ? 'Close' : 'Skip'}</button>
            ${last ? '' : '<button type="button" class="btn btn-primary btn-sm" data-fr="next">Next</button>'}</span></div>`;
        document.body.appendChild(bubble);
        bubble.querySelector('[data-fr="skip"]').addEventListener('click', () => this.endFirstRunTour());
        bubble.querySelector('[data-fr="next"]')?.addEventListener('click', () => { this.firstRunIndex++; this.showFirstRunStop(); });
        const place = () => {
            if (!bubble.isConnected) return;
            const r = stop.el.getBoundingClientRect();
            const b = bubble.getBoundingClientRect();
            let top = r.bottom + 12;
            if (top + b.height > window.innerHeight - 8) top = Math.max(8, r.top - b.height - 12);
            const left = Math.min(Math.max(16, r.left), window.innerWidth - b.width - 16);
            bubble.style.top = (top + window.scrollY) + 'px';
            bubble.style.left = (left + window.scrollX) + 'px';
        };
        place();
        setTimeout(place, 450);   // after the smooth scroll
        this.firstRunPlace = place;
        window.addEventListener('resize', place);
    },

    endFirstRunTour(keepStops) {
        document.querySelectorAll('.fr-spot').forEach(el => el.classList.remove('fr-spot'));
        document.getElementById('fr-bubble')?.remove();
        if (this.firstRunPlace) window.removeEventListener('resize', this.firstRunPlace);
        if (!keepStops) this.firstRunStops = null;
    },

    /** Account settings arrived: redo the header and the estimates shown */
    refreshCreditRate() {
        this.updateUserUI();
        const script = document.getElementById('script-input');
        if (script && script.value.trim()) script.dispatchEvent(new Event('input'));
        const mins = document.getElementById('topic-mins-input');
        if (mins && mins.value) mins.dispatchEvent(new Event('input'));
    },

    /**
     * What a wizard step still needs before a video can be made.
     * Returns null when the step is complete, else { message, focusId }.
     */
    wizardStepProblem(step) {
        const val = (id) => (document.getElementById(id)?.value || '').trim();
        const mode = this.scriptType || 'topic';
        if (step === 1) {
            if (mode === 'topic' && !val('topic-input')) return { message: 'Please enter a video topic to continue.', focusId: 'topic-input' };
            if (mode === 'script' && !val('script-input')) return { message: 'Please paste your narration script to continue.', focusId: 'script-input' };
            if (mode === 'json') {
                const raw = val('json-input');
                if (!raw) return { message: 'Please paste your JSON scenes to continue.', focusId: 'json-input' };
                let parsed = null;
                try { parsed = this.parseJsonPayload(raw); } catch (e) { parsed = null; }
                if (!parsed || !Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
                    return { message: 'Your JSON needs a "scenes" list with at least one scene. Please check it and try again.', focusId: 'json-input' };
                }
            }
            if (mode === 'audio' && !this.selectedAudioFile && !this.uploadedAudioPath && !window.customAudioFilePath) {
                return { message: 'Please add your voiceover audio file to continue.', focusId: 'audio-dropzone' };
            }
            if (mode === 'avatar' && !(window.AvatarPicker && window.AvatarPicker.ownVideoPath)) {
                return { message: 'Please choose your avatar video to continue.', focusId: null };
            }
            return null;
        }
        if (step === 2) {
            // Your own voiceover / avatar video brings its own voice
            if (mode === 'audio' || mode === 'avatar') return null;
            const voiceSelect = document.getElementById('voice-select');
            // Voices that failed to load fall back to the default voice, so only a loaded list can be left unpicked
            if (voiceSelect && voiceSelect.options && voiceSelect.options.length > 0 && !voiceSelect.value) {
                return { message: 'Please choose a voice for your video.', focusId: 'voice-select' };
            }
            return null;
        }
        if (step === 3) {
            const source = document.getElementById('image-source-select');
            if (source && !String(source.value || '').trim()) return { message: 'Please choose where the pictures for your video come from.', focusId: null };
            return null;
        }
        return null;
    },

    /** Checks every step before Generate; jumps to the first unfinished one. Returns true when ready. */
    validateBeforeGenerate() {
        for (const step of [1, 2, 3]) {
            const problem = this.wizardStepProblem(step);
            if (problem) {
                if (this.currentWizardStep !== step) this.goToWizardStep(step, true);
                if (window.Toast) Toast.error(problem.message);
                if (problem.focusId) {
                    const el = document.getElementById(problem.focusId);
                    if (el && typeof el.focus === 'function') setTimeout(() => { try { el.focus(); } catch (e) {} }, 150);
                }
                return false;
            }
        }
        return true;
    },

    goToWizardStep(targetStep, allowBypass = false) {
        if (targetStep < 1 || targetStep > 4) return;

        // Own voiceover or avatar video: Step 2 (Voice & Audio) is skipped in both directions
        if ((this.scriptType === 'audio' || this.scriptType === 'avatar') && targetStep === 2) {
            const from = this.currentWizardStep || 1;
            targetStep = from < 2 ? 3 : (from === 3 ? 1 : 3);
        }

        // Next button: the step being left must be complete (stepper tabs and Back stay free)
        if (!allowBypass && targetStep > (this.currentWizardStep || 1)) {
            const problem = this.wizardStepProblem(this.currentWizardStep || 1);
            if (problem) {
                if (window.Toast) Toast.error(problem.message);
                if (problem.focusId) document.getElementById(problem.focusId)?.focus?.();
                return;
            }
        }

        this.currentWizardStep = targetStep;

        // Switch active step pane
        document.querySelectorAll('.wizard-step-pane').forEach(pane => {
            const stepNum = parseInt(pane.dataset.step, 10);
            if (stepNum === targetStep) {
                pane.classList.add('active');
            } else {
                pane.classList.remove('active');
            }
        });

        // Update stepper items: a step only shows the check mark when its inputs are filled in
        document.querySelectorAll('.wizard-step-item').forEach(item => {
            const stepNum = parseInt(item.dataset.stepTarget, 10);
            const badge = item.querySelector('.wizard-step-badge');
            let done = false;
            if (stepNum < targetStep) {
                try { done = !this.wizardStepProblem(stepNum); } catch (e) { done = false; }
            }

            if (stepNum === targetStep) {
                item.classList.add('active');
                item.classList.remove('completed');
                if (badge) badge.textContent = stepNum;
            } else if (done) {
                item.classList.remove('active');
                item.classList.add('completed');
                if (badge) badge.innerHTML = '✓';
            } else {
                item.classList.remove('active');
                item.classList.remove('completed');
                if (badge) badge.textContent = stepNum;
            }
        });

        // If moving to step 3, ensure pacing settings are synced
        if (targetStep === 3) {
            this.applyImagePacingSettings();
        }

        // If moving to step 4, update quick recap summary & re-render caption preview
        if (targetStep === 4) {
            this.updateWizardRecap();
            const templateSelect = document.getElementById('template-select');
            if (templateSelect) {
                this.updateCaptionPreview(templateSelect.value);
            }
        }

        if (typeof lucide !== 'undefined') {
            lucide.createIcons();
        }

        // Scroll smoothly to top of view-generate
        document.getElementById('view-generate')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },

    updateWizardRecap() {
        // Topic snippet
        const recapTopic = document.getElementById('recap-topic');
        if (recapTopic) {
            let text = '';
            if (this.scriptType === 'topic') {
                text = document.getElementById('topic-input')?.value?.trim() || 'AI Topic';
            } else if (this.scriptType === 'script') {
                text = (document.getElementById('script-input')?.value?.trim() || 'Script').slice(0, 40) + '...';
            } else if (this.scriptType === 'audio') {
                const audioName = (document.getElementById('audio-file-name')?.textContent || '').trim();
                const hasAudio = !!(this.selectedAudioFile || this.uploadedAudioPath || window.customAudioFilePath);
                text = hasAudio ? ('Your voiceover' + (audioName ? ': ' + audioName : '')) : 'Your voiceover (not added yet)';
            } else if (this.scriptType === 'avatar') {
                text = (window.AvatarPicker && window.AvatarPicker.ownVideoPath) ? 'Your avatar video' : 'Your avatar video (not chosen yet)';
            } else {
                text = document.getElementById('json-title-input')?.value?.trim() || 'JSON scenes';
            }
            recapTopic.textContent = text;
        }

        // Format
        const recapRatio = document.getElementById('recap-ratio');
        if (recapRatio) {
            const ratioMap = { '16:9': '16:9 Landscape', '9:16': '9:16 Shorts', '1:1': '1:1 Square' };
            recapRatio.textContent = ratioMap[this.selectedRatio] || this.selectedRatio;
        }

        // Voice
        const recapVoice = document.getElementById('recap-voice');
        const voiceSelect = document.getElementById('voice-select');
        if (recapVoice && voiceSelect) {
            const selectedOpt = voiceSelect.options[voiceSelect.selectedIndex];
            recapVoice.textContent = selectedOpt ? selectedOpt.text.split('(')[0].trim() : 'Default';
        }

        // Duration
        const recapDuration = document.getElementById('recap-duration');
        const lengthSelect = document.getElementById('length-select');
        if (recapDuration && lengthSelect) {
            const mins = lengthSelect.value / 60;
            recapDuration.textContent = mins + (mins === 1 ? ' min' : ' mins');
        }
    },

    availableLocales: [],
    currentLocale: 'en-US',

    async loadVoices() {
        try {
            const localesData = await apiGet('/api/voices.php?action=locales');
            const localeSelect = document.getElementById('language-select');
            if (localesData?.locales && localesData.locales.length) {
                this.availableLocales = localesData.locales;
            } else {
                this.availableLocales = ['en-US', 'en-GB', 'ur-PK', 'hi-IN', 'ar-SA', 'es-ES', 'fr-FR', 'de-DE', 'it-IT', 'ja-JP'];
            }
            if (localeSelect) {
                localeSelect.innerHTML = this.availableLocales.map(l =>
                    `<option value="${l}" ${l === this.currentLocale ? 'selected' : ''}>${l}</option>`
                ).join('');
                if (!localeSelect._vpLocaleBound) {
                    localeSelect._vpLocaleBound = true;
                    localeSelect.addEventListener('change', () => {
                        this.currentLocale = localeSelect.value;
                        this.loadVoiceOptions(localeSelect.value);
                    });
                }
                await this.loadVoiceOptions(this.currentLocale);
            }
        } catch (e) {
            console.warn('Could not load voices:', e.message);
        }
    },

    async loadVoiceOptions(locale) {
        try {
            this.currentLocale = locale || 'en-US';
            // The voice list shows every language by default; the studio's language box narrows it
            const data = await this.fetchVoices(this.voiceListLocale || 'all');
            const voiceSelect = document.getElementById('voice-select');
            if (voiceSelect && data?.voices) {
                voiceSelect.innerHTML = data.voices.map(v =>
                    `<option value="${v.voice_id}">${v.name} (${v.gender})</option>`
                ).join('');
                if (this.preferredVoice && data.voices.some(v => v.voice_id === this.preferredVoice)) {
                    voiceSelect.value = this.preferredVoice;
                } else {
                    // No saved voice: start on one that speaks the video's language
                    const match = data.voices.find(v => v.locale === this.currentLocale)
                        || data.voices.find(v => (v.locale || '').split('-')[0] === String(this.currentLocale).split('-')[0]);
                    if (match) voiceSelect.value = match.voice_id;
                }

                // Render our premium interactive Voice Selector
                this.buildCustomVoiceSelector(voiceSelect, data.voices, data.providerHints);
            }
        } catch (e) {
            console.warn('Could not load voice options:', e.message);
        }
    },

    /** Bind the (hidden) generate-payload select once, even if the server fetch never finishes */
    bindCaptionPresetSelect(templateSelect) {
        if (!templateSelect || templateSelect._vpPresetsBound) return;
        templateSelect._vpPresetsBound = true;
        templateSelect.addEventListener('change', () => {
            this.renderCaptionPresetCards(this.captionPresets, templateSelect.value);
            this.updateCaptionPreview(templateSelect.value);
        });
    },

    /**
     * Synchronous first paint: the built-in styles are in the gallery the moment the wizard opens,
     * before any request is made. loadCaptionPresets() replaces them with the server list later.
     */
    primeCaptionPresets() {
        const gallery = document.getElementById('caption-presets-gallery');
        if (!gallery || gallery.children.length) return;   // never clobber a list already rendered
        const presets = this.BUILTIN_CAPTION_PRESETS.map(p => ({ ...p }));
        this.captionPresets = presets;
        const templateSelect = document.getElementById('template-select');
        if (!templateSelect) return;
        const saved = templateSelect.value;
        templateSelect.innerHTML = '<option value="none">No captions</option>' + presets.map(p =>
            `<option value="${p.name}">${p.name} ${p.is_system ? '(System)' : '(Custom)'}</option>`
        ).join('');
        templateSelect.value = presets.some(p => p.name === saved) ? saved : presets[0].name;
        this.bindCaptionPresetSelect(templateSelect);
        this.renderCaptionPresetCards(presets, templateSelect.value);
        this.updateCaptionPreview(templateSelect.value);
    },

    async loadCaptionPresets() {
        // Fetch the account's presets; on failure or an empty list, fall back to the built-in
        // styles (with a visible note) so the wizard gallery is never empty
        let presets = null;
        let loadError = '';
        try {
            const data = await apiGet('/api/presets.php');
            if (data && Array.isArray(data.presets) && data.presets.length) presets = data.presets;
        } catch (e) {
            loadError = e.message || 'server error';
            console.warn('Could not load caption presets:', loadError);
        }
        if (!presets) presets = this.BUILTIN_CAPTION_PRESETS;
        this.captionPresets = presets;

        this.showCaptionPresetsNote(loadError, presets === this.BUILTIN_CAPTION_PRESETS);

        const templateSelect = document.getElementById('template-select');
        if (templateSelect) {
            // Update select options
            templateSelect.innerHTML = '<option value="none">No captions</option>' + presets.map(p =>
                `<option value="${p.name}">${p.name} ${p.is_system ? '(System)' : '(Custom)'}</option>`
            ).join('');

            // Bind change event for live preview (once; reloadAccountData calls this again)
            this.bindCaptionPresetSelect(templateSelect);

            // Initialize visual cards and preview; keep the saved choice when it still exists
            if (presets.length > 0) {
                const defaultName = presets[0].name;
                const kept = presets.some(p => p.name === templateSelect.value) ? templateSelect.value : defaultName;
                templateSelect.value = kept;
                this.renderCaptionPresetCards(presets, kept);
                this.updateCaptionPreview(kept);
            }
        }
    },

    /** Small notice under the gallery when built-in styles are shown instead of the server presets */
    showCaptionPresetsNote(loadError, usingFallback) {
        const gallery = document.getElementById('caption-presets-gallery');
        if (!gallery) return;
        let note = document.getElementById('caption-presets-note');
        if (!note) {
            note = document.createElement('div');
            note.id = 'caption-presets-note';
            gallery.insertAdjacentElement('afterend', note);
        }
        if (usingFallback) {
            note.textContent = loadError
                ? `Showing built-in caption styles (could not load your presets: ${loadError})`
                : 'Showing built-in caption styles (no presets on the server yet)';
            note.style.cssText = 'font-size:12px; color:#FBBF24; margin-top:6px;';
        } else {
            note.textContent = '';
            note.style.display = 'none';
        }
    },

    renderCaptionPresetCards(presets, activePresetName) {
        const gallery = document.getElementById('caption-presets-gallery');
        const templateSelect = document.getElementById('template-select');
        if (!gallery || !presets || !presets.length) return;

        const noneActive = String(activePresetName || '').toLowerCase() === 'none';
        const noneCard = `
                <div class="caption-preset-card ${noneActive ? 'active' : ''}" data-preset-name="none" title="The video is made without any captions">
                    <div class="cpc-preview">
                        <div style="display:flex; align-items:center; gap:6px; font-family:'Montserrat',sans-serif; font-size:13px; font-weight:800; color:#8A8F98; letter-spacing:0.5px;">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>NO CAPTIONS
                        </div>
                    </div>
                    <div class="cpc-info">
                        <span class="cpc-name" title="No captions">No captions</span>
                        <span class="cpc-badge">Off</span>
                    </div>
                </div>`;
        gallery.innerHTML = noneCard + presets.map((p, idx) => {
            const isActive = activePresetName ? (p.name.toLowerCase() === activePresetName.toLowerCase()) : (idx === 0);
            const family = p.font_family || 'Impact';
            const weight = p.font_weight || 'bold';
            const fontColor = p.font_color || '#FFFFFF';
            const strokeColor = p.stroke_color || '#000000';
            const strokeWidth = parseFloat(p.stroke_width) || 0;
            const highlightColor = p.highlight_color || '#FFD700';
            const isUpper = !!p.uppercase;
            const borderStyle = parseInt(p.border_style) || 1;
            const name = p.name || 'Preset';

            // Generate sample styled text HTML for the card
            let sampleHtml = '';
            const pLower = name.toLowerCase();

            if (pLower.includes('mrbeast') || pLower.includes('viral beast')) {
                sampleHtml = `<div style="font-family:'Impact',sans-serif; font-size:16px; font-weight:900; color:#FFFFFF; text-shadow:2px 2px 0 #000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000; text-transform:uppercase; letter-spacing:0.5px;">VIRAL <span style="color:#FFE500; filter:drop-shadow(0 0 6px rgba(255,229,0,0.8));">BEAST</span></div>`;
            } else if (pLower.includes('hormozi')) {
                sampleHtml = `<div style="font-family:'Montserrat',sans-serif; font-size:13px; font-weight:900; color:#FFFFFF; text-shadow:2px 2px 0 #000, -2px -2px 0 #000; text-transform:uppercase;"><span style="background:#000; padding:2px 4px; border-radius:3px;">GROWTH</span> <span style="background:#000; color:#00FF66; padding:2px 4px; border-radius:3px;">HACK</span></div>`;
            } else if (pLower.includes('ali abdaal')) {
                sampleHtml = `<div style="font-family:'Montserrat',sans-serif; font-size:13px; font-weight:700; color:#FFFFFF; text-shadow:1px 1px 3px rgba(0,0,0,0.8);">Ali Abdaal <span style="color:#FBBF24;">Clean</span></div>`;
            } else if (pLower.includes('luxury') || pLower.includes('iman')) {
                sampleHtml = `<div style="font-family:'Playfair Display','Cinzel',serif; font-size:14px; font-weight:900; color:#FDFBF7; text-shadow:1px 1px 4px rgba(0,0,0,0.9); text-transform:uppercase; letter-spacing:1px;">LUXURY <span style="color:#F59E0B; filter:drop-shadow(0 0 5px rgba(245,158,11,0.7));">GOLD</span></div>`;
            } else if (pLower.includes('news ticker')) {
                sampleHtml = `<div style="font-family:Arial,sans-serif; font-size:12px; font-weight:700; text-transform:uppercase; color:#fff; background:rgba(0,0,0,0.7); padding:3px 6px; border-radius:3px; border-left:3px solid #FF0000;">NEWS <span style="color:#FF0000;">ALERT</span></div>`;
            } else if (pLower.includes('cyber cyan')) {
                sampleHtml = `<div style="font-family:'Impact',sans-serif; font-size:15px; font-weight:900; color:#FFFFFF; text-shadow:2px 2px 0 #000; text-transform:uppercase;">CYBER <span style="color:#00F5FF; filter:drop-shadow(0 0 6px rgba(0,245,255,0.8));">CYAN</span></div>`;
            } else if (pLower.includes('viral red')) {
                sampleHtml = `<div style="font-family:'Impact',sans-serif; font-size:15px; font-weight:900; color:#FFFFFF; text-shadow:2px 2px 0 #000; text-transform:uppercase;">VIRAL <span style="color:#FF1744; filter:drop-shadow(0 0 6px rgba(255,23,68,0.8));">RED</span></div>`;
            } else if (borderStyle === 4 || borderStyle === 3) {
                const boxBg = p.box_color || '#000000';
                sampleHtml = `<div style="font-family:'${family}',sans-serif; font-size:13px; font-weight:${weight}; color:${fontColor}; text-transform:${isUpper ? 'uppercase' : 'none'};"><span style="background:${boxBg}; padding:2px 5px; border-radius:3px;">SAMPLE</span> <span style="background:${highlightColor}; color:#000; padding:2px 5px; border-radius:3px;">STYLE</span></div>`;
            } else {
                const shadowCss = strokeWidth > 0 ? `${Math.min(strokeWidth, 2)}px ${Math.min(strokeWidth, 2)}px 0 ${strokeColor}, -${Math.min(strokeWidth, 2)}px -${Math.min(strokeWidth, 2)}px 0 ${strokeColor}` : '1px 1px 3px rgba(0,0,0,0.8)';
                sampleHtml = `<div style="font-family:'${family}',sans-serif; font-size:13px; font-weight:${weight}; color:${fontColor}; text-shadow:${shadowCss}; text-transform:${isUpper ? 'uppercase' : 'none'}; text-align:center; line-height:1.2;">${name} <span style="color:${highlightColor};">${isUpper ? 'STYLE' : 'Text'}</span></div>`;
            }

            return `
                <div class="caption-preset-card ${isActive ? 'active' : ''}" data-preset-name="${p.name}">
                    <div class="cpc-preview">
                        ${sampleHtml}
                    </div>
                    <div class="cpc-info">
                        <span class="cpc-name" title="${name}">${name}</span>
                        <span class="cpc-badge">${p.is_system ? 'System' : 'Custom'}</span>
                    </div>
                </div>
            `;
        }).join('');

        // Bind click events on cards
        gallery.querySelectorAll('.caption-preset-card').forEach(card => {
            card.addEventListener('click', () => {
                const presetName = card.dataset.presetName;
                gallery.querySelectorAll('.caption-preset-card').forEach(c => c.classList.remove('active'));
                card.classList.add('active');

                if (templateSelect) {
                    templateSelect.value = presetName;
                    if (templateSelect._syncCustom) templateSelect._syncCustom();
                }
                this.updateCaptionPreview(presetName);
            });
        });
    },

    async loadImagePresets() {
        try {
            const data = await apiGet('/api/image_presets.php');
            if (data?.presets) {
                const escapeAttr = (str) => (str || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                
                const optionsHtml = `<option value="" data-instruction="" selected>Default (General)</option>` +
                    data.presets.map(p =>
                        `<option value="${p.id}" data-name="${escapeAttr(p.name)}" data-instruction="${escapeAttr(p.prompt_instruction || '')}">${p.name}</option>`
                    ).join('');

                const presetSelect = document.getElementById('image-preset-select');
                if (presetSelect) {
                    presetSelect.innerHTML = `<option value="" data-instruction="" selected>Default / Match description style</option>` +
                        data.presets.map(p =>
                            `<option value="${p.id}" data-name="${escapeAttr(p.name)}" data-instruction="${escapeAttr(p.prompt_instruction || '')}">${p.name}</option>`
                        ).join('');
                    this.buildCustomSelect(presetSelect);
                }

                const jsonPresetSelect = document.getElementById('json-preset-select');
                if (jsonPresetSelect) {
                    jsonPresetSelect.innerHTML = optionsHtml;
                    jsonPresetSelect.addEventListener('change', () => {
                        if (presetSelect) {
                            presetSelect.value = jsonPresetSelect.value;
                        }
                    });
                }

                // Sync JSON Length & Image Source with main form
                const jsonLength = document.getElementById('json-length-select');
                const mainLength = document.getElementById('length-select');
                if (jsonLength && mainLength) {
                    jsonLength.addEventListener('change', () => {
                        mainLength.value = jsonLength.value;
                    });
                    mainLength.addEventListener('change', () => {
                        jsonLength.value = mainLength.value;
                    });
                }

                const jsonImageSource = document.getElementById('json-image-source');
                const mainImageSource = document.getElementById('image-source-select');
                if (jsonImageSource && mainImageSource) {
                    jsonImageSource.addEventListener('change', () => {
                        mainImageSource.value = jsonImageSource.value;
                    });
                    mainImageSource.addEventListener('change', () => {
                        jsonImageSource.value = mainImageSource.value;
                    });
                }
            }
        } catch (e) {
            console.warn('Could not load image presets:', e.message);
        }
    },

    updateCaptionPreview(presetName) {
        const preset = this.captionPresets.find(p => p.name === presetName);
        const previewText = document.getElementById('caption-preview-text');
        const previewBox = document.getElementById('caption-preview-box');
        if (!previewText || !previewBox) return;

        // "No captions": the preview says so, and the font & animation choices are greyed out
        const off = presetName === 'none';
        let offNote = document.getElementById('caption-preview-off');
        if (off && !offNote) {
            offNote = document.createElement('div');
            offNote.id = 'caption-preview-off';
            offNote.style.cssText = 'position:relative; z-index:10; width:100%; text-align:center; color:#8A8F98; font-weight:700; font-size:0.9rem;';
            offNote.textContent = 'No captions: the video is made without any text on screen';
            previewBox.appendChild(offNote);
        }
        if (offNote) offNote.style.display = off ? 'block' : 'none';
        previewText.style.visibility = off ? 'hidden' : '';
        previewText.style.position = off ? 'absolute' : 'relative';
        ['caption-font-picker', 'caption-anim-picker'].forEach(id => {
            const group = document.getElementById(id)?.closest('.form-group');
            if (group) { group.style.opacity = off ? '0.35' : ''; group.style.pointerEvents = off ? 'none' : ''; }
        });
        if (off) { previewBox.style.alignItems = 'center'; return; }
        if (!preset) return;

        const uppercase = preset.uppercase ? 'uppercase' : 'none';
        const fontWeight = preset.font_weight || 'bold';
        const fontSize = Math.min(Math.max(preset.font_size / 2, 20), 40) + 'px'; // Scale down for preview
        const fontColor = preset.font_color || '#FFFFFF';
        const strokeColor = preset.stroke_color || '#000000';
        const strokeWidth = preset.stroke_width || 0;
        const shadowColor = preset.shadow_color || 'rgba(0,0,0,0.8)';
        const shadowBlur = preset.shadow_blur || 0;
        const highlightColor = preset.highlight_color || '#FFD700';

        // Apply styles to container (positioning)
        previewBox.style.alignItems = preset.position?.includes('top') ? 'flex-start' : (preset.position?.includes('middle') ? 'center' : 'flex-end');
        previewBox.style.padding = '20px';

        // Apply text styles (the font picker overrides the preset font)
        const fontPick = (this.CAPTION_FONTS || []).find(f => f.value && f.value === document.getElementById('caption-font-select')?.value);
        previewText.style.fontFamily = fontPick ? `'${fontPick.family}', sans-serif` : `'${preset.font_family || 'Impact'}', sans-serif`;
        previewText.style.fontSize = fontSize;
        previewText.style.fontWeight = fontPick ? fontPick.weight : fontWeight;
        previewText.style.textTransform = uppercase;

        // Apply text shadow (stroke + blur)
        let textShadow = '';
        if (strokeWidth > 0) {
            textShadow += `
                -${strokeWidth}px -${strokeWidth}px 0 ${strokeColor},
                 ${strokeWidth}px -${strokeWidth}px 0 ${strokeColor},
                -${strokeWidth}px  ${strokeWidth}px 0 ${strokeColor},
                 ${strokeWidth}px  ${strokeWidth}px 0 ${strokeColor}`;
        }
        if (shadowBlur > 0) {
            textShadow += textShadow ? `, 0px 4px ${shadowBlur}px ${shadowColor}` : `0px 4px ${shadowBlur}px ${shadowColor}`;
        }

        // Reset styles first
        previewText.style.backgroundColor = 'transparent';
        previewText.style.padding = '0';
        previewText.style.borderRadius = '0';
        previewText.style.display = 'block';

        const w1 = previewText.querySelector('.word-part-1');
        const w2 = previewText.querySelector('.word-part-2');

        if (w1 && w2) {
            // Apply standard resets
            w1.style.color = fontColor;
            w1.style.textShadow = textShadow;
            w1.style.background = 'none';
            w1.style.webkitBackgroundClip = 'unset';
            w1.style.webkitTextFillColor = 'unset';
            w1.style.filter = 'none';

            w2.style.color = highlightColor;
            w2.style.textShadow = textShadow;
            w2.style.background = 'none';
            w2.style.webkitBackgroundClip = 'unset';
            w2.style.webkitTextFillColor = 'unset';
            w2.style.filter = 'none';
            w2.style.backgroundColor = 'transparent';
            w2.style.padding = '0';
            w2.style.borderRadius = '0';
            w2.style.display = 'inline';

            // Special handling for viral presets with rich styling
            const pName = preset.name.toLowerCase();
            if (pName.includes('viral red')) {
                w1.style.color = '#FFFFFF';
                w1.style.textShadow = '0px 0px 15px rgba(255, 255, 255, 0.6), 0px 0px 35px rgba(255, 255, 255, 0.3), 0px 5px 20px rgba(0, 0, 0, 0.9)';
                w2.style.background = 'linear-gradient(to bottom, #ffffff 0%, #ff8093 15%, #ff1744 50%, #7f0000 100%)';
                w2.style.webkitBackgroundClip = 'text';
                w2.style.webkitTextFillColor = 'transparent';
                w2.style.filter = 'drop-shadow(0px 0px 15px rgba(255, 23, 68, 0.7)) drop-shadow(0px 8px 16px rgba(0,0,0,0.95))';
                w2.style.textShadow = 'none';
            } else if (pName.includes('cyber cyan')) {
                w1.style.color = '#FFFFFF';
                w2.style.background = 'linear-gradient(to bottom, #ffffff 0%, #a5f3fc 20%, #00f5ff 55%, #003366 100%)';
                w2.style.webkitBackgroundClip = 'text';
                w2.style.webkitTextFillColor = 'transparent';
                w2.style.filter = 'drop-shadow(0px 0px 15px rgba(0, 245, 255, 0.7)) drop-shadow(0px 8px 16px rgba(0,0,0,0.95))';
                w2.style.textShadow = 'none';
            } else if (pName.includes('submagic')) {
                w1.style.color = '#FFFFFF';
                w2.style.background = 'linear-gradient(to bottom, #ffffff 0%, #f5d0fe 20%, #e040fb 55%, #4a148c 100%)';
                w2.style.webkitBackgroundClip = 'text';
                w2.style.webkitTextFillColor = 'transparent';
                w2.style.filter = 'drop-shadow(0px 0px 15px rgba(224, 64, 251, 0.7)) drop-shadow(0px 8px 16px rgba(0,0,0,0.95))';
                w2.style.textShadow = 'none';
            } else if (pName.includes('iman gadzhi') || pName.includes('luxury')) {
                w1.style.color = '#FDFBF7';
                w2.style.background = 'linear-gradient(to bottom, #ffffff 0%, #fef3c7 25%, #f59e0b 60%, #78350f 100%)';
                w2.style.webkitBackgroundClip = 'text';
                w2.style.webkitTextFillColor = 'transparent';
                w2.style.filter = 'drop-shadow(0px 0px 12px rgba(245, 158, 11, 0.6)) drop-shadow(0px 6px 14px rgba(0,0,0,0.9))';
                w2.style.textShadow = 'none';
            } else if (pName.includes('viral beast') || pName.includes('mrbeast')) {
                w1.style.color = '#FFFFFF';
                w2.style.color = '#FFE500';
                w2.style.filter = 'drop-shadow(0px 0px 12px rgba(255, 229, 0, 0.7))';
            }

            // Apply animation classes
            const animation = (preset.animation || 'pop').toLowerCase().replace('_', '-');

            // Force animation reset
            w1.style.animation = 'none';
            w2.style.animation = 'none';
            w1.offsetHeight; // force reflow
            w2.offsetHeight; // force reflow

            w1.className = `word-part-1 anim-${animation}-1`;
            w2.className = `highlight word-part-2 anim-${animation}-2`;
        }

        // Ambient glow handling
        const glow = document.getElementById('preview-ambient-glow');
        if (glow) {
            const pName = preset.name.toLowerCase();
            if (pName.includes('viral red')) {
                glow.style.backgroundColor = '#ff1744';
                glow.style.opacity = '0.25';
            } else if (pName.includes('cyber cyan')) {
                glow.style.backgroundColor = '#00f5ff';
                glow.style.opacity = '0.22';
            } else if (pName.includes('submagic')) {
                glow.style.backgroundColor = '#e040fb';
                glow.style.opacity = '0.22';
            } else if (pName.includes('grrren') || pName.includes('green')) {
                glow.style.backgroundColor = '#00ff00';
                glow.style.opacity = '0.2';
            } else if (pName.includes('cyber yellow') || pName.includes('beast')) {
                glow.style.backgroundColor = '#ffe500';
                glow.style.opacity = '0.2';
            } else if (pName.includes('luxury') || pName.includes('iman')) {
                glow.style.backgroundColor = '#f59e0b';
                glow.style.opacity = '0.2';
            } else {
                glow.style.opacity = '0';
            }
        }

        // Helper to convert hex to RGBA
        const hexToRgba = (hex, alpha) => {
            const clean = (hex || '#000000').replace('#', '');
            let r = 0, g = 0, b = 0;
            if (clean.length === 3) {
                r = parseInt(clean[0] + clean[0], 16);
                g = parseInt(clean[1] + clean[1], 16);
                b = parseInt(clean[2] + clean[2], 16);
            } else if (clean.length === 6) {
                r = parseInt(clean.substring(0, 2), 16);
                g = parseInt(clean.substring(2, 4), 16);
                b = parseInt(clean.substring(4, 6), 16);
            }
            return `rgba(${r}, ${g}, ${b}, ${alpha})`;
        };

        // Apply background box styles based on border_style
        const borderStyle = parseInt(preset.border_style) || 1;
        const backColor = preset.back_color || '#000000';
        const backAlpha = (preset.back_alpha !== undefined) ? parseFloat(preset.back_alpha) : 0.0;

        if (borderStyle === 3) {
            // Whole text background box
            previewText.style.backgroundColor = hexToRgba(backColor, backAlpha > 0 ? backAlpha : 0.75);
            previewText.style.padding = '6px 16px';
            previewText.style.borderRadius = '8px';
            previewText.style.display = 'inline-block';
        } else if (borderStyle === 4) {
            // Dynamic Active Word Tracker (Orange Tracker) - background box on the highlight word!
            if (w2 && preset.name.toLowerCase() !== 'viral red') {
                w2.style.color = preset.highlight_color || '#FFFFFF';
                w2.style.backgroundColor = backColor || '#FF6600';
                w2.style.padding = '4px 14px';
                w2.style.borderRadius = '16px';
                w2.style.display = 'inline-block';
                w2.style.textShadow = 'none'; // Disable outline/shadow for clean box styling
            }
        }
    },

    async generateVideo() {
        const btn = document.getElementById('generate-btn');
        const topic = document.getElementById('topic-input')?.value?.trim();
        const user_script = document.getElementById('script-input')?.value?.trim();
        const chosenTitle = document.getElementById('video-title-input')?.value?.trim() || '';
        // Shot templates are explicit: OFF sends no direction, so the renderer ignores them.
        const templatesToggle = document.getElementById('shot-templates-enabled');
        const templatesEnabled = !templatesToggle || templatesToggle.checked;
        const shotDirection = templatesEnabled
            ? (document.getElementById('shot-direction-input')?.value?.trim() || '') : '';
        const jsonInput = document.getElementById('json-input');

        // Every step must be filled in: jump to the first unfinished one with a clear message
        if (typeof this.validateBeforeGenerate === 'function' && !this.validateBeforeGenerate()) return;
        if (this.scriptType === 'topic' && !topic) { Toast.error('Please enter a video topic'); return; }
        if (this.scriptType === 'script' && !user_script) { Toast.error('Please paste your video script'); return; }
        if (this.scriptType === 'json' && (!jsonInput || !jsonInput.value.trim())) { Toast.error('Please paste your JSON'); return; }
        const longFormOn = !!document.getElementById('long-form-pacing-enabled')?.checked && this.effectiveVideoMinutes() > 25;
        const activeSources = [...document.querySelectorAll('#visual-source-cards .visual-source-btn.active')].map(b => b.dataset.source);
        if (longFormOn && activeSources.length === 1 && activeSources[0] === 'videos') {
            Toast.error('Add Web images, Stock images or AI images for the part after 25 minutes.');
            return;
        }

        const animation_effect = document.getElementById('animation-select')?.value?.trim() || 'random';
        const voiceSpeed = document.getElementById('voice-speed-select')?.value || '1.0';
        const syncVideo = document.getElementById('sync-video-select')?.checked ? 1 : 0;
        const captionAnimation = document.getElementById('caption-animation-select')?.value || '';

        const activeRatioBtn = document.querySelector('.aspect-ratio-selector .ratio-btn.active, .ratio-btn.active');
        const chosenRatio = activeRatioBtn?.dataset?.ratio || document.getElementById('selected-aspect-ratio-input')?.value || this.selectedRatio || '16:9';

        let calculatedLength = 60;
        if (this.scriptType === 'topic') {
            const topicMins = parseFloat(document.getElementById('topic-mins-input')?.value || '1');
            if (!isNaN(topicMins) && topicMins > 0) {
                calculatedLength = Math.round(topicMins * 60);
            } else {
                calculatedLength = parseInt(document.getElementById('length-select')?.value) || 60;
            }
        } else {
            calculatedLength = parseInt(document.getElementById('length-select')?.value) || 60;
        }

        this.saveCreateVideoDefaults();
        let payload = {
            title: chosenTitle,
            shot_direction: shotDirection,
            shot_templates_enabled: templatesEnabled,
            aspect_ratio: chosenRatio,
            video_length: calculatedLength,
            image_source: document.getElementById('image-source-select')?.value || 'ai_images',
            image_preset_id: document.getElementById('image-preset-select')?.value || '',
            image_duration: parseInt(document.getElementById('image-duration-select')?.value) || 0,
            image_pacing: document.getElementById('image-duration-select')?.value || '0',
            long_form_pacing_enabled: !!document.getElementById('long-form-pacing-enabled')?.checked && this.effectiveVideoMinutes() > 25,
            long_form_threshold_minutes: 25,
            long_form_visuals_per_minute: 4,
            voice_id: document.getElementById('voice-select')?.value || 'en-US-CoraNeural',
            voice_speed: parseFloat(voiceSpeed),
            language: document.getElementById('language-select')?.value || 'en-US',
            caption_template: document.getElementById('template-select')?.value || 'mrbeast',
            caption_animation: captionAnimation,
            caption_font: document.getElementById('caption-font-select')?.value || '',
            animation_effect: animation_effect,
            ai_motion_enabled: !!document.getElementById('ai-motion-enabled')?.checked,
            sync_video: syncVideo,
            bg_music_url: document.getElementById('bg-music-url')?.value || '',
            bg_music_title: document.getElementById('bg-music-title')?.value || '',
            bg_music_volume: parseFloat(document.getElementById('bg-music-volume')?.value) || 0.15,
        };

        if (this.scriptType === 'audio') {
            // Submit IMMEDIATELY — do NOT block on background transcription. The
            // audio file was already saved to disk by upload_audio.php (fast upload)
            // and the worker transcribes/splits it itself in the background. If the
            // fast upload hasn't returned a path yet, fall back to the transcription
            // promise, but never make it a hard requirement.
            if (!this.uploadedAudioPath && this.audioUploadPromise) {
                setLoading(btn, true);
                await this.audioUploadPromise;
            }

            if (!this.uploadedAudioPath && this.selectedAudioFile) {
                setLoading(btn, true);
                const formData = new FormData();
                formData.append('audio', this.selectedAudioFile);
                const authToken = Auth?.token || localStorage.getItem(window.AUTH_TOKEN_KEY || 'vidrush_token') || '';
                try {
                    const res = await fetch(resolveUrl('api/upload_audio.php'), {
                        method: 'POST',
                        headers: { 'Authorization': 'Bearer ' + authToken },
                        body: formData
                    });
                    const data = await res.json();
                    if (data.success) {
                        this.uploadedAudioPath = data.audio_path;
                        this.uploadedAudioDuration = data.duration || 30;
                    }
                } catch (e) {
                    console.error('Audio upload fallback failed:', e);
                }
            }

            if (!this.uploadedAudioPath) {
                Toast.error('Please upload a valid voiceover audio file first.');
                setLoading(btn, false);
                return;
            }

            const audioScript = document.getElementById('audio-transcribed-script')?.value?.trim() || 'Custom Voiceover Audio Video';
            payload.topic = audioScript.substring(0, 80) + '...';
            payload.script_type = 'audio';
            payload.user_script = audioScript;
            payload.custom_audio_path = this.uploadedAudioPath;
            payload.video_length = Math.max(10, Math.round(this.uploadedAudioDuration || 30));
            if (this.preSplitScenes && this.preSplitScenes.length > 0) {
                payload.pre_split_scenes = this.preSplitScenes;
            }
        } else if (this.scriptType === 'json') {
            let result;
            try {
                result = this.parseJsonPayload(jsonInput.value);
            } catch (err) {
                Toast.error('Invalid JSON: ' + err.message);
                return;
            }
            if (!result || !result.scenes || !Array.isArray(result.scenes) || result.scenes.length === 0) {
                Toast.error('JSON must contain a non-empty "scenes" array.');
                return;
            }
            for (let i = 0; i < result.scenes.length; i++) {
                const s = result.scenes[i];
                if (s.scene_number === undefined || s.narration === undefined || s.narration === '') {
                    Toast.error(`Scene ${i + 1} must contain "scene_number" and "narration".`);
                    return;
                }
            }
            const fullScript = result.script || result.scenes.map(s => s.narration).join(' ');
            const titleInput = document.getElementById('json-title-input')?.value?.trim();
            payload.topic = titleInput || chosenTitle || (fullScript.substring(0, 80) + '...');
            payload.script_type = 'script';
            payload.user_script = fullScript;
            payload.pre_split_scenes = result.scenes;

            // Compute video length from total duration if present (Max 1 Hour / 3600s)
            const totalDuration = result.scenes.reduce((sum, s) => sum + (parseFloat(s.duration) || 0), 0);
            if (totalDuration > 0) {
                payload.video_length = Math.min(3600, Math.max(15, Math.round(totalDuration)));
            } else {
                const jsonMins = parseFloat(document.getElementById('json-mins-input')?.value || '1');
                if (!isNaN(jsonMins) && jsonMins > 0) {
                    payload.video_length = Math.min(3600, Math.max(15, Math.round(jsonMins * 60)));
                }
            }
        } else {
            // Check if user accidentally pasted JSON into Script mode
            let autoResult = null;
            if (this.scriptType === 'script' && user_script) {
                try {
                    const check = this.parseJsonPayload(user_script);
                    if (check && check.scenes && check.scenes.length > 0) {
                        autoResult = check;
                    }
                } catch (e) {
                    // Raw plain text script
                }
            }

            if (autoResult) {
                const fullScript = autoResult.script || autoResult.scenes.map(s => s.narration).join(' ');
                payload.topic = chosenTitle || fullScript.substring(0, 80) + '...';
                payload.script_type = 'script';
                payload.user_script = fullScript;
                payload.pre_split_scenes = autoResult.scenes;
                const totalDuration = autoResult.scenes.reduce((sum, s) => sum + (parseFloat(s.duration) || 0), 0);
                if (totalDuration > 0) {
                    payload.video_length = Math.round(totalDuration);
                }
            } else {
                const resolvedSubject = chosenTitle || (this.scriptType === 'topic'
                    ? (topic || '')
                    : (topic || (user_script ? user_script.slice(0, 100).split(/[.!?\n]/)[0].trim() : '')));
                payload.topic = resolvedSubject;
                payload.script_type = this.scriptType;
                payload.user_script = this.scriptType === 'script' ? user_script : '';
            }
        }

        setLoading(btn, true);
        try {
            const data = await apiPost('/api/generate.php', payload);
            Toast.success('Video generation started in background! Check My Jobs.');

            // Show the side-panel "Active Jobs" badge immediately when a job is added,
            // so the user sees it even before the async load finishes refreshing.
            if (data && data.video_id) {
                this.startPolling(data.video_id);
            }
            const currentBadge = document.getElementById('jobs-badge');
            const activeCount = Object.keys(this.pollingIntervals).length;
            if (currentBadge) {
                this.updateJobsBadge(activeCount);
                currentBadge.classList.remove('hidden');
                currentBadge.classList.add('badge-pulse');
            }

            // Clear form
            if (document.getElementById('topic-input')) document.getElementById('topic-input').value = '';
            if (document.getElementById('script-input')) document.getElementById('script-input').value = '';
            if (jsonInput) jsonInput.value = '';
            if (document.getElementById('topic-count')) document.getElementById('topic-count').textContent = '0/500';
            if (document.getElementById('script-count')) document.getElementById('script-count').textContent = '0 characters';
            if (document.getElementById('json-count')) document.getElementById('json-count').textContent = '0 characters';
            const jsonStatus = document.getElementById('json-validation-status');
            if (jsonStatus) { jsonStatus.textContent = 'Empty'; jsonStatus.style.color = 'var(--text-muted)'; }

            // Refresh the account (license status)
            Auth.sync().then(() => this.updateUserUI());

            // Auto switch to My Videos (History) tab and load jobs
            if (typeof showView === 'function') {
                showView('history');
            } else if (typeof window.showView === 'function') {
                window.showView('history');
            }
            this.loadHistory();
            this.loadJobs();
            this.goToWizardStep(1);

        } catch (e) {
            if (e && e.sessionExpired) {
                // The sign-in message is already on screen
            } else if (this.handlePlanLimitError(e)) {
                // Modal shown
            } else {
                console.warn('[Generate] Could not start the video:', e);
                Toast.error((e && e.message) || 'We could not start your video. Please check your internet connection and try again.');
            }
        } finally {
            setLoading(btn, false);
        }
    },

    /** true when the server says this account has no active license (HTTP 402 license_required) */
    isLicenseRequiredError(err) {
        if (!err) return false;
        const msg = String(err.message || err.error || err || '');
        return err.code === 'license_required' || err.status === 402 || /license_required|plan has ended|activate a license key/i.test(msg);
    },

    /** "Your plan has ended" dialog with a button that opens license activation */
    openLicenseEndedModal(message) {
        const msg = message || 'Your plan has ended. Please activate a license key to keep creating videos.';
        if (!document.getElementById('plan-limit-modal')) {
            if (window.Toast) Toast.error(msg);
            this.openLicenseActivation();
            return;
        }
        this.openPlanLimitModal(msg, 'Your plan has ended — activate a license key', true);
    },

    /** Desktop: the license key screen; website: the license plans */
    openLicenseActivation() {
        this.closePlanLimitModal();
        if (window.DesktopAuth && typeof window.DesktopAuth.openLicenseScreen === 'function') {
            window.DesktopAuth.openLicenseScreen({ allowBack: true });
            return;
        }
        // LOCAL ONLY: stay on this device, never open a remote pricing page.
        if (typeof showView === 'function') return showView('updates');
        if (typeof window.showView === 'function') return window.showView('updates');
        window.location.hash = '#local-only';
    },

    handlePlanLimitError(err) {
        if (this.isLicenseRequiredError(err)) {
            this.openLicenseEndedModal(err && err.message);
            return true;
        }
        const msg = (err && err.message) ? err.message : String(err || '');
        const lower = msg.toLowerCase();
        const isLimitError = lower.includes('plan') || lower.includes('limit') || lower.includes('quota') || lower.includes('credit') || lower.includes('upgrade');
        if (isLimitError) {
            this.openPlanLimitModal(msg);
            return true;
        }
        return false;
    },

    openPlanLimitModal(message, customTitle = null, licenseEnded = false) {
        // Old servers may still say "credits": show license wording instead
        if (/credit/i.test(String(message || ''))) {
            message = 'Your plan has ended — activate a license key to keep making videos.';
            licenseEnded = true;
        }
        const modal = document.getElementById('plan-limit-modal');
        if (!modal) {
            Toast.error(message);
            return;
        }
        const titleEl = document.getElementById('plan-limit-modal-title');
        const msgEl = document.getElementById('plan-limit-modal-message');
        const planBadge = document.getElementById('plan-limit-modal-plan-badge');

        if (titleEl) {
            const lower = (message || '').toLowerCase();
            if (customTitle) {
                titleEl.textContent = customTitle;
            } else if (lower.includes('daily') || lower.includes('quota') || lower.includes('hour')) {
                titleEl.textContent = 'Daily Video Quota Reached';
            } else if (lower.includes('credit') || lower.includes('license')) {
                titleEl.textContent = 'Your plan has ended';
            } else if (lower.includes('minute') || lower.includes('longer')) {
                titleEl.textContent = 'Video Duration Limit Reached';
            } else {
                titleEl.textContent = 'Plan Limit Reached';
            }
        }

        if (msgEl) msgEl.textContent = message;
        if (planBadge && typeof Auth !== 'undefined' && Auth.user) {
            planBadge.textContent = `License: ${window.vpLicenseLabel ? window.vpLicenseLabel() : (Auth.user.plan_name || 'None')}`;
        }
        const cta = document.getElementById('plan-limit-modal-cta');
        if (cta) {
            const label = cta.querySelector('[data-cta-label]');
            if (label) label.textContent = licenseEnded ? 'Activate license key' : 'Get a license';
        }

        modal.classList.remove('hidden');
        if (window.lucide) lucide.createIcons();
    },

    closePlanLimitModal() {
        const modal = document.getElementById('plan-limit-modal');
        if (modal) modal.classList.add('hidden');
    },

    updateJobsBadge(count) {
        const badge = document.getElementById('jobs-badge');
        if (!badge) return;
        const num = parseInt(count, 10) || 0;
        if (num > 0) {
            badge.textContent = num;
            badge.classList.remove('hidden');
        } else {
            badge.textContent = '0';
            badge.classList.add('hidden');
        }
    },

    // Lightweight periodic refresh of the side-panel "Active Jobs" badge, so it
    // stays accurate even when a job is added from another device / the extension.
    async refreshActiveJobCount() {
        // Nobody is looking at a hidden tab: skip the request
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        try {
            const data = await apiGet(`/api/history.php?page=1&limit=50`);
            const videos = data.videos || [];
            const activeJobs = videos.filter(v => ['pending', 'processing', 'rendering', 'queued', 'assets', 'audio'].includes(v.status));
            this.updateJobsBadge(activeJobs.length);
        } catch (e) {
            // ignore transient errors
        }
    },

    showProgressCard(videoId) {
        // Active jobs are now cleanly displayed in "My Jobs" with a sidebar notification badge
        // instead of cluttering the Create Video page.
        this.updateJobsBadge(Object.keys(this.pollingIntervals).length + 1);
    },

    updateProgressCard(videoId, progress, status, message) {
        // Job card elements (from My Jobs view)
        const jobBar = document.getElementById(`job-bar-${videoId}`);
        const jobStatus = document.getElementById(`job-status-${videoId}`);

        if (jobBar) jobBar.style.width = progress + '%';
        if (jobStatus) {
            jobStatus.textContent = status;
            jobStatus.className = `video-status-badge status-${status}`;
        }
    },

    historyFilter: '',
    historySearch: '',
    historyPage: 1,
    historyTotal: 0,
    historyLimit: 12,
    historySearchTimeout: null,
    currentPlayingVideoUrl: '',

    setHistoryFilter(filter) {
        this.historyFilter = filter || '';
        document.querySelectorAll('.history-filter-btn').forEach(btn => {
            if (btn.getAttribute('data-filter') === this.historyFilter) {
                btn.classList.add('active');
                btn.style.background = 'var(--primary)';
                btn.style.color = '#000';
                btn.style.fontWeight = '700';
            } else {
                btn.classList.remove('active');
                btn.style.background = '';
                btn.style.color = '';
                btn.style.fontWeight = '';
            }
        });
        this.loadHistory(1);
    },

    onHistorySearch(query) {
        clearTimeout(this.historySearchTimeout);
        this.historySearchTimeout = setTimeout(() => {
            this.historySearch = (query || '').trim();
            this.loadHistory(1);
        }, 280);
    },

    async clearCompletedVideos() {
        let completed = [];
        try {
            const data = await apiGet('/api/history.php?page=1&limit=500&status=completed');
            completed = (data.videos || []).filter(v => String(v.status || '').toLowerCase() === 'completed');
        } catch (e) { /* fall through to the no-op guard below */ }
        if (!completed.length) {
            Toast.info('There are no completed videos to clear.');
            return;
        }
        const label = completed.length === 1 ? '1 completed video' : `${completed.length} completed videos`;
        if (!confirm(`Remove ${label} from My Videos? Rendered files stay on this PC.`)) return;
        const btn = document.getElementById('history-clear-completed');
        if (btn) {
            btn.dataset.clearOriginal = btn.innerHTML;
            btn.innerHTML = '<i data-lucide="loader" class="icon-xs spin"></i> Clearing…';
            btn.disabled = true;
            if (window.lucide) lucide.createIcons();
        }
        try {
            const res = await apiPost('/api/history.php?action=clear_completed', {});
            Toast.success(`${res.removed == null ? completed.length : res.removed} completed video(s) cleared from My Videos.`);
            // Clearing can shrink the list below the current page. Clamp before
            // reloading so the browser fallback never lands on an empty page.
            const total = Number(res && res.total) || 0;
            const pages = Math.max(1, Math.ceil(total / this.historyLimit));
            await this.loadHistory(Math.min(this.historyPage || 1, pages));
        } catch (e) {
            Toast.error(e.message || 'Could not clear completed videos.');
        } finally {
            if (btn && btn.dataset.clearOriginal) {
                btn.innerHTML = btn.dataset.clearOriginal;
                delete btn.dataset.clearOriginal;
            }
            if (window.lucide) lucide.createIcons();
        }
    },

    async loadHistory(page = 1) {
        this.historyPage = page;
        const container = document.getElementById('history-grid');
        const empty = document.getElementById('history-empty');
        const pagination = document.getElementById('history-pagination');
        if (!container) return;

        container.innerHTML = `
            <div style="grid-column: 1/-1; text-align:center; padding:3rem">
                <div class="spinner" style="margin:0 auto"></div>
                <div style="font-size:0.78rem; color:var(--text-muted); margin-top:0.75rem">Loading your videos...</div>
            </div>
        `;
        if (empty) empty.classList.add('hidden');
        if (pagination) pagination.innerHTML = '';

        try {
            const filterParam = this.historyFilter ? `&status=${encodeURIComponent(this.historyFilter)}` : '';
            const searchParam = this.historySearch ? `&q=${encodeURIComponent(this.historySearch)}` : '';
            if (!VideoLibrary.loadedOnce) { VideoLibrary.loadedOnce = true; VideoLibrary.refreshFolders(); }
            const data = await apiGet(`/api/history.php?page=${this.historyPage}&limit=${this.historyLimit}${filterParam}${searchParam}${VideoLibrary.folderParam()}`);
            
            const videos = data.videos || [];
            const clearBtn = document.getElementById('history-clear-completed');
            if (clearBtn) {
                const completedCount = videos.filter(v => String(v.status || '').toLowerCase() === 'completed').length;
                clearBtn.disabled = completedCount === 0;
                clearBtn.title = completedCount
                    ? `Remove ${completedCount} completed video${completedCount === 1 ? '' : 's'} from My Videos (rendered files stay on this PC)`
                    : 'No completed videos to clear';
            }
            this.historyTotal = data.total || 0;
            const activeJobs = videos.filter(v => ['pending', 'processing', 'rendering', 'queued', 'assets', 'audio'].includes(v.status));
            this.updateJobsBadge(activeJobs.length);

            if (videos.length === 0) {
                container.innerHTML = '';
                if (empty) empty.classList.remove('hidden');
                return;
            }

            if (empty) empty.classList.add('hidden');
            container.innerHTML = videos.map(v => this.renderVideoCard(v)).join('');

            // Render pagination
            this.renderHistoryPagination(this.historyTotal, this.historyPage, this.historyLimit);

            // Automatically register Lucide icons if available
            if (typeof lucide !== 'undefined') lucide.createIcons();

            // Resume polling ONLY for truly active rendering jobs
            activeJobs.forEach(v => {
                this.startPolling(v.id);
            });

        } catch (e) {
            console.error('History load error:', e.message);
            container.innerHTML = `
                <div style="grid-column: 1/-1; text-align:center; padding:2rem; color:var(--danger)">
                    Failed to load videos: ${escapeHtml(e.message)}
                </div>
            `;
        }
    },

    renderHistoryPagination(total, currentPage, limit) {
        const pagination = document.getElementById('history-pagination');
        if (!pagination) return;
        const totalPages = Math.ceil(total / limit);
        if (totalPages <= 1) {
            pagination.innerHTML = '';
            return;
        }

        let html = `
            <button class="btn btn-ghost btn-sm" ${currentPage <= 1 ? 'disabled style="opacity:0.4; pointer-events:none;"' : ''} onclick="Dashboard.loadHistory(${currentPage - 1})">
                <i data-lucide="chevron-left" class="icon-xs"></i> Prev
            </button>
        `;

        for (let i = 1; i <= totalPages; i++) {
            if (i === 1 || i === totalPages || (i >= currentPage - 1 && i <= currentPage + 1)) {
                const isActive = i === currentPage;
                html += `
                    <button class="btn btn-sm ${isActive ? 'btn-primary' : 'btn-ghost'}" 
                            style="min-width:32px; height:32px; padding:0 8px; border-radius:var(--r-sm); font-weight:${isActive ? '800' : '600'};"
                            onclick="Dashboard.loadHistory(${i})">
                        ${i}
                    </button>
                `;
            } else if (i === currentPage - 2 || i === currentPage + 2) {
                html += `<span style="color:var(--text-muted); padding:0 4px;">...</span>`;
            }
        }

        html += `
            <button class="btn btn-ghost btn-sm" ${currentPage >= totalPages ? 'disabled style="opacity:0.4; pointer-events:none;"' : ''} onclick="Dashboard.loadHistory(${currentPage + 1})">
                Next <i data-lucide="chevron-right" class="icon-xs"></i>
            </button>
        `;

        pagination.innerHTML = html;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    },

    renderVideoCard(v) {
        const thumbUrl = v.thumbnail_url || '';
        const isComplete = v.status === 'completed' && Boolean(v.video_path || v.video_url);
        const isDraft = v.status === 'draft' || (v.status === 'completed' && !v.video_path && !v.video_url);
        const isFailed = v.status === 'failed';
        const isCancelled = v.status === 'cancelled';
        const isRendering = ['rendering', 'pending', 'assets', 'audio', 'generating', 'processing', 'queued'].includes(v.status);
        const ratio = v.aspect_ratio || '16:9';
        const isPortrait = ratio === '9:16';
        const titleText = v.title || v.topic || 'Untitled Video';

        let displayStatus = v.status;
        let statusBadgeClass = 'status-pending';
        let statusBadgeStyle = 'background:rgba(56,189,248,0.15); color:#38BDF8; border:1px solid rgba(56,189,248,0.3);';

        if (isComplete) {
            displayStatus = 'Ready';
            statusBadgeClass = 'status-completed';
            statusBadgeStyle = 'background:rgba(16,185,129,0.15); color:var(--success); border:1px solid rgba(16,185,129,0.3);';
        } else if (isRendering) {
            displayStatus = `Rendering ${v.progress || 0}%`;
            statusBadgeClass = 'status-rendering';
            statusBadgeStyle = 'background:rgba(190,255,0,0.15); color:var(--primary); border:1px solid rgba(190,255,0,0.3);';
        } else if (isFailed) {
            displayStatus = 'Failed';
            statusBadgeClass = 'status-failed';
            statusBadgeStyle = 'background:rgba(239,68,68,0.15); color:var(--danger); border:1px solid rgba(239,68,68,0.3);';
        } else if (isDraft) {
            displayStatus = 'Draft';
            statusBadgeClass = 'status-draft';
            statusBadgeStyle = 'background:rgba(148,163,184,0.15); color:var(--text-muted); border:1px solid rgba(148,163,184,0.3);';
        }

        const clickHandler = isComplete
            ? `Dashboard.playVideo('${v.video_url}', '${escapeHtml(titleText.replace(/'/g, "\\'"))}', '${v.id}', '${v.duration ? formatDuration(v.duration) : ''}', '${ratio}')`
            : `window.location.href='editor?id=${v.id}'`;

        let thumbMarkup = '';
        if (thumbUrl) {
            thumbMarkup = `
                <img src="${thumbUrl}" alt="${escapeHtml(titleText)}" class="video-thumb-img" loading="lazy" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                <div style="display:none; width:100%; height:100%; flex-direction:column; align-items:center; justify-content:center; background:linear-gradient(135deg, #12151E, #0A0C14); color:var(--text-muted); gap:8px;">
                    <i data-lucide="video" class="icon-lg" style="color:var(--primary); opacity:0.6;"></i>
                    <span style="font-size:0.75rem; font-weight:600; opacity:0.8;">VidPulse Studio</span>
                </div>
            `;
        } else {
            thumbMarkup = `
                <div style="width:100%; height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; background:linear-gradient(135deg, #12151E, #0A0C14); color:var(--text-muted); gap:8px;">
                    <i data-lucide="${isRendering ? 'loader' : 'video'}" class="icon-lg ${isRendering ? 'animate-spin' : ''}" style="color:var(--primary); opacity:0.6;"></i>
                    <span style="font-size:0.75rem; font-weight:600; opacity:0.8;">${isRendering ? 'Rendering Cloud Job...' : 'VidPulse AI'}</span>
                </div>
            `;
        }

        return `
        <div class="video-card" id="vcard-${v.id}" data-folder="${v.folder_id || ''}">
            <!-- Thumbnail Container -->
            <div class="video-thumb-container ${isPortrait ? 'portrait' : ''}" onclick="${clickHandler}">
                ${thumbMarkup}
                
                <!-- Status Badge -->
                <div class="video-badge-top-left">
                    <span class="badge" style="${statusBadgeStyle} font-size:0.68rem; font-weight:700; padding:2px 8px; border-radius:999px;">
                        ${displayStatus}
                    </span>
                </div>

                <!-- Aspect Ratio Badge -->
                <div class="video-badge-top-right">
                    <span class="badge" style="background:rgba(0,0,0,0.65); color:#fff; border:1px solid rgba(255,255,255,0.15); font-size:0.65rem; font-weight:700; padding:2px 6px; border-radius:4px; font-family:var(--font-mono);">
                        ${ratio}
                    </span>
                </div>

                <!-- Duration Badge -->
                ${v.duration ? `
                    <div class="video-badge-bottom-right">
                        <span class="badge" style="background:rgba(0,0,0,0.75); color:#fff; font-size:0.68rem; font-weight:700; padding:2px 6px; border-radius:4px; font-family:var(--font-mono);">
                            ${formatDuration(v.duration)}
                        </span>
                    </div>
                ` : ''}

                <!-- Overlay with Play Icon -->
                <div class="video-thumb-overlay">
                    <div class="video-thumb-play-btn">
                        <i data-lucide="${isComplete ? 'play' : (isRendering ? 'loader' : 'edit-3')}" class="icon-sm ${isRendering ? 'animate-spin' : ''}"></i>
                    </div>
                </div>
            </div>

            <!-- Card Body & Metadata -->
            <div class="video-card-body">
                <div>
                    <div class="vl-title-row"><h3 class="video-card-title" title="${escapeHtml(titleText)}">${escapeHtml(titleText)}</h3>${VideoLibrary.cardTools(v.id)}</div>
                    <div class="video-card-meta">
                        <span class="video-card-meta-item"><i data-lucide="calendar" class="icon-xs"></i> ${formatDate(v.created_at)}</span>
                        ${v.file_size ? `<span class="video-card-meta-item"><i data-lucide="hard-drive" class="icon-xs"></i> ${formatBytes(v.file_size)}</span>` : ''}
                    </div>
                </div>

                ${isRendering ? `
                    <div style="margin-top:0.25rem;">
                        <div style="display:flex; justify-content:space-between; font-size:0.7rem; color:var(--text-secondary); margin-bottom:4px;">
                            <span>Encoding video...</span>
                            <span style="color:var(--primary); font-weight:700;" id="hist-pct-${v.id}">${v.progress || 0}%</span>
                        </div>
                        <div class="progress-bar-wrapper" style="height:5px;">
                            <div class="progress-bar-fill" id="hist-bar-${v.id}" style="width:${v.progress || 0}%; transition:width 0.4s ease;"></div>
                        </div>
                    </div>
                ` : ''}

                <!-- Action Button Row -->
                <div class="video-card-actions">
                    ${isComplete ? `
                        <button type="button" class="btn btn-primary btn-sm" style="flex:1.5; justify-content:center; gap:4px; font-weight:700;" 
                                onclick="Dashboard.playVideo('${v.video_url}', '${escapeHtml(titleText.replace(/'/g, "\\'"))}', '${v.id}', '${v.duration ? formatDuration(v.duration) : ''}', '${ratio}')">
                            <i data-lucide="play" class="icon-xs"></i> Play
                        </button>
                        <a href="${v.video_url}" download="${(v.title || v.topic || 'video').replace(/[^a-zA-Z0-9_-]/g, '_')}.mp4" class="btn btn-ghost btn-sm" style="border:1px solid var(--border); justify-content:center; gap:4px;" title="Download MP4">
                            <i data-lucide="download" class="icon-xs"></i>
                        </a>
                        <button type="button" class="btn btn-ghost btn-sm" style="border:1px solid var(--border); justify-content:center; gap:4px;" onclick="Dashboard.copyVideoLink('${v.video_url}')" title="Copy Link">
                            <i data-lucide="link" class="icon-xs"></i>
                        </button>
                        <a href="editor?id=${v.id}" class="btn btn-ghost btn-sm" style="border:1px solid var(--border); justify-content:center; gap:4px;" title="Edit in Studio">
                            <i data-lucide="edit-3" class="icon-xs"></i>
                        </a>
                        <button type="button" class="btn btn-ghost btn-sm" style="border:1px solid var(--border); color:var(--danger); justify-content:center; gap:4px;" onclick="Dashboard.deleteVideo('${v.id}')" title="Delete Video">
                            <i data-lucide="trash-2" class="icon-xs"></i>
                        </button>
                    ` : (isRendering ? `
                        <a href="editor?id=${v.id}" class="btn btn-primary btn-sm" style="flex:1; justify-content:center; gap:4px; font-size:0.75rem;">
                            <i data-lucide="edit-3" class="icon-xs"></i> Open Studio
                        </a>
                        <button type="button" class="btn btn-danger btn-sm" onclick="Dashboard.cancelJob('${v.id}')" style="font-size:0.75rem; padding:0 10px;">Stop</button>
                        <button type="button" class="btn btn-ghost btn-sm" onclick="Dashboard.openLogsModal('${v.id}')" style="border:1px solid var(--border);" title="View Logs"><i data-lucide="terminal" class="icon-xs"></i></button>
                    ` : `
                        <a href="editor?id=${v.id}" class="btn btn-primary btn-sm" style="flex:1.5; justify-content:center; gap:4px; font-weight:700; font-size:0.78rem;">
                            <i data-lucide="edit-3" class="icon-xs"></i> Edit & Render
                        </a>
                        <button type="button" class="btn btn-ghost btn-sm" onclick="Dashboard.resumeVideo('${v.id}')" style="border:1px solid var(--border); justify-content:center; gap:4px; font-size:0.75rem;" title="Render Now">
                            <i data-lucide="play" class="icon-xs"></i>
                        </button>
                        <button type="button" class="btn btn-ghost btn-sm" style="border:1px solid var(--border); color:var(--danger);" onclick="Dashboard.deleteVideo('${v.id}')" title="Delete">
                            <i data-lucide="trash-2" class="icon-xs"></i>
                        </button>
                    `)}
                </div>
            </div>
        </div>`;
    },

    async deleteVideo(videoId) {
        if (!confirm('Delete this video? This will remove all rendered video files and cannot be undone.')) return;
        try {
            await apiDelete(`/api/history.php?video_id=${videoId}`);
            document.getElementById(`vcard-${videoId}`)?.remove();
            Toast.success('Video deleted successfully');
            // Check if grid is now empty
            const remaining = document.querySelectorAll('#history-grid .video-card');
            if (remaining.length === 0) {
                this.loadHistory(this.historyPage > 1 ? this.historyPage - 1 : 1);
            }
        } catch (e) {
            Toast.error(e.message);
        }
    },

    async cancelJob(videoId) {
        if (!confirm('Stop and cancel this video rendering job?')) return;
        try {
            const res = await apiPost('/api/cancel.php', { video_id: videoId });
            if (res && res.success !== false) {
                Toast.success('Video rendering job cancelled.');
                this.loadHistory(this.historyPage || 1);
            } else {
                Toast.error(res.error || 'Failed to cancel job');
            }
        } catch (e) {
            Toast.error(e.message || 'Failed to cancel job');
        }
    },

    playVideo(videoUrl, title, videoId, duration = '', ratio = '16:9') {
        this.currentPlayingVideoUrl = videoUrl;
        
        // Priority 1: Modern video-preview-modal
        const modernModal = document.getElementById('video-preview-modal');
        const modernVideo = document.getElementById('video-modal-player');
        const modernTitle = document.getElementById('video-modal-title');
        const modernMeta  = document.getElementById('video-modal-meta');
        const modernDown  = document.getElementById('btn-modal-download');
        const modernEdit  = document.getElementById('btn-modal-open-editor');

        if (modernModal && modernVideo) {
            if (modernTitle) modernTitle.textContent = title || 'Video Player';
            if (modernMeta)  modernMeta.textContent = `High Definition MP4 • ${ratio} ${duration ? '• ' + duration : ''}`;
            if (modernDown) {
                modernDown.href = videoUrl;
                modernDown.download = `${(title || 'video').replace(/[^a-zA-Z0-9_-]/g, '_')}.mp4`;
            }
            if (modernEdit) {
                modernEdit.href = `editor?id=${videoId}`;
            }

            modernVideo.src = videoUrl;
            modernVideo.load();
            modernModal.classList.remove('hidden');
            document.body.style.overflow = 'hidden';
            modernVideo.play().catch(() => {});
            if (typeof lucide !== 'undefined') lucide.createIcons();
            return;
        }

        // Fallback for older modal element if present
        const modal = document.getElementById('video-player-modal');
        const videoEl = document.getElementById('video-player-el');
        const titleEl = document.getElementById('video-player-title');
        if (modal && videoEl) {
            if (titleEl) titleEl.textContent = title || 'Video Preview';
            videoEl.src = videoUrl;
            videoEl.load();
            modal.classList.remove('hidden');
            document.body.style.overflow = 'hidden';
            videoEl.play().catch(() => {});
        }
    },

    closeVideoModal(event) {
        if (event && event.target && event.target.id !== 'video-preview-modal' && event.target.id !== 'video-player-modal' && !event.target.closest('.btn-icon')) {
            return;
        }

        const modernModal = document.getElementById('video-preview-modal');
        const modernVideo = document.getElementById('video-modal-player');
        if (modernVideo) {
            modernVideo.pause();
            modernVideo.src = '';
        }
        if (modernModal) modernModal.classList.add('hidden');

        const legacyModal = document.getElementById('video-player-modal');
        const legacyVideo = document.getElementById('video-player-el');
        if (legacyVideo) {
            legacyVideo.pause();
            legacyVideo.src = '';
        }
        if (legacyModal) legacyModal.classList.add('hidden');

        document.body.style.overflow = '';
    },

    copyVideoLink(url) {
        if (!url) return;
        const fullUrl = url.startsWith('http') ? url : (window.location.origin + url);
        navigator.clipboard.writeText(fullUrl).then(() => {
            Toast.success('Video link copied to clipboard!');
        }).catch(() => {
            prompt('Copy video link:', fullUrl);
        });
    },

    copyVideoLinkFromModal() {
        if (this.currentPlayingVideoUrl) {
            this.copyVideoLink(this.currentPlayingVideoUrl);
        }
    },

    async loadJobs() {
        const container = document.getElementById('jobs-grid');
        const empty = document.getElementById('jobs-empty');
        if (!container) return;

        try {
            const data = await apiGet(`/api/history.php?page=1&limit=50`);
            const videos = data.videos || [];
            const activeJobs = videos.filter(v => ['pending', 'processing', 'rendering', 'queued', 'assets', 'audio'].includes(v.status));
            this.updateJobsBadge(activeJobs.length);

            if (activeJobs.length === 0) {
                container.innerHTML = '';
                if (empty) empty.classList.remove('hidden');
                // clear all polling intervals if no active jobs
                Object.keys(this.pollingIntervals).forEach(id => {
                    clearInterval(this.pollingIntervals[id]);
                    delete this.pollingIntervals[id];
                });
                return;
            }

            if (empty) empty.classList.add('hidden');
            container.innerHTML = activeJobs.map(v => this.renderJobCard(v)).join('');

            // Automatically register Lucide icons if available
            if (typeof lucide !== 'undefined') lucide.createIcons();

            // Start polling for active jobs
            activeJobs.forEach(v => {
                if (!this.pollingIntervals[v.id]) {
                    this.startPolling(v.id);
                }
            });

        } catch (e) {
            console.error('Jobs load error:', e.message);
        }
    },

    renderJobCard(v) {
        const displayStatus = v.status || 'pending';
        const statusBadge = `<span class="video-status-badge status-${displayStatus}" id="job-status-${v.id}">${displayStatus}</span>`;
        const thumbBg = v.thumbnail_url 
            ? `<img src="${v.thumbnail_url}" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0.35; filter:blur(1px);" alt="">
               <div style="position:absolute; inset:0; background:linear-gradient(180deg, rgba(6,7,10,0.2) 0%, rgba(6,7,10,0.85) 100%);"></div>`
            : '';
        const stepLabel = displayStatus === 'pending' ? 'Initializing Studio Engine...' 
            : (displayStatus === 'assets' ? 'Fetching Scene Images...' 
            : (displayStatus === 'audio' ? 'Synthesizing Voiceovers...' 
            : (displayStatus === 'rendering' ? 'Rendering Final Video...' : 'Generating Video...')));

        return `
        <div class="video-card job-card-active" id="job-card-${v.id}">
            <div class="video-thumb" style="height:165px; display:flex; flex-direction:column; align-items:center; justify-content:center; background:linear-gradient(135deg, #0E1118 0%, #06070B 100%); position:relative; overflow:hidden;">
                ${thumbBg}
                ${statusBadge}
                <div style="position:relative; z-index:3; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; text-align:center; padding:0 1rem;">
                    <div class="spinner" id="job-spinner-${v.id}" style="width:34px; height:34px; border-width:3px; border-top-color:var(--primary); box-shadow:0 0 16px rgba(190,255,0,0.25);"></div>
                    <div>
                        <div style="font-size:0.75rem; font-weight:700; color:#F1F5F9; letter-spacing:0.02em;" id="job-step-label-${v.id}">${stepLabel}</div>
                        <div style="font-size:0.68rem; font-family:var(--font-mono); color:var(--primary); font-weight:700; margin-top:2px;" id="job-pct-label-${v.id}">${v.progress || 0}%</div>
                    </div>
                </div>
            </div>
            <div class="video-info">
                <div class="video-title truncate" title="${v.topic}">${v.topic}</div>
                <div class="video-meta">
                    <span>${formatDate(v.created_at)}</span>
                    <span>${v.aspect_ratio || '16:9'}</span>
                </div>
                <div class="progress-bar-wrapper" style="margin-top:0.75rem; height:6px;">
                    <div class="progress-bar-fill" id="job-bar-${v.id}" style="width:${v.progress || 0}%; transition:width 0.4s ease;"></div>
                </div>
                <div class="video-actions" style="margin-top:0.75rem; display:flex; gap:8px;">
                    <button class="btn btn-primary btn-sm" onclick="Dashboard.openLogsModal('${v.id}')" style="flex:1; justify-content:center; gap:6px; font-weight:700;">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-terminal"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg> View Console
                    </button>
                    <button class="btn btn-danger btn-sm" onclick="Dashboard.cancelJob('${v.id}')" style="justify-content:center; padding:0 14px;">
                        Cancel
                    </button>
                </div>
            </div>
        </div>`;
    },

    /**
     * Follows one job until it is finished. Stops for good when the job is completed, failed,
     * cancelled, a draft or deleted, or the session is gone (401/404); waits longer after
     * errors (3s up to 30s) and pauses while the browser tab is hidden.
     */
    startPolling(videoId) {
        if (this.pollingIntervals[videoId]) return;
        const BASE = 3000, MAX = 30000;
        let delay = BASE;
        const stop = () => {
            clearTimeout(this.pollingIntervals[videoId]);
            delete this.pollingIntervals[videoId];
            if (this._pausedPolls) delete this._pausedPolls[videoId];
        };
        const schedule = (ms) => { this.pollingIntervals[videoId] = setTimeout(tick, ms); };
        const tick = async () => {
            if (!this.pollingIntervals[videoId]) return;   // stopped elsewhere
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                // Tab hidden: no requests until it is visible again
                this._pausedPolls = this._pausedPolls || {};
                this._pausedPolls[videoId] = tick;
                this.pollingIntervals[videoId] = -1;
                this.bindPollVisibility();
                return;
            }
            try {
                const data = await apiGet(`/api/status.php?video_id=${videoId}`);
                if (!this.pollingIntervals[videoId]) return;
                const v = data && data.video;
                if (!v) { stop(); return; }   // deleted
                delay = BASE;

                const pct = data.live_progress?.progress ?? v.progress ?? 0;
                const bar = document.getElementById(`job-bar-${videoId}`);
                const pctLabel = document.getElementById(`job-pct-label-${videoId}`);
                const stepLabel = document.getElementById(`job-step-label-${videoId}`);
                const statusBadge = document.getElementById(`job-status-${videoId}`);

                if (bar) bar.style.width = pct + '%';
                if (pctLabel) pctLabel.textContent = pct + '%';
                if (statusBadge) {
                    statusBadge.textContent = v.status;
                    statusBadge.className = `video-status-badge status-${v.status}`;
                }
                if (stepLabel) {
                    stepLabel.textContent = v.status === 'pending' ? 'Initializing Studio Engine...'
                        : (v.status === 'assets' ? 'Fetching Scene Images...'
                        : (v.status === 'audio' ? 'Synthesizing Voiceovers...'
                        : (v.status === 'rendering' ? 'Rendering Final Video...' : 'Generating Video...')));
                }
                const histBar = document.getElementById(`hist-bar-${videoId}`);
                const histPct = document.getElementById(`hist-pct-${videoId}`);
                if (histBar) histBar.style.width = pct + '%';
                if (histPct) histPct.textContent = pct + '%';

                if (['completed', 'failed', 'cancelled', 'draft', 'deleted'].includes(v.status)) {
                    stop();
                    this.loadJobs();
                    this.loadHistory();
                    if (v.status === 'failed') {
                        console.warn('[Jobs] Video failed:', videoId, v.error_message || '');
                        if (window.Toast) Toast.error(`Your video "${escapeHtml(v.title || v.topic || 'video')}" could not be finished. Please try again, or contact support if it keeps happening.`);
                    }
                    return;
                }
            } catch (e) {
                const msg = String((e && e.message) || '');
                if ((e && (e.status === 401 || e.status === 404 || e.sessionExpired)) || /not found|unauthori[sz]ed|session expired/i.test(msg)) {
                    stop();
                    return;
                }
                delay = Math.min(MAX, delay * 2);   // server busy or offline: ask less often
            }
            if (this.pollingIntervals[videoId]) schedule(delay);
        };
        schedule(BASE);
    },

    /** Resumes paused job polling when the tab becomes visible again (one listener for all jobs) */
    bindPollVisibility() {
        if (this._pollVisibilityBound || typeof document === 'undefined') return;
        this._pollVisibilityBound = true;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible' || !this._pausedPolls) return;
            const paused = this._pausedPolls;
            this._pausedPolls = {};
            Object.keys(paused).forEach(id => {
                if (this.pollingIntervals[id] === -1) this.pollingIntervals[id] = setTimeout(paused[id], 250);
            });
        });
    },

    openLogsModal(videoId) {
        this.activeLogJobId = videoId;
        const modal = document.getElementById('job-logs-modal');
        if (modal) modal.classList.remove('hidden');

        // Rapid logs polling interval
        if (this.logPollingInterval) clearInterval(this.logPollingInterval);
        this.logPollingInterval = setInterval(() => this.pollJobLogs(videoId), 2000);
        this.pollJobLogs(videoId);
    },

    async pollJobLogs(videoId) {
        if (this.activeLogJobId !== videoId) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

        try {
            const data = await apiGet(`/api/status.php?video_id=${videoId}`);
            const v = data && data.video;
            if (!v) {
                clearInterval(this.logPollingInterval);
                this.logPollingInterval = null;
                return;
            }
            const lp = data.live_progress;
            const logs = data.logs || [];

            const pct = lp?.progress ?? v.progress ?? 0;
            const topic = v.topic || 'Generating video...';

            document.getElementById('modal-job-topic').textContent = topic.length > 50 ? topic.slice(0, 47) + '...' : topic;
            document.getElementById('modal-job-id').textContent = `ID: ${videoId}`;
            document.getElementById('modal-job-pct').textContent = pct + '%';
            document.getElementById('modal-job-bar').style.width = pct + '%';

            // Visual Timeline Rendering
            const timelineEl = document.getElementById('modal-job-timeline');
            if (timelineEl) {
                const td = data.timeline_data || [];
                if (td.length > 0) {
                    let html = '';
                    td.forEach(scene => {
                        let badges = '';
                        if (scene.search_terms && scene.search_terms.length > 0) {
                            badges = `<div class="visual-timeline-badges">` +
                                scene.search_terms.map(t => `<span class="timeline-badge">${t}</span>`).join('') +
                                `</div>`;
                        }
                        let imageHtml = '';
                        if (scene.image_url) {
                            imageHtml = `<img src="${scene.image_url}" class="visual-timeline-image" alt="Scene ${scene.scene_number}">`;
                        }

                        html += `
                        <div class="visual-timeline-item">
                            <div class="visual-timeline-step">${scene.scene_number}</div>
                            <div class="visual-timeline-content">
                                <div class="visual-timeline-narration">"${scene.narration}"</div>
                                ${scene.meta_account ? `<div style="font-size:0.7rem; color:#60a5fa; margin-top:2px; margin-bottom:4px; font-weight:500;">Meta AI Account: ${scene.meta_account}</div>` : ''}
                                ${badges}
                                ${imageHtml}
                            </div>
                        </div>`;
                    });

                    // Only update if content changed to avoid scrolling jumps
                    if (timelineEl.innerHTML !== html) {
                        timelineEl.innerHTML = html;
                        timelineEl.scrollTop = timelineEl.scrollHeight;
                    }
                } else if (pct > 5) {
                    timelineEl.innerHTML = `<div class="text-muted" style="font-size:0.8rem; text-align:center; padding:1rem"><div class="spinner" style="margin:0 auto 10px; width:24px; height:24px"></div>Writing script...</div>`;
                }
            }

            const consoleEl = document.getElementById('modal-job-console');
            if (consoleEl) {
                if (logs.length > 0) {
                    const newHtml = logs.map(l => `<div>${l}</div>`).join('');
                    if (consoleEl.innerHTML !== newHtml) {
                        consoleEl.innerHTML = newHtml;
                        consoleEl.scrollTop = consoleEl.scrollHeight;
                    }
                } else {
                    consoleEl.innerHTML = `<div style="color:var(--text-muted)">Connecting to background shell...<br>Waiting for standard outputs...</div>`;
                }
            }

            // If job completed or failed, close polling and reload views
            if (['completed', 'failed', 'cancelled', 'draft', 'deleted'].includes(v.status)) {
                clearInterval(this.logPollingInterval);
                this.logPollingInterval = null;
                // Reload jobs & history
                this.loadJobs();
                this.loadHistory();
            }

        } catch (e) {
            console.warn('Logs poll error:', e && e.message);
            if (e && (e.status === 401 || e.status === 404 || e.sessionExpired)) {
                clearInterval(this.logPollingInterval);
                this.logPollingInterval = null;
            }
        }
    },

    closeLogsModal() {
        this.activeLogJobId = null;
        if (this.logPollingInterval) {
            clearInterval(this.logPollingInterval);
            this.logPollingInterval = null;
        }
        const modal = document.getElementById('job-logs-modal');
        if (modal) modal.classList.add('hidden');
    },
    // ==========================================
    // PREMIUM CUSTOM SELECT & VOICE SELECT ENGINE
    // ==========================================
    buildCustomSelect(selectEl) {
        if (!selectEl || selectEl.tagName !== 'SELECT' || !selectEl.options || selectEl.options.length === 0) return;
        if (selectEl.id === 'template-select' || selectEl.id === 'image-duration-select') return;

        // Remove existing custom dropdown wrapper to avoid duplicates
        let container = selectEl.parentElement.querySelector('.custom-select-container');
        if (container) container.remove();

        selectEl.style.display = 'none';

        container = document.createElement('div');
        container.className = 'custom-select-container';

        const trigger = document.createElement('div');
        trigger.className = 'custom-select-trigger';

        const activeOption = (selectEl.selectedIndex >= 0 ? selectEl.options[selectEl.selectedIndex] : null) || selectEl.options[0];
        trigger.textContent = activeOption ? activeOption.textContent : 'Select...';

        const optionsContainer = document.createElement('div');
        optionsContainer.className = 'custom-select-options';

        Array.from(selectEl.options).forEach(opt => {
            const optDiv = document.createElement('div');
            optDiv.className = 'custom-select-option' + (opt.selected ? ' selected' : '');
            optDiv.textContent = opt.textContent;
            optDiv.dataset.value = opt.value;

            optDiv.addEventListener('click', (e) => {
                e.stopPropagation();
                selectEl.value = opt.value;
                trigger.textContent = opt.textContent;

                container.querySelectorAll('.custom-select-option').forEach(d => d.classList.remove('selected'));
                optDiv.classList.add('selected');

                container.classList.remove('open');

                // Dispatch change event to the native select
                selectEl.dispatchEvent(new Event('change'));
            });

            optionsContainer.appendChild(optDiv);
        });

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            document.querySelectorAll('.custom-select-container, .voice-selector-container').forEach(c => {
                if (c !== container) c.classList.remove('open');
            });
            container.classList.toggle('open');
        });

        // Close when clicking anywhere outside
        document.addEventListener('click', (e) => {
            if (!container.contains(e.target)) {
                container.classList.remove('open');
            }
        });

        // Follow the native select when code changes it (preset cards, saved presets)
        selectEl._syncCustom = () => {
            const opt = selectEl.options[selectEl.selectedIndex];
            if (opt) trigger.textContent = opt.textContent;
            optionsContainer.querySelectorAll('.custom-select-option').forEach(d => d.classList.toggle('selected', d.dataset.value === selectEl.value));
        };
        if (!selectEl.dataset.customSync) {
            selectEl.dataset.customSync = '1';
            selectEl.addEventListener('change', () => selectEl._syncCustom && selectEl._syncCustom());
        }

        container.appendChild(trigger);
        container.appendChild(optionsContainer);
        selectEl.parentElement.appendChild(container);
    },

    activeAudio: null,
    activeAudioBtn: null,

    /**
     * Voices for a locale from the server; the desktop app adds its built-in Microsoft neural voices
     * (fast, generated several scenes at once) at the top of the list
     */
    async fetchVoices(locale) {
        const desktop = !!(window.electronAPI && window.electronAPI.listEdgeVoices);
        // Website: every active provider it can run; desktop: Speechma from the server, Edge built in
        const query = `/api/voices.php?action=voices&locale=${encodeURIComponent(locale || 'en-US')}&provider=${desktop ? 'speechma' : 'all'}`;
        const server = await apiGet(query).catch(() => null);
        const list = (Array.isArray(server?.voices) ? server.voices : []).map(v => ({ ...v, provider: v.provider || 'speechma' }));
        this.voiceProviders = server?.providers || { primary: 'speechma', secondary: 'edge', enabled: ['speechma', 'edge', 'tiktok', 'gvids'] };
        if (!desktop) return { voices: list };

        // Desktop: active providers it can run, the admin's primary first
        const enabled = this.voiceProviders.enabled || [this.voiceProviders.primary, this.voiceProviders.secondary];
        // TikTok and Google Vids are desktop-only engines: available whenever the bridge is there,
        // regardless of the admin's provider list
        const local = ['tiktok', 'gvids'].filter(p => !!window.electronAPI[p === 'tiktok' ? 'tiktokVoices' : 'gvidsVoices']);
        const order = [...new Set([this.voiceProviders.primary, this.voiceProviders.secondary, ...enabled, ...local])]
            .filter(p => (p === 'speechma' || p === 'edge' || p === 'heygen' ? enabled.includes(p) : local.includes(p)));
        if (!order.length) order.push('speechma');
        let edge = [];
        if (order.includes('edge')) {
            try { edge = await window.electronAPI.listEdgeVoices(locale || 'all'); } catch (e) {}
        }
        // HeyGen voices are voiced through the server (the token never leaves it)
        let heygen = [];
        if (order.includes('heygen')) {
            const hg = await apiGet(`/api/voices.php?action=voices&locale=${encodeURIComponent(locale || 'en-US')}&provider=heygen`).catch(() => null);
            heygen = Array.isArray(hg?.voices) ? hg.voices : [];
        }
        // TikTok / Google Vids voices come from the desktop bridges (account cookies on this PC);
        // with no connected account (or a missing/expired session) the provider tab stays with a hint
        const hints = {};
        let tiktok = [];
        if (order.includes('tiktok')) {
            try {
                const res = await window.electronAPI.tiktokVoices();
                const vs = (res && res.ok && Array.isArray(res.voices)) ? res.voices : [];
                tiktok = vs.map(v => ({ ...v, provider: 'tiktok', sample_url: `tiktok:${v.voice_id}` }));
                if (!tiktok.length) hints.tiktok = 'Connect a TikTok account in Connect Accounts to see its voices.';
            } catch (e) { hints.tiktok = 'Connect a TikTok account in Connect Accounts to see its voices.'; }
        }
        let gvids = [];
        if (order.includes('gvids')) {
            try {
                const res = await window.electronAPI.gvidsVoices();
                const vs = (res && res.ok && Array.isArray(res.voices)) ? res.voices : [];
                gvids = vs.map(v => ({ ...v, provider: 'gvids', sample_url: `gvids:${v.voice_id}` }));
                if (!gvids.length) hints.gvids = 'Connect a Google Vids account in Connect Accounts to see its voices.';
            } catch (e) { hints.gvids = 'Connect a Google Vids account in Connect Accounts to see its voices.'; }
        }
        const groups = { speechma: list, edge, heygen, tiktok, gvids };
        // The same Microsoft voice can come from Speechma and from the built-in Edge engine (e.g. Asad,
        // Uzma): keep one card, the built-in (faster) one
        const seen = new Set();
        const keyOf = (v) => `${String(v.name || '').trim().toLowerCase()}|${String(v.locale || '').toLowerCase()}|${/female/i.test(v.gender || '') ? 'f' : 'm'}`;
        const ranked = ['edge', ...order.filter(p => p !== 'edge')];
        const keep = new Set();
        for (const p of ranked) for (const v of (groups[p] || [])) {
            const k = keyOf(v);
            if (!v.name || !v.locale || !seen.has(k)) { seen.add(k); keep.add(v); }
        }
        return { voices: order.flatMap(p => groups[p]).filter(v => keep.has(v)), providerHints: hints };
    },

    PROVIDER_LABELS: { speechma: 'Speechma', edge: 'Microsoft Edge', voicedelta: 'Voice Delta', heygen: 'HeyGen', tiktok: 'TikTok', gvids: 'Google Vids' },

    LOCALE_LABELS: {
        'en-US': 'English (US)', 'en-GB': 'English (UK)', 'en-AU': 'English (Australia)', 'en-CA': 'English (Canada)',
        'en-IN': 'English (India)', 'ur-PK': 'Urdu (Pakistan)', 'hi-IN': 'Hindi (India)', 'ar-SA': 'Arabic (Saudi Arabia)',
        'es-ES': 'Spanish (Spain)', 'es-MX': 'Spanish (Mexico)', 'fr-FR': 'French (France)', 'de-DE': 'German (Germany)',
        'it-IT': 'Italian (Italy)', 'ja-JP': 'Japanese (Japan)', 'ko-KR': 'Korean (South Korea)', 'zh-CN': 'Chinese (Mandarin)',
        'pt-BR': 'Portuguese (Brazil)', 'pt-PT': 'Portuguese (Portugal)', 'tr-TR': 'Turkish (Turkey)', 'ru-RU': 'Russian (Russia)',
        'id-ID': 'Indonesian (Indonesia)', 'bn-BD': 'Bengali (Bangladesh)', 'pa-IN': 'Punjabi (India)', 'ta-IN': 'Tamil (India)',
        'te-IN': 'Telugu (India)', 'mr-IN': 'Marathi (India)', 'gu-IN': 'Gujarati (India)', 'fa-IR': 'Persian (Iran)',
        'nl-NL': 'Dutch (Netherlands)', 'pl-PL': 'Polish (Poland)', 'sv-SE': 'Swedish (Sweden)', 'th-TH': 'Thai (Thailand)',
        'vi-VN': 'Vietnamese (Vietnam)', 'uk-UA': 'Ukrainian (Ukraine)', 'el-GR': 'Greek (Greece)', 'he-IL': 'Hebrew (Israel)',
        'ro-RO': 'Romanian (Romania)', 'hu-HU': 'Hungarian (Hungary)', 'cs-CZ': 'Czech (Czechia)', 'da-DK': 'Danish (Denmark)',
        'fi-FI': 'Finnish (Finland)', 'nb-NO': 'Norwegian (Norway)', 'ms-MY': 'Malay (Malaysia)', 'fil-PH': 'Filipino (Philippines)',
        'af-ZA': 'Afrikaans (South Africa)', 'sw-KE': 'Swahili (Kenya)'
    },

    /**
     * Inline voice browser: current voice with preview, language, search, gender filter and a
     * grid of voice cards. The hidden #voice-select / #language-select stay the source of truth.
     */
    buildCustomVoiceSelector(selectEl, initialVoices, initialHints) {
        if (!selectEl) return;
        let voices = initialVoices || [];
        // Providers that are connected but have no voices yet (e.g. no TikTok account): keep the
        // tab visible with a hint instead of hiding it
        let providerHints = initialHints || {};
        const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const localeName = (code) => this.LOCALE_LABELS[code] || code || '';
        const isMale = (v) => /male/i.test(v.gender || '') && !/female/i.test(v.gender || '');
        // Generated-letter avatar services are drawn locally instead (HeyGen alone has thousands of voices):
        // one neutral circle with the initial
        const realAvatar = (v) => v.avatar_url && !/ui-avatars\.com/i.test(v.avatar_url);
        const avatar = (v, cls) => realAvatar(v)
            ? `<img class="${cls}" src="${esc(v.avatar_url)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">`
            : `<span class="${cls} vs-avatar-neutral">${esc((v.name || 'V')[0])}</span>`;
        const genderLabel = (v) => isMale(v) ? 'Male' : (/female/i.test(v.gender || '') ? 'Female' : (v.gender || 'Neural'));

        selectEl.style.display = 'none';
        const oldPopover = selectEl.parentElement.querySelector('.voice-selector-container');
        if (oldPopover) oldPopover.remove();
        let studio = document.getElementById('voice-studio');
        if (!studio) {
            studio = document.createElement('div');
            studio.id = 'voice-studio';
            selectEl.parentElement.appendChild(studio);
        }
        studio.className = 'vs';

        const locales = (this.availableLocales && this.availableLocales.length ? this.availableLocales : Object.keys(this.LOCALE_LABELS))
            .filter(l => l && String(l).toLowerCase() !== 'all');
        const popular = ['en-US', 'en-GB', 'ur-PK', 'hi-IN', 'ar-SA', 'es-ES', 'fr-FR', 'de-DE'].filter(l => locales.includes(l));
        const others = locales.filter(l => !popular.includes(l)).sort((a, b) => localeName(a).localeCompare(localeName(b)));
        const current = this.currentLocale || 'en-US';

        studio.innerHTML = `
            <div class="vs-current"></div>
            <div class="vs-toolbar">
                <label class="vs-field vs-lang-field">
                    <i data-lucide="globe"></i>
                    <select class="vs-lang">
                        <option value="all">All languages</option>
                        <optgroup label="Popular">${popular.map(l => `<option value="${l}">${esc(localeName(l))}</option>`).join('')}</optgroup>
                        <optgroup label="More languages">${others.map(l => `<option value="${l}">${esc(localeName(l))}</option>`).join('')}</optgroup>
                    </select>
                </label>
                <label class="vs-field vs-search-field">
                    <i data-lucide="search"></i>
                    <input type="text" class="vs-search" placeholder="Search voices...">
                </label>
                <div class="vs-seg" role="tablist">
                    <button type="button" data-gender="all" class="is-active">All</button>
                    <button type="button" data-gender="male">Male</button>
                    <button type="button" data-gender="female">Female</button>
                </div>
            </div>
            <div class="vs-providers" role="tablist"></div>
            <div class="vs-grid"></div>
            <div class="vs-foot"><span class="vs-count"></span><span>Tip: press <i data-lucide="play" class="vs-inline-icon"></i> to hear a voice before choosing it.</span></div>`;

        const langSel = studio.querySelector('.vs-lang');
        const search = studio.querySelector('.vs-search');
        const grid = studio.querySelector('.vs-grid');
        const count = studio.querySelector('.vs-count');
        const currentBox = studio.querySelector('.vs-current');
        // A page can show the selected voice in its own side panel
        const currentSlot = document.getElementById('voice-current-slot');
        if (currentSlot) {
            currentSlot.innerHTML = '';
            currentSlot.appendChild(currentBox);
        }
        const qAll = (sel) => [...studio.querySelectorAll(sel), ...(studio.contains(currentBox) ? [] : currentBox.querySelectorAll(sel))];
        langSel.value = (this.voiceListLocale && this.voiceListLocale !== 'all' && locales.includes(this.voiceListLocale)) ? this.voiceListLocale : 'all';
        let gender = 'all';
        let query = '';
        let providerFilter = 'all';
        const providerBar = studio.querySelector('.vs-providers');
        const renderProviders = () => {
            const present = [...new Set([...voices.map(v => v.provider || 'speechma'), ...Object.keys(providerHints)])];
            if (!present.includes(providerFilter)) providerFilter = 'all';
            providerBar.style.display = present.length > 1 ? '' : 'none';
            const count = (p) => voices.filter(v => p === 'all' || (v.provider || 'speechma') === p).length;
            providerBar.innerHTML = ['all', ...present].map(p => `<button type="button" data-provider="${p}" class="${p === providerFilter ? 'is-active' : ''}">${p === 'all' ? 'All providers' : esc(this.PROVIDER_LABELS[p] || p)} <span>${count(p)}</span></button>`).join('');
            providerBar.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
                providerFilter = b.dataset.provider;
                renderProviders();
                renderGrid();
            }));
        };

        const stopPreview = () => {
            if (this.activeAudio) this.activeAudio.pause();
            this.activeAudio = null;
            qAll('.is-playing').forEach(b => b.classList.remove('is-playing'));
        };
        const playPreview = async (v, btn) => {
            if (!v.sample_url) return;
            let url;
            if (/^(tiktok|gvids):/.test(v.sample_url)) {
                // These previews are synthesized by the desktop engine (takes a few seconds)
                const api = v.sample_url.startsWith('tiktok:') ? window.electronAPI.tiktokPreview : window.electronAPI.gvidsPreview;
                if (!api) return;
                btn.classList.add('is-playing');
                const res = await api({ voiceId: v.voice_id }).catch(() => null);
                if (!res || !res.ok || !res.path) {
                    btn.classList.remove('is-playing');
                    if (window.Toast) Toast.error('Could not generate this preview. Check the account connection and try again.');
                    return;
                }
                url = (window.DesktopAdapter && DesktopAdapter.fileUrl) ? DesktopAdapter.fileUrl(res.path) : res.path;
            } else {
                url = /^https?:\/\//.test(v.sample_url) ? v.sample_url : resolveUrl(v.sample_url);
                if (v.sample_url.startsWith('edge:')) {
                    if (!window.electronAPI || !window.electronAPI.previewVoice) return;
                    url = await window.electronAPI.previewVoice(v.voice_id, v.name).catch(() => null);
                    if (!url) { btn.classList.remove('is-playing'); return; }
                }
            }
            const again = this.activeAudio && this.activeAudio.dataset?.voice === v.voice_id && !this.activeAudio.paused;
            stopPreview();
            if (again) return;
            const audio = new Audio(url);
            audio.dataset.voice = v.voice_id;
            this.activeAudio = audio;
            qAll(`[data-play="${CSS.escape(v.voice_id)}"]`).forEach(b => b.classList.add('is-playing'));
            audio.onended = stopPreview;
            audio.play().catch(stopPreview);
        };

        const renderCurrent = () => {
            const v = voices.find(x => x.voice_id === selectEl.value) || voices[0];
            if (!v) { currentBox.innerHTML = '<span class="vs-empty">No voice selected</span>'; return; }
            currentBox.innerHTML = `
                ${avatar(v, 'vs-avatar vs-avatar-lg')}
                <div class="vs-current-meta">
                    <span class="vs-kicker">Selected voice</span>
                    <span class="vs-current-name">${esc(v.name || v.voice_id)}</span>
                    <span class="vs-sub">${esc(genderLabel(v))} · ${esc(localeName(v.locale) || v.locale || '')}</span>
                    <span class="vs-sub vs-current-provider">${esc(this.PROVIDER_LABELS[v.provider || 'speechma'] || v.provider || '')}</span>
                </div>
                ${v.sample_url ? `<button type="button" class="vs-preview" data-play="${esc(v.voice_id)}"><i data-lucide="play"></i><i data-lucide="pause"></i><span>Preview</span></button>` : ''}`;
            const btn = currentBox.querySelector('.vs-preview');
            if (btn) btn.addEventListener('click', () => playPreview(v, btn));
            if (typeof lucide !== 'undefined') lucide.createIcons();
        };

        // Long lists (HeyGen: 3,500+ voices in English) are drawn a page at a time
        const PAGE = 60;
        let list = [];
        let shown = 0;
        const byId = () => {
            if (byId.src !== voices) { byId.src = voices; byId.map = new Map(voices.map(v => [v.voice_id, v])); }
            return byId.map;
        };
        const cardHtml = (v) => `
                <div class="vs-card${v.voice_id === selectEl.value ? ' is-selected' : ''}" data-id="${esc(v.voice_id)}" role="button" tabindex="0">
                    ${avatar(v, 'vs-avatar')}
                    <span class="vs-card-meta">
                        <span class="vs-name">${esc(v.name || v.voice_id)}${v.provider === 'edge' ? ' <span class="vs-badge" title="Microsoft neural voice: fastest, generated several scenes at once">Fast</span>' : ''}</span>
                        <span class="vs-sub vs-card-sub">${[this.PROVIDER_LABELS[v.provider || 'speechma'] || v.provider, isMale(v) ? 'Male' : 'Female', (v.locale || '').split('-')[1] || v.locale].filter(Boolean).map(esc).join(' · ')}</span>
                    </span>
                    ${v.sample_url ? `<button type="button" class="vs-play" data-play="${esc(v.voice_id)}" title="Listen"><i data-lucide="play"></i><i data-lucide="pause"></i></button>` : ''}
                </div>`;
        const showMore = () => {
            const next = list.slice(shown, shown + PAGE);
            shown += next.length;
            grid.querySelector('.vs-more')?.remove();
            grid.insertAdjacentHTML('beforeend', next.map(cardHtml).join('')
                + (shown < list.length ? `<button type="button" class="vs-more btn btn-ghost btn-sm" style="grid-column:1/-1; justify-self:center; border:1px solid var(--border);">Show more voices (${list.length - shown} more)</button>` : ''));
            if (typeof lucide !== 'undefined') lucide.createIcons();
        };
        const chooseCard = (card) => {
            const v = byId().get(card.dataset.id);
            if (!v) return;
            selectEl.value = v.voice_id;
            grid.querySelectorAll('.vs-card.is-selected').forEach(c => c.classList.remove('is-selected'));
            card.classList.add('is-selected');
            if (v.locale) {
                this.currentLocale = v.locale;
                const ls = document.getElementById('language-select');
                if (ls) ls.value = v.locale;
            }
            renderCurrent();
            selectEl.dispatchEvent(new Event('change'));
        };
        grid.addEventListener('click', (e) => {
            if (e.target.closest('.vs-more')) return showMore();
            const play = e.target.closest('.vs-play');
            const card = e.target.closest('.vs-card');
            if (!card) return;
            if (play) { e.stopPropagation(); const v = byId().get(card.dataset.id); if (v) playPreview(v, play); return; }
            chooseCard(card);
        });
        grid.addEventListener('keydown', (e) => {
            const card = e.target.closest('.vs-card');
            if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); chooseCard(card); }
        });

        const renderGrid = () => {
            list = voices.filter(v => {
                const g = (v.gender || '').toLowerCase();
                const okGender = (gender === 'all' || (gender === 'male' ? isMale(v) : g.includes('female')))
                    && (providerFilter === 'all' || (v.provider || 'speechma') === providerFilter);
                const hay = `${v.name} ${v.voice_id} ${v.locale} ${localeName(v.locale)} ${v.gender}`.toLowerCase();
                return okGender && (!query || hay.includes(query));
            });
            count.textContent = `${list.length} voice${list.length === 1 ? '' : 's'}`;
            if (!list.length) {
                const hint = providerHints[providerFilter];
                if (hint) { grid.innerHTML = `<div class="vs-empty">${esc(hint)}</div>`; return; }
                const desktopOnly = !voices.length && !window.electronAPI && (this.voiceProviders?.enabled || []).includes('edge');
                const url = String(window.desktopDownloadUrl || '/downloads/VidPulse-AI-Setup.exe');
                grid.innerHTML = desktopOnly
                    ? `<div class="vs-empty" style="flex-direction:column; gap:10px;">Microsoft Edge voices are available in the VidPulse desktop app.<a class="btn btn-primary btn-sm" href="${esc(url)}" download>Download the desktop app</a></div>`
                    : '<div class="vs-empty">No voices match. Try another language or clear the search.</div>';
                return;
            }
            // The chosen voice stays visible at the top
            const sel = list.findIndex(v => v.voice_id === selectEl.value);
            if (sel >= PAGE) list.unshift(list.splice(sel, 1)[0]);
            grid.innerHTML = '';
            grid.scrollTop = 0;
            shown = 0;
            showMore();
        };

        langSel.addEventListener('change', async () => {
            const locale = langSel.value;
            this.voiceListLocale = locale;
            stopPreview();
            grid.innerHTML = '<div class="vs-empty"><span class="vs-spinner"></span> Loading voices...</div>';
            try {
                const res = await this.fetchVoices(locale);
                voices = res?.voices || [];
                providerHints = res?.providerHints || {};
                selectEl.innerHTML = voices.map(v => `<option value="${esc(v.voice_id)}">${esc(v.name)} (${esc(v.gender || 'Neural')})</option>`).join('');
                if (locale !== 'all') {
                    this.currentLocale = locale;
                    const ls = document.getElementById('language-select');
                    if (ls) ls.value = locale;
                }
                if (voices[0]) {
                    selectEl.value = voices[0].voice_id;
                    selectEl.dispatchEvent(new Event('change'));
                }
                renderProviders();
                renderCurrent();
                renderGrid();
            } catch (e) {
                grid.innerHTML = '<div class="vs-empty">Could not load voices. Check your connection and try again.</div>';
            }
        });
        let searchTimer = null;
        search.addEventListener('input', () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => { query = search.value.toLowerCase().trim(); renderGrid(); }, 180);
        });
        studio.querySelectorAll('.vs-seg button').forEach(b => b.addEventListener('click', () => {
            studio.querySelectorAll('.vs-seg button').forEach(x => x.classList.toggle('is-active', x === b));
            gender = b.dataset.gender;
            renderGrid();
        }));

        renderProviders();
        renderCurrent();
        renderGrid();
    },

    playVoicePreview(sampleUrl, btnEl) {
        if (this.activeAudio && this.activeAudioBtn === btnEl) {
            this.activeAudio.pause();
            btnEl.classList.remove('playing');
            btnEl.innerHTML = `<i data-lucide="play" style="width:10px;height:10px;"></i>`;
            this.activeAudio = null;
            this.activeAudioBtn = null;
            if (typeof lucide !== 'undefined') lucide.createIcons();
            return;
        }

        if (this.activeAudio) {
            this.activeAudio.pause();
            if (this.activeAudioBtn) {
                this.activeAudioBtn.classList.remove('playing');
                this.activeAudioBtn.innerHTML = `<i data-lucide="play" style="width:10px;height:10px;"></i>`;
            }
        }

        const audio = new Audio(sampleUrl);
        btnEl.classList.add('playing');
        btnEl.innerHTML = `<i data-lucide="pause" style="width:10px;height:10px;"></i>`;
        if (typeof lucide !== 'undefined') lucide.createIcons();

        audio.play();

        this.activeAudio = audio;
        this.activeAudioBtn = btnEl;

        audio.addEventListener('ended', () => {
            btnEl.classList.remove('playing');
            btnEl.innerHTML = `<i data-lucide="play" style="width:10px;height:10px;"></i>`;
            if (this.activeAudio === audio) {
                this.activeAudio = null;
                this.activeAudioBtn = null;
            }
            if (typeof lucide !== 'undefined') lucide.createIcons();
        });

        audio.addEventListener('error', () => {
            btnEl.classList.remove('playing');
            btnEl.innerHTML = `<i data-lucide="play" style="width:10px;height:10px;"></i>`;
            Toast.error('Failed to load voice sample preview.');
            if (this.activeAudio === audio) {
                this.activeAudio = null;
                this.activeAudioBtn = null;
            }
            if (typeof lucide !== 'undefined') lucide.createIcons();
        });
    },

    // =========================================================================
    // BULLETPROOF JSON PARSING & REPAIR (MATCHING EXTENSION ENGINE)
    // =========================================================================

    repairJsonStrings(jsonStr) {
        let result = '';
        let i = 0;
        const len = jsonStr.length;

        const getNextNonWhitespaceChar = (idx) => {
            while (idx < len) {
                const char = jsonStr[idx];
                if (char !== ' ' && char !== '\t' && char !== '\n' && char !== '\r') {
                    return char;
                }
                idx++;
            }
            return null;
        };

        while (i < len) {
            const char = jsonStr[i];
            if (char === '"') {
                let startIdx = i;
                let currentIdx = i + 1;
                let trueClosingIdx = -1;

                while (currentIdx < len) {
                    const c = jsonStr[currentIdx];
                    if (c === '\\') {
                        currentIdx += 2;
                        continue;
                    }
                    if (c === '"') {
                        const nextChar = getNextNonWhitespaceChar(currentIdx + 1);
                        if (nextChar === null || nextChar === '}' || nextChar === ']' || nextChar === ':') {
                            trueClosingIdx = currentIdx;
                            break;
                        }
                        if (nextChar === ',') {
                            const commaIdx = jsonStr.indexOf(',', currentIdx + 1);
                            const charAfterComma = getNextNonWhitespaceChar(commaIdx + 1);
                            if (charAfterComma === '"') {
                                const nextText = jsonStr.substring(commaIdx + 1).trim();
                                let isNextKey = false;
                                const knownKeys = [
                                    "context_anchor", "entities", "recurring_objects", "setting",
                                    "recurring_subjects_needing_disambiguation", "scenes", "scene_number",
                                    "narration", "visual_description", "search_terms", "highlight_words",
                                    "duration", "script"
                                ];
                                for (const key of knownKeys) {
                                    if (nextText.startsWith(`"${key}"`)) {
                                        isNextKey = true;
                                        break;
                                    }
                                }
                                if (isNextKey) {
                                    trueClosingIdx = currentIdx;
                                    break;
                                }
                                trueClosingIdx = currentIdx;
                                break;
                            } else if (charAfterComma !== null) {
                                trueClosingIdx = currentIdx;
                                break;
                            }
                        }
                    }
                    currentIdx++;
                }

                if (trueClosingIdx !== -1) {
                    const innerContent = jsonStr.substring(startIdx + 1, trueClosingIdx);
                    let escapedContent = '';
                    for (let j = 0; j < innerContent.length; j++) {
                        if (innerContent[j] === '"') {
                            let backslashCount = 0;
                            let k = j - 1;
                            while (k >= 0 && innerContent[k] === '\\') {
                                backslashCount++;
                                k--;
                            }
                            if (backslashCount % 2 === 0) {
                                escapedContent += '\\"';
                            } else {
                                escapedContent += '"';
                            }
                        } else {
                            escapedContent += innerContent[j];
                        }
                    }
                    result += '"' + escapedContent + '"';
                    i = trueClosingIdx + 1;
                } else {
                    result += char;
                    i++;
                }
            } else {
                result += char;
                i++;
            }
        }
        return result;
    },

    parseJsonPayload(rawText) {
        if (!rawText || !rawText.trim()) return null;
        let cleaned = rawText.trim();

        // 1. Strip markdown code fences (e.g. ```json ... ``` or ``` ... ```)
        cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

        // 2. Extract bounding brackets
        const matchObj = cleaned.match(/\{[\s\S]*\}/);
        const matchArr = cleaned.match(/\[[\s\S]*\]/);

        let candidate = cleaned;
        if (matchObj && matchArr) {
            candidate = cleaned.indexOf('{') < cleaned.indexOf('[') ? matchObj[0] : matchArr[0];
        } else if (matchObj) {
            candidate = matchObj[0];
        } else if (matchArr) {
            candidate = matchArr[0];
        }

        // 3. Try standard parse first
        try {
            const parsed = JSON.parse(candidate);
            return this.normalizeParsedJson(parsed);
        } catch (e1) {
            // 4. Try parse after unescaped quote repair
            try {
                const repaired = this.repairJsonStrings(candidate);
                const parsed = JSON.parse(repaired);
                return this.normalizeParsedJson(parsed);
            } catch (e2) {
                // 5. Try lenient trailing comma cleanup
                try {
                    const noTrailing = candidate.replace(/,\s*([\]}])/g, '$1');
                    const repaired = this.repairJsonStrings(noTrailing);
                    const parsed = JSON.parse(repaired);
                    return this.normalizeParsedJson(parsed);
                } catch (e3) {
                    throw new Error(e1.message || 'Invalid JSON format');
                }
            }
        }
    },

    normalizeParsedJson(parsed) {
        if (!parsed) return null;

        if (Array.isArray(parsed)) {
            const scenes = parsed.map((s, idx) => ({
                scene_number: s.scene_number !== undefined ? s.scene_number : idx + 1,
                narration: s.narration || '',
                visual_description: s.visual_description || '',
                search_terms: Array.isArray(s.search_terms) ? s.search_terms : (s.search_terms ? [s.search_terms] : (s.visual_description ? [s.visual_description] : [])),
                highlight_words: Array.isArray(s.highlight_words) ? s.highlight_words : [],
                duration: parseFloat(s.duration) || 0
            }));
            return {
                scenes: scenes,
                script: scenes.map(s => s.narration).filter(Boolean).join(' ')
            };
        }

        if (typeof parsed === 'object') {
            let rawScenes = parsed.scenes;
            if (!Array.isArray(rawScenes)) {
                if (parsed.scene_number !== undefined && parsed.narration !== undefined) {
                    rawScenes = [parsed];
                } else {
                    throw new Error('Missing "scenes" array in JSON');
                }
            }

            const scenes = rawScenes.map((s, idx) => ({
                scene_number: s.scene_number !== undefined ? s.scene_number : idx + 1,
                narration: s.narration || '',
                visual_description: s.visual_description || '',
                search_terms: Array.isArray(s.search_terms) ? s.search_terms : (s.search_terms ? [s.search_terms] : (s.visual_description ? [s.visual_description] : [])),
                highlight_words: Array.isArray(s.highlight_words) ? s.highlight_words : [],
                duration: parseFloat(s.duration) || 0
            }));

            const script = parsed.script || scenes.map(s => s.narration).filter(Boolean).join(' ');

            return {
                scenes: scenes,
                script: script
            };
        }

        throw new Error('JSON root must be an object with "scenes" or an array of scenes');
    },

    // ==========================================
    // REWARDS & REFERRALS: ended (VidPulse is sold as time-based licenses).
    // Kept as no-ops so any old onclick handlers or callers stay harmless.
    // ==========================================
    getTaskPlatformIcon() { return ''; },
    async loadRewards() {},
    copyReferralLink() {},
    openProofModal() {},
    closeProofModal() {
        const m = document.getElementById('task-proof-modal');
        if (m) m.classList.add('hidden');
    },
    onProofFileSelected() {},
    async submitTaskProof(event) {
        if (event && event.preventDefault) event.preventDefault();
    },
};

// The wizard's caption gallery must not wait for the license/session flow that starts
// Dashboard.init(). Paint the built-ins as soon as the DOM is there; init() will replace them
// with the server list when it eventually runs (primeCaptionPresets never overwrites a list).
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        try { window.Dashboard.primeCaptionPresets(); } catch (e) {
            console.warn('[Dashboard] Could not paint built-in caption styles:', e && e.message);
        }
    });
} else {
    try { window.Dashboard.primeCaptionPresets(); } catch (e) {
        console.warn('[Dashboard] Could not paint built-in caption styles:', e && e.message);
    }
}
