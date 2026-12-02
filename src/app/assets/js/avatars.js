/**
 * VidPulse AI Desktop - Presenter avatar on the create page
 *  - "Avatar Video" mode (step 1): the user's own recorded avatar video. Its voice becomes the voiceover
 *    and the script; the video runs in step with it.
 *  - Any other mode (step 3): an optional looping presenter, either one of the admin's clips (downloaded
 *    once when used, then kept on this PC) or the user's own short clip.
 *  - Placement: card or full-height strip, left or right.
 */

// Presenter timing: the clip is shown for the first 4 seconds at 0:00, then for 4 seconds
// every 40 seconds. Only the picture is used; the narration is never touched.
const AVATAR_STORAGE = { layout: 'vp_avatar_layout', choice: 'vp_avatar_choice' };
const AVATAR_TIMING = { introSeconds: 4, repeatSeconds: 40 };
const AVATAR_HELPER = 'The presenter appears for the first 4 seconds at the start, then for 4 seconds every 40 seconds (0:40, 1:20, …). The clip is muted and your narration stays unchanged.';

const AvatarPicker = {
    mode: 'script',
    ownVideoPath: null,
    presets: [],
    presetsLoaded: false,
    choice: { kind: 'none' },   // { kind: 'none' } | { kind: 'preset', avatar } | { kind: 'preset', id } | { kind: 'custom', path, name }
    layout: 'card_right',
    LAYOUTS: ['card_right', 'card_left', 'strip_right', 'strip_left'],

    init() {
        const $ = (id) => document.getElementById(id);
        try {
            const saved = localStorage.getItem(AVATAR_STORAGE.layout);
            if (this.LAYOUTS.includes(saved)) this.layout = saved;
        } catch (e) { /* storage unavailable */ }
        this.restoreChoice();
        if (!window.electronAPI || !window.electronAPI.selectVideoFile) return;

        const pickOwn = () => this.pickOwnVideo();
        $('avatar-own-drop')?.addEventListener('click', pickOwn);
        $('avatar-own-drop')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickOwn(); } });
        $('avatar-own-change')?.addEventListener('click', pickOwn);
        document.querySelectorAll('#avatar-layouts .av-layout').forEach(b => b.addEventListener('click', () => this.setLayout(b.dataset.layout)));
        this.render();
    },

    fileUrl(p) {
        return 'file:///' + String(p).replace(/\\/g, '/').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:');
    },

    esc(t) {
        return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    },

    // ------------------------------------------------------------------
    // Session persistence (local paths/names only — never a token or cookie)
    // ------------------------------------------------------------------

    /** Keep only the safe, known shape of a saved presenter choice. */
    sanitizeChoice(value) {
        if (!value || typeof value !== 'object') return null;
        if (value.kind === 'none') return { kind: 'none' };
        if (value.kind === 'custom') {
            const p = typeof value.path === 'string' ? value.path.trim() : '';
            if (!p || /^[a-z][a-z0-9+.-]*:\/\//i.test(p)) return null;
            const n = typeof value.name === 'string' && value.name.trim()
                ? value.name.trim() : (p.split(/[\\/]/).pop() || 'Avatar clip');
            return { kind: 'custom', path: p, name: n };
        }
        if (value.kind === 'preset') {
            const id = (value.id !== undefined && value.id !== null) ? value.id
                : (value.avatar && value.avatar.id !== undefined ? value.avatar.id : null);
            if ((typeof id !== 'string' && typeof id !== 'number') || id === '') return null;
            return { kind: 'preset', id };
        }
        return null;
    },

    restoreChoice() {
        let raw = null;
        try { raw = localStorage.getItem(AVATAR_STORAGE.choice); } catch (e) { return; }
        if (!raw) return;
        try {
            const restored = this.sanitizeChoice(JSON.parse(raw));
            if (restored) this.choice = restored;
        } catch (e) { /* corrupt saved choice: keep the safe default */ }
    },

    saveChoice() {
        try {
            const c = this.choice;
            let saved = { kind: 'none' };
            if (c.kind === 'custom') saved = { kind: 'custom', path: c.path, name: c.name };
            else if (c.kind === 'preset') {
                const id = (c.avatar && c.avatar.id !== undefined) ? c.avatar.id : c.id;
                if (id !== undefined && id !== null) saved = { kind: 'preset', id };
            }
            localStorage.setItem(AVATAR_STORAGE.choice, JSON.stringify(saved));
        } catch (e) { /* storage unavailable */ }
    },

    /** Resolve a restored preset id against the freshly loaded admin catalogue. */
    presetAvatar() {
        const c = this.choice;
        if (!c || c.kind !== 'preset') return null;
        if (c.avatar && c.avatar.id !== undefined) return c.avatar;
        const id = c.id;
        return id === undefined ? null : (this.presets.find(a => String(a.id) === String(id)) || null);
    },

    /**
     * Apply the channel's saved avatar clip as the custom script-mode presenter.
     * Safe to call before the DOM (or even the create page) exists: it only updates state,
     * and re-renders when the picker is actually on screen.
     */
    applyChannelAvatar({ path, name, enabled } = {}) {
        const clip = typeof path === 'string' ? path.trim() : '';
        const on = enabled === true || (enabled === undefined && !!clip);
        if (on && clip && !/^[a-z][a-z0-9+.-]*:\/\//i.test(clip)) {
            const label = (typeof name === 'string' && name.trim()) ? name.trim() : (clip.split(/[\\/]/).pop() || 'Avatar clip');
            this.choice = { kind: 'custom', path: clip, name: label };
        } else {
            this.choice = { kind: 'none' };
        }
        this.saveChoice();
        this.renderIfReady();
        return this.choice;
    },

    renderIfReady() {
        try {
            if (typeof document !== 'undefined' && document.getElementById('avatar-card')) this.render();
        } catch (e) { /* a missing page must never break state updates */ }
    },

    onModeChange(mode) {
        this.mode = mode;
        this.render();
    },

    // ------------------------------------------------------------------
    // Own avatar video (step 1)
    // ------------------------------------------------------------------

    async pickOwnVideo() {
        const file = await window.electronAPI.selectVideoFile();
        if (!file) return;
        const info = await window.electronAPI.avatarProbe(file);
        if (!info || info.error || !info.hasVideo) return Toast.error('This file is not a readable video.');
        if (!info.hasAudio) return Toast.error('This video has no sound. The avatar video must contain the spoken voiceover.');
        this.ownVideoPath = file;
        const name = file.split(/[\\/]/).pop();
        const mins = Math.floor(info.duration / 60);
        const secs = Math.round(info.duration % 60);
        document.getElementById('avatar-own-drop').style.display = 'none';
        document.getElementById('avatar-own-result').style.display = 'flex';
        document.getElementById('avatar-own-name').textContent = name;
        document.getElementById('avatar-own-meta').textContent = `${mins}:${String(secs).padStart(2, '0')} · ${info.width}x${info.height}${info.width > info.height ? ' · wide video: cut to 9:16 from the center' : ''}`;
        const prev = document.getElementById('avatar-own-preview');
        prev.src = this.fileUrl(file);
        prev.play().catch(() => {});
        Toast.success('Avatar video attached');
        this.render();
    },

    // ------------------------------------------------------------------
    // Step 3: choice and placement
    // ------------------------------------------------------------------

    async loadPresets() {
        this.presetsLoaded = true;
        try {
            // The engine lists avatars with this session's token
            if (window.Auth && Auth.token && window.electronAPI.saveAuth) await window.electronAPI.saveAuth(Auth.token, Auth.user);
            const res = await window.electronAPI.avatarsList();
            this.presets = res && res.ok ? res.avatars : [];
            if (res && !res.ok) console.warn('[Avatars]', res.message);
        } catch (e) {
            this.presets = [];
        }
        if (this.choice.kind === 'preset' && !this.choice.avatar) {
            const a = this.presetAvatar();
            if (a) this.choice.avatar = a;
            else { this.choice = { kind: 'none' }; this.saveChoice(); } // stale saved id: not a usable presenter
        }
        this.render();
    },

    render() {
        const own = this.mode === 'avatar';
        const card = document.getElementById('avatar-card');
        if (!card) return;
        const choiceWrap = document.getElementById('avatar-choice-wrap');
        const summary = document.getElementById('avatar-own-summary');
        const layoutWrap = document.getElementById('avatar-layout-wrap');
        const desc = document.getElementById('avatar-card-desc');

        if (own) {
            choiceWrap.style.display = 'none';
            summary.style.display = 'flex';
            desc.textContent = 'Your avatar video speaks the whole video';
            summary.innerHTML = this.ownVideoPath
                ? `<video src="${this.esc(this.fileUrl(this.ownVideoPath))}#t=1" muted preload="metadata"></video><div><b style="color:#fff;">${this.esc(this.ownVideoPath.split(/[\\/]/).pop())}</b><br>Runs in step with its own voice. Pick where it sits below.</div>`
                : '<div>Choose your avatar video in step 1.</div>';
            layoutWrap.style.display = '';
        } else {
            choiceWrap.style.display = '';
            summary.style.display = 'none';
            desc.textContent = AVATAR_HELPER;
            if (!this.presetsLoaded) this.loadPresets();
            this.renderGrid();
            layoutWrap.style.display = this.choice.kind === 'none' ? 'none' : '';
            // The static hint lives in index.html; keep it in sync with the real timing.
            const hint = choiceWrap && choiceWrap.lastElementChild;
            if (hint && hint.children.length === 0) hint.textContent = AVATAR_HELPER;
        }
        document.querySelectorAll('#avatar-layouts .av-layout').forEach(b => b.classList.toggle('is-selected', b.dataset.layout === this.layout));
        if (window.lucide) window.lucide.createIcons();
    },

    renderGrid() {
        const grid = document.getElementById('avatar-grid');
        if (!grid) return;
        const sel = this.choice;
        const selPreset = sel.kind === 'preset' ? (sel.avatar || null) : null;
        const items = [
            `<button type="button" class="av-item${sel.kind === 'none' ? ' is-selected' : ''}" data-kind="none"><span class="av-thumb"><i data-lucide="user-x"></i></span><span class="av-name">No avatar</span></button>`,
            ...this.presets.map(a => {
                const src = a.localPath ? this.fileUrl(a.localPath) : a.url;
                return `<button type="button" class="av-item${selPreset && String(selPreset.id) === String(a.id) ? ' is-selected' : ''}" data-kind="preset" data-id="${a.id}" title="${this.esc(a.name)}">
                    <video src="${this.esc(src)}#t=1" muted loop playsinline preload="metadata"></video>
                    <span class="av-name">${this.esc(a.name)}</span></button>`;
            }),
            `<button type="button" class="av-item${sel.kind === 'custom' ? ' is-selected' : ''}" data-kind="custom" title="First 4 seconds at the start, then 4 seconds every 40 seconds (muted)">
                ${sel.kind === 'custom' ? `<video src="${this.esc(this.fileUrl(sel.path))}#t=1" muted loop playsinline preload="metadata"></video><span class="av-badge">Yours</span>` : '<span class="av-thumb"><i data-lucide="upload"></i></span>'}
                <span class="av-name">${sel.kind === 'custom' ? this.esc(sel.name) : 'My own clip'}</span></button>`,
        ];
        grid.innerHTML = items.join('');
        grid.querySelectorAll('.av-item').forEach(btn => {
            const v = btn.querySelector('video');
            if (v) {
                btn.addEventListener('mouseenter', () => v.play().catch(() => {}));
                btn.addEventListener('mouseleave', () => v.pause());
            }
            btn.addEventListener('click', () => this.choose(btn.dataset.kind, btn.dataset.id));
        });
    },

    async choose(kind, id) {
        if (kind === 'none') this.choice = { kind: 'none' };
        if (kind === 'preset') {
            const avatar = this.presets.find(a => String(a.id) === String(id));
            if (avatar) this.choice = { kind: 'preset', avatar };
        }
        if (kind === 'custom') {
            const file = await window.electronAPI.selectVideoFile();
            if (!file) return;
            const info = await window.electronAPI.avatarProbe(file);
            if (!info || info.error || !info.hasVideo) return Toast.error('This file is not a readable video.');
            this.choice = { kind: 'custom', path: file, name: file.split(/[\\/]/).pop() };
            if (info.duration > 4) Toast.info('Only the first 4 seconds are used, at the start and then every 40 seconds.');
        }
        this.saveChoice();
        this.render();
    },

    setLayout(layout) {
        if (!this.LAYOUTS.includes(layout)) return;
        this.layout = layout;
        try { localStorage.setItem(AVATAR_STORAGE.layout, layout); } catch (e) { /* storage unavailable */ }
        this.render();
    },

    // ------------------------------------------------------------------
    // Used when a video starts
    // ------------------------------------------------------------------

    /**
     * Avatar fields for the job. An admin avatar is downloaded here the first time it is used.
     * Throws with a message for the user when the avatar cannot be prepared.
     */
    async payloadFields() {
        const timing = { windowed: true, introSeconds: AVATAR_TIMING.introSeconds, repeatSeconds: AVATAR_TIMING.repeatSeconds, enabled: true };
        if (this.mode === 'avatar') {
            if (!this.ownVideoPath) throw new Error('Choose your avatar video first.');
            // This clip supplies the narration and runs in step with it: never window it.
            return {
                avatar_video_path: this.ownVideoPath,
                avatar: { path: this.ownVideoPath, loop: false, layout: this.layout, name: this.ownVideoPath.split(/[\\/]/).pop(), windowed: false }
            };
        }
        if (this.choice.kind === 'custom') {
            return { avatar: { path: this.choice.path, loop: true, layout: this.layout, name: this.choice.name, ...timing } };
        }
        if (this.choice.kind === 'preset') {
            const a = this.presetAvatar();
            if (!a) throw new Error('The saved presenter preset is no longer available. Please choose an avatar again.');
            if (!a.localPath) Toast.info(`Downloading the avatar "${a.name}"...`);
            const res = await window.electronAPI.avatarLocal(a);
            if (!res || !res.ok) throw new Error(`The avatar could not be downloaded: ${(res && res.message) || 'unknown error'}`);
            a.localPath = res.path;
            return { avatar: { path: res.path, loop: true, layout: this.layout, name: a.name, id: a.id, ...timing } };
        }
        return { avatar: null };
    }
};

window.AvatarPicker = AvatarPicker;
document.addEventListener('DOMContentLoaded', () => AvatarPicker.init());
