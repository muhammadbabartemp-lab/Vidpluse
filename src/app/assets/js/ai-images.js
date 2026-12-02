/**
 * VidPulse AI Desktop - AI Images (Google Flow) on the create page
 * Shown when "AI Images" is one of the picture sources:
 *  - the Google Flow account: status, connect with cookies (step-by-step help), check, disconnect
 *  - picture styles: built-in presets from the admin and the user's own; the chosen style's instruction
 *    is added to every AI image prompt so all scenes share one look
 */

const AiImages = {
    presets: [],
    presetsLoaded: false,
    status: null,
    checking: false,

    init() {
        if (!window.electronAPI || !window.electronAPI.flowStatus) return;
        const $ = (id) => document.getElementById(id);
        // The picture-source cards and saved presets change this hidden field
        $('image-source-select')?.addEventListener('change', () => this.refreshPanel());
        $('image-preset-select')?.addEventListener('change', () => this.renderPresets());
        document.querySelectorAll('#visual-source-cards .visual-source-btn').forEach(b => b.addEventListener('click', () => setTimeout(() => this.refreshPanel(), 0)));

        if (window.electronAPI && typeof window.electronAPI.onFlowAccountUpdated === 'function') {
            window.electronAPI.onFlowAccountUpdated(() => {
                this.checkStatus(true);
            });
        }

        $('flow-connect-btn')?.addEventListener('click', () => this.openModal());
        $('flow-check-btn')?.addEventListener('click', () => this.checkStatus(true));
        $('flow-disconnect-btn')?.addEventListener('click', () => this.disconnect());
        $('flow-modal-close')?.addEventListener('click', () => this.closeModal());
        $('flow-modal-cancel')?.addEventListener('click', () => this.closeModal());
        $('flow-modal-connect')?.addEventListener('click', () => this.connect());
        $('btn-open-google-login')?.addEventListener('click', async (e) => {
            const loginBtn = e.currentTarget || $('btn-open-google-login');
            if (this.loginLaunching) return;
            if (!window.electronAPI || typeof window.electronAPI.flowLoginWindow !== 'function') {
                this.modalMessage('Google sign-in is not available in this version. Please paste your cookies instead.', 'err');
                return;
            }
            this.loginLaunching = true;
            if (loginBtn) loginBtn.disabled = true;
            this.modalMessage('Launching Google Chrome... Sign in with your Google account to connect.', 'warn');
            // Closing the window clears the paused job: remember it now so it can be resumed
            const resumingJobId = this.resumingJobId;
            try {
                const res = await window.electronAPI.flowLoginWindow();
                if (res && res.ok) {
                    this.modalMessage('Google account connected successfully!', 'ok');
                    this.resumingJobId = null;
                    setTimeout(async () => {
                        this.closeModal();
                        this.checkStatus(true);
                        if (resumingJobId && window.DesktopAdapter && window.DesktopAdapter.resumeJob) {
                            try {
                                await window.DesktopAdapter.resumeJob(resumingJobId);
                                if (window.Toast) Toast.success('Resumed video generation with your Google account!');
                            } catch (err) {
                                console.warn('[AiImages] Resume failed:', err);
                                if (window.Toast) Toast.error('Your Google account is connected, but the video could not be resumed. Press Resume in My Jobs.');
                            }
                        }
                    }, 1000);
                } else {
                    this.modalMessage((res && res.message) || 'Login window closed or timed out.', 'err');
                }
            } catch (err) {
                console.warn('[AiImages] Google login failed:', err);
                this.modalMessage('Could not open the Google sign-in window. Please try again, or paste your cookies instead.', 'err');
            } finally {
                this.loginLaunching = false;
                if (loginBtn) loginBtn.disabled = false;
            }
        });
        $('flow-connect-modal')?.addEventListener('mousedown', (e) => { if (e.target.id === 'flow-connect-modal') this.closeModal(); });

        $('ai-style-new-btn')?.addEventListener('click', () => this.toggleStyleForm(true));
        $('ai-style-cancel')?.addEventListener('click', () => this.toggleStyleForm(false));
        $('ai-style-save')?.addEventListener('click', () => this.saveOwnStyle());

        // ROUND 26 — Visual style lock + character lock
        $('visual-style-lock')?.addEventListener('change', () => this.paintLocks());
        $('character-lock')?.addEventListener('change', () => this.paintLocks());
        $('character-lock-prompt')?.addEventListener('input', () => {
            try { localStorage.setItem('vp-character-prompt', $('character-lock-prompt').value); } catch (e) { /* storage optional */ }
        });
        $('character-lock-import')?.addEventListener('click', () => $('character-lock-image')?.click());
        $('character-lock-image')?.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) this.importPortrait(file);
            e.target.value = '';
        });
        $('character-lock-clear')?.addEventListener('click', () => this.clearPortrait());
        this.restoreLocks();
        // Paint built-in styles synchronously (no network), then replace them with the server's
        // list. The grid used to stay empty until the request finished - or forever if it failed.
        this.primePresets();
        Promise.resolve(this.loadPresets()).catch(() => {});
        this.refreshPanel();
    },

    // ------------------------------------------------------------------
    // ROUND 26 — locks: one look and one character across every AI visual
    // ------------------------------------------------------------------

    /** Restore saved lock settings without blocking first paint. */
    restoreLocks() {
        const $ = (id) => document.getElementById(id);
        try {
            const styleOn = localStorage.getItem('vp-visual-style-lock');
            if (styleOn !== null && $('visual-style-lock')) $('visual-style-lock').checked = styleOn === '1';
            const charOn = localStorage.getItem('vp-character-lock');
            if (charOn !== null && $('character-lock')) $('character-lock').checked = charOn === '1';
            const prompt = localStorage.getItem('vp-character-prompt');
            if (prompt !== null && $('character-lock-prompt')) $('character-lock-prompt').value = prompt;
        } catch (e) { /* storage optional */ }
        this.paintLocks();
        if (window.electronAPI && typeof window.electronAPI.characterLockImageGet === 'function') {
            window.electronAPI.characterLockImageGet().then((res) => {
                if (res && res.ok && res.path) {
                    this.characterImagePath = res.path;
                    const name = $('character-lock-file-name');
                    if (name) name.textContent = 'Reference portrait saved on this PC.';
                }
            }).catch(() => {});
        }
    },

    paintLocks() {
        const $ = (id) => document.getElementById(id);
        const style = $('visual-style-lock');
        const character = $('character-lock');
        const fields = $('character-lock-fields');
        const styleLabel = $('visual-style-lock-label');
        const charLabel = $('character-lock-label');
        if (styleLabel) styleLabel.classList.toggle('is-on', !!(style && style.checked));
        if (charLabel) charLabel.classList.toggle('is-on', !!(character && character.checked));
        if (fields) fields.hidden = !(character && character.checked);
        try {
            localStorage.setItem('vp-visual-style-lock', style && style.checked ? '1' : '0');
            localStorage.setItem('vp-character-lock', character && character.checked ? '1' : '0');
        } catch (e) { /* storage optional */ }
    },

    async importPortrait(file) {
        if (!/^image\/(png|jpeg|webp)$/i.test(file.type || '')) {
            if (window.Toast) Toast.error('Use a PNG, JPEG or WebP portrait.');
            return;
        }
        if (!window.electronAPI || typeof window.electronAPI.characterLockImageSave !== 'function') {
            if (window.Toast) Toast.error('Portrait import is available in the desktop app.');
            return;
        }
        try {
            const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(new Error('Could not read the image.'));
                reader.readAsDataURL(file);
            });
            const res = await window.electronAPI.characterLockImageSave({ dataUrl, name: file.name });
            if (!res || res.ok === false) throw new Error((res && res.error) || 'Could not save the portrait.');
            this.characterImagePath = res.path;
            this.characterPreviewData = dataUrl;
            const img = document.getElementById('character-lock-preview-img');
            if (img) { img.src = dataUrl; img.hidden = false; }
            const name = document.getElementById('character-lock-file-name');
            if (name) name.textContent = file.name;
            if (window.Toast) Toast.success('Reference portrait saved.');
        } catch (e) {
            if (window.Toast) Toast.error('Could not import portrait: ' + ((e && e.message) || e));
        }
    },

    async clearPortrait() {
        if (window.electronAPI && typeof window.electronAPI.characterLockImageClear === 'function') {
            await window.electronAPI.characterLockImageClear().catch(() => {});
        }
        this.characterImagePath = '';
        this.characterPreviewData = '';
        const img = document.getElementById('character-lock-preview-img');
        const name = document.getElementById('character-lock-file-name');
        if (img) { img.removeAttribute('src'); img.hidden = true; }
        if (name) name.textContent = '';
    },

    sources() {
        return String(document.getElementById('image-source-select')?.value || '').split(',').map(v => v.trim()).filter(Boolean);
    },

    /** AI pictures or AI video clips picked: the picture style applies to both */
    isActive() {
        const s = this.sources();
        return s.includes('ai_images') || s.includes('ai_videos');
    },

    /** Only AI pictures are drawn with the user's own Google Flow account */
    needsFlow() {
        return this.sources().includes('ai_images');
    },

    refreshPanel() {
        const panel = document.getElementById('ai-image-panel');
        if (!panel) return;
        const on = this.isActive();
        panel.style.display = on ? '' : 'none';
        if (!on) return;
        if (!this.presetsLoaded && !this._presetsLoading) this.loadPresets();
        // Dashboard.loadImagePresets() rebuilds the hidden select and can drop our
        // options: re-add them so the grid and the select stay in sync
        else if (this.presets.length) this.syncPresetsSelect();
        const flowRow = panel.querySelector('.ai-flow-row');
        if (flowRow) {
            // When pool is disabled OR account is personal (!status.is_pool):
            // Always show the row if needsFlow() is true (original behaviour).
            // When pool is enabled and active (status.is_pool):
            // Only show if exhausted and user has not connected personal cookies.
            const showRow = this.needsFlow() && (!this.status || !this.status.is_pool || (this.status.exhausted && !this.status.connected));
            flowRow.style.display = showRow ? '' : 'none';
        }
        if (this.needsFlow() && this.status === null && !this.checking) {
            this.checkStatus(false).then(s => {
                if (flowRow) flowRow.style.display = (this.needsFlow() && (!s || !s.is_pool || (s.exhausted && !s.connected))) ? '' : 'none';
            });
        }
    },

    // ------------------------------------------------------------------
    // Google Flow account
    // ------------------------------------------------------------------

    async checkStatus(force) {
        this.checking = true;
        this.renderStatus({ checking: true });
        try {
            this.status = await window.electronAPI.flowStatus(!!force);
        } catch (e) {
            this.status = { connected: false, message: e.message };
        } finally {
            this.checking = false;
        }
        this.renderStatus(this.status);
        return this.status;
    },

    renderStatus(s) {
        const dot = document.getElementById('flow-status-dot');
        const text = document.getElementById('flow-status-text');
        const connectBtn = document.getElementById('flow-connect-btn');
        const disc = document.getElementById('flow-disconnect-btn');
        const panel = document.getElementById('ai-image-panel');
        const flowRow = panel ? panel.querySelector('.ai-flow-row') : null;
        if (flowRow && s && !s.checking) {
            const showRow = this.needsFlow() && (!s.is_pool || (s.exhausted && !s.connected));
            flowRow.style.display = showRow ? '' : 'none';
        }
        if (!dot || !text) return;
        dot.className = 'ai-dot' + (s.checking ? '' : (s.connected ? ' ok' : ' bad'));
        if (s.checking) {
            text.textContent = 'Checking connection...';
        } else if (s.connected) {
            text.textContent = `Connected${s.email ? ' as ' + s.email : ''}. Visuals ready.`;
            if (connectBtn) connectBtn.querySelector('span').textContent = 'Switch Account';
            if (disc) disc.style.display = '';
        } else {
            text.textContent = s.message || 'Please connect your Google account in Settings to generate AI visuals.';
            if (connectBtn) connectBtn.querySelector('span').textContent = 'Connect your Google account';
            if (disc) disc.style.display = 'none';
        }
    },

    openModal(message) {
        this.resumingJobId = null;
        const modal = document.getElementById('flow-connect-modal');
        if (!modal) return;
        modal.style.display = 'flex';
        this.modalMessage(message || '', message ? 'err' : '');
        setTimeout(() => document.getElementById('flow-cookie-input')?.focus(), 50);
        if (window.lucide) window.lucide.createIcons();
    },

    openModalForResume(jobId) {
        this.resumingJobId = jobId;
        const modal = document.getElementById('flow-connect-modal');
        if (!modal) return;
        modal.style.display = 'flex';
        
        const titleEl = modal.querySelector('h4') || modal.querySelector('.modal-title');
        if (titleEl) titleEl.textContent = 'Add Google Account / Cookies';
        
        const introEl = modal.querySelector('.flow-modal-intro');
        if (introEl) introEl.innerHTML = 'All shared Google accounts have reached their daily limit for now. Please connect your Google account or paste cookies below to <b>resume your video immediately</b> from where it stopped.';
        
        const connectBtn = document.getElementById('flow-modal-connect');
        if (connectBtn) {
            connectBtn.innerHTML = '<i data-lucide="play" class="icon-xs"></i> Connect & Resume';
        }
        
        this.modalMessage('Connect your Google account or paste cookies and press "Connect & Resume".', 'warn');
        setTimeout(() => document.getElementById('flow-cookie-input')?.focus(), 50);
        if (window.lucide) window.lucide.createIcons();
    },

    closeModal() {
        this.resumingJobId = null;
        const modal = document.getElementById('flow-connect-modal');
        if (modal) modal.style.display = 'none';
        const titleEl = modal?.querySelector('h4');
        if (titleEl) titleEl.textContent = 'Connect your Google account';
        const introEl = modal?.querySelector('.flow-modal-intro');
        if (introEl) introEl.innerHTML = 'VidPulse generates ultra-fast bulk AI pictures using Gemini Neural Visual Studio. Connect your Google account once to enable automated rendering.';
        const connectBtn = document.getElementById('flow-modal-connect');
        if (connectBtn) connectBtn.innerHTML = '<i data-lucide="link" class="icon-xs"></i> Connect';
    },

    modalMessage(text, kind) {
        const el = document.getElementById('flow-modal-msg');
        if (!el) return;
        el.textContent = text;
        el.className = 'flow-modal-msg' + (kind ? ' ' + kind : '');
    },

    async connect() {
        const input = document.getElementById('flow-cookie-input');
        const btn = document.getElementById('flow-modal-connect');
        const raw = (input?.value || '').trim();
        if (!raw) return this.modalMessage('Paste the exported cookies first.', 'err');
        if (btn) btn.disabled = true;
        this.modalMessage('Checking your Google account (up to 30 seconds)...', '');
        try {
            const res = await window.electronAPI.flowConnect(raw);
            if (res && res.ok) {
                if (input) input.value = '';   // nothing sensitive left on screen
                this.status = { connected: true, email: res.email, name: res.name };
                this.renderStatus(this.status);
                this.modalMessage(res.message || 'Connected.', 'ok');
                if (window.Toast) Toast.success('Google account connected: AI pictures are ready.');
                
                const resumingJobId = this.resumingJobId;
                this.resumingJobId = null;
                setTimeout(async () => {
                    this.closeModal();
                    if (resumingJobId && window.DesktopAdapter && window.DesktopAdapter.resumeJob) {
                        await window.DesktopAdapter.resumeJob(resumingJobId);
                        if (window.Toast) Toast.success('Resumed video generation with your Google account!');
                    }
                }, 1000);
            } else {
                this.status = { connected: false, message: (res && res.message) || 'Could not connect.' };
                this.renderStatus(this.status);
                this.modalMessage(this.status.message, 'err');
            }
        } catch (e) {
            this.modalMessage('Could not connect: ' + e.message, 'err');
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async disconnect() {
        const ok = window.VideoLibrary && window.VideoLibrary.confirmBox
            ? await window.VideoLibrary.confirmBox('Disconnect your Google account from this PC? AI pictures stop until you connect again.')
            : window.confirm('Disconnect your Google account from this PC?');
        if (!ok) return;
        await window.electronAPI.flowDisconnect().catch(() => {});
        this.status = { connected: false, message: 'Google account is not connected yet.' };
        this.renderStatus(this.status);
        if (window.Toast) Toast.info('Google account disconnected.');
    },

    // ------------------------------------------------------------------
    // Picture styles (presets)
    // ------------------------------------------------------------------

    // Built-in styles shown when the server list is unavailable or empty,
    // so the wizard never ends up with only "Adaptive / No Style"
    // (restored by user request: letters are better than an almost empty grid)
    FALLBACK_PRESETS: [
        { id: 'fb-cinematic', name: 'Realistic Cinematic', prompt_instruction: 'realistic cinematic photograph, natural lighting, shallow depth of field, subtle film grain, 35mm', thumbnail_path: 'assets/img/styles/realistic.png' },
        { id: 'fb-anime', name: 'Anime', prompt_instruction: 'anime illustration, clean line art, vibrant colors, Japanese animation aesthetic', thumbnail_path: 'assets/img/styles/anime.png' },
        { id: 'fb-3d', name: '3D Render', prompt_instruction: 'polished 3D render, soft studio lighting, rich materials, octane render look', thumbnail_path: 'assets/img/styles/3d.png' },
        { id: 'fb-watercolor', name: 'Watercolor', prompt_instruction: 'soft watercolor painting, visible paper texture, gentle color bleeds, hand-painted look', thumbnail_path: 'assets/img/styles/watercolor.png' },
        { id: 'fb-documentary', name: 'Dark Cinematic', prompt_instruction: 'moody dark cinematic photograph, low-key lighting, muted desaturated colors, film grain', thumbnail_path: 'assets/img/styles/dark-cinematic.png' },
        { id: 'fb-cosmic', name: 'Cosmic', prompt_instruction: 'cosmic space art, nebula sky, stars, vibrant deep blues and purples, dramatic sci-fi illustration', thumbnail_path: 'assets/img/styles/cosmic.png' },
        { id: 'fb-comic', name: 'Comic', prompt_instruction: 'bold black ink outlines, visible halftone dot shading, flat saturated comic-book colors, graphic novel panel art, high contrast', thumbnail_path: 'assets/img/styles/comic.png' },
        { id: 'fb-vintage', name: 'Vintage Film', prompt_instruction: 'vintage film still, faded warm tones, light grain, retro cinema look', thumbnail_path: 'assets/img/styles/vintage-film.png' },
        { id: 'fb-cyberpunk', name: 'Cyberpunk Neon', prompt_instruction: 'cyberpunk scene, glowing neon lights, rain-slicked surfaces, futuristic technology, high contrast night palette', thumbnail_path: 'assets/img/styles/cyberpunk-neon.png' },
        { id: 'fb-digitalart', name: 'Digital Art', prompt_instruction: 'detailed digital painting, dynamic composition, rich color palette, concept-art quality lighting', thumbnail_path: 'assets/img/styles/digital-art.png' },
        { id: 'fb-flat', name: 'Minimal Flat', prompt_instruction: 'clean flat vector illustration, minimal geometric shapes, bold solid colors, simple modern composition', thumbnail_path: 'assets/img/styles/minimal-flat.png' },
    ],

    ADAPTIVE_PRESET: {
        id: 'none',
        name: 'Adaptive',
        prompt_instruction: '',
        description: 'No style lock — the look adapts to each scene',
        thumbnail_path: ''
    },

    /** First paint without waiting for the network: built-ins + "Adaptive / No Style" */
    primePresets() {
        if (this.presets.length) return;
        this.presets = [{ ...this.ADAPTIVE_PRESET }, ...this.FALLBACK_PRESETS.map(p => ({ ...p }))];
        this.syncPresetsSelect();
        this.renderPresets();
    },

    /** Keep the hidden #image-preset-select in sync with the rendered grid */
    syncPresetsSelect() {
        const select = document.getElementById('image-preset-select');
        if (!select) return;
        this.presets.forEach(p => {
            const id = String(p.id);
            if (![...select.options].some(o => o.value === id)) {
                const opt = document.createElement('option');
                opt.value = id;
                opt.textContent = p.name;
                opt.dataset.instruction = p.prompt_instruction || '';
                select.appendChild(opt);
            }
        });
    },

    async loadPresets() {
        if (this._presetsLoading) return;   // init() and refreshPanel() may both ask
        this._presetsLoading = true;
        let serverPresets = null;
        try {
            try {
                let list = [];
                if (window.electronAPI && typeof window.electronAPI.imagePresetsList === 'function') {
                    // Local-only builds have no PHP endpoint; the main process
                    // serves the built-in styles (with their preview images).
                    const res = await window.electronAPI.imagePresetsList();
                    list = (res && res.presets) || [];
                    list = list.map(p => ({
                        id: p.id, name: p.name,
                        prompt_instruction: p.instruction || p.prompt_instruction || '',
                        thumbnail_path: p.thumbnail_path || '',
                        is_own: !!p.own,
                        description: p.description || ''
                    }));
                } else {
                    const res = await apiGet('/api/image_presets.php');
                    list = Array.isArray(res) ? res : (res && (res.presets || res.data)) || [];
                }
                // Only real looks: a preset that is a search instruction is not a picture style
                serverPresets = list.filter(p => p && p.name && p.id !== undefined && !/search quer/i.test(p.prompt_instruction || ''));
            } catch (e) {
                console.error('[AiImages] Could not load picture styles:', e);
            }

            if (serverPresets && serverPresets.length) {
                this.usingFallbackStyles = false;
                this._presetErrorShown = false;
                this.presets = serverPresets;
                this.presetsLoaded = true;
            } else {
                // Server failed (null) or returned no styles (empty array): use built-in defaults
                if (serverPresets === null && window.Toast && !this._presetErrorShown) {
                    Toast.error('Could not load picture styles — showing built-in defaults (local-only mode).');
                }
                this._presetErrorShown = serverPresets === null;
                this.usingFallbackStyles = true;
                // Keep presetsLoaded false on a hard failure so the next panel refresh retries the server
                this.presetsLoaded = serverPresets !== null;
                this.presets = this.FALLBACK_PRESETS.map(p => Object.assign({}, p));
            }

            // Add "Adaptive / No Style" as the first choice so user can generate dynamic scene visuals without rigid styles
            if (!this.presets.some(p => String(p.id) === 'none')) {
                this.presets.unshift({ ...this.ADAPTIVE_PRESET });
            }

            const select = document.getElementById('image-preset-select');
            this.syncPresetsSelect();
            if (select && !this.presets.some(p => String(p.id) === select.value)) {
                const def = this.presets.find(p => /realistic cinematic/i.test(p.name)) || this.presets[0];
                if (def) this.choose(def.id, false);
            }
            this.renderPresets();
        } finally {
            this._presetsLoading = false;
        }
    },

    selectedId() {
        return String(document.getElementById('image-preset-select')?.value || '');
    },

    renderPresets() {
        const grid = document.getElementById('ai-style-grid');
        if (!grid) return;
        const esc = (t) => (window.escapeHtml ? escapeHtml(t) : String(t));
        const current = this.selectedId();
        if (!this.presets.length) {
            grid.innerHTML = '<div style="font-size:0.75rem; color:var(--text-muted);">No styles yet. Create your own with "My own style".</div>';
            return;
        }
        // Each style shows its sample picture (set by the admin) with the name underneath
        const hue = (t) => [...String(t)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 11);
        const thumb = (p) => {
            if (p.id === 'none') {
                return `<div class="asc-ph" style="background:linear-gradient(135deg,#1E222D,#101217); display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px;">
                    <i data-lucide="sparkles" style="width:24px; height:24px; color:var(--primary);"></i>
                    <span style="font-size:0.62rem; color:var(--text-muted); font-weight:600; text-transform:uppercase; letter-spacing:0.05em;">Adaptive</span>
                </div>`;
            }
            if (p.thumbnail_path) {
                const src = /^https?:/i.test(p.thumbnail_path) ? p.thumbnail_path : (window.resolveUrl ? resolveUrl(p.thumbnail_path) : p.thumbnail_path);
                return `<img class="asc-img" src="${esc(src)}" alt="" loading="lazy" style="background:linear-gradient(135deg,hsl(${hue(p.name)},45%,28%),#0F1013)" onerror="this.removeAttribute('src')">`;
            }
            return `<span class="asc-ph" style="background:linear-gradient(135deg,hsl(${hue(p.name)},45%,28%),#0F1013)">${esc((p.name || '?').trim()[0] || '?')}</span>`;
        };
        grid.innerHTML = this.presets.map(p => `
            <div class="ai-style-card${String(p.id) === current ? ' is-selected' : ''}" data-id="${p.id}" role="button" tabindex="0" title="${esc(p.prompt_instruction || p.description || p.name)}">
                ${thumb(p)}
                <div class="asc-body">
                    ${p.is_own ? '<div class="asc-tag">My style</div>' : ''}
                    <div class="asc-name">${esc(p.name)}</div>
                </div>
                ${p.is_own ? `<button type="button" class="asc-del" data-del="${p.id}" title="Delete this style">&times;</button>` : ''}
            </div>`).join('');
        if (typeof lucide !== 'undefined') lucide.createIcons();
        grid.querySelectorAll('.ai-style-card').forEach(card => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('[data-del]')) return;
                this.choose(card.dataset.id, true);
            });
            card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.choose(card.dataset.id, true); } });
        });
        grid.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => this.deleteOwnStyle(b.dataset.del)));
    },

    /** Store the choice in the create form (saved channel presets keep it too) */
    choose(id, announce) {
        const select = document.getElementById('image-preset-select');
        if (!select) return;
        if (![...select.options].some(o => o.value === String(id))) {
            const p = this.presets.find(x => String(x.id) === String(id));
            const opt = document.createElement('option');
            opt.value = String(id);
            opt.textContent = p ? p.name : String(id);
            select.appendChild(opt);
        }
        select.value = String(id);
        select.dispatchEvent(new Event('change'));
        if (announce && window.Toast) {
            const p = this.presets.find(x => String(x.id) === String(id));
            if (p) Toast.success(`Style: ${p.name}`);
        }
    },

    toggleStyleForm(show) {
        const form = document.getElementById('ai-style-form');
        if (!form) return;
        form.style.display = show ? '' : 'none';
        if (show) document.getElementById('ai-style-name')?.focus();
    },

    async saveOwnStyle() {
        const name = (document.getElementById('ai-style-name')?.value || '').trim();
        const instruction = (document.getElementById('ai-style-instruction')?.value || '').trim();
        if (!name) return Toast.error('Give your style a name.');
        if (instruction.length < 10) return Toast.error('Describe the look in a few words (at least 10 characters).');
        const btn = document.getElementById('ai-style-save');
        if (btn) btn.disabled = true;
        try {
            const res = await apiPost('/api/image_presets.php', { name, prompt_instruction: instruction, scope: 'mine' });
            document.getElementById('ai-style-name').value = '';
            document.getElementById('ai-style-instruction').value = '';
            this.toggleStyleForm(false);
            await this.loadPresets();
            if (res && res.preset) this.choose(res.preset.id, false);
            this.renderPresets();
            Toast.success('Your style is saved and selected.');
        } catch (e) {
            Toast.error('Could not save the style: ' + e.message);
        } finally {
            if (btn) btn.disabled = false;
        }
    },

    async deleteOwnStyle(id) {
        const p = this.presets.find(x => String(x.id) === String(id));
        const ok = window.VideoLibrary && window.VideoLibrary.confirmBox
            ? await window.VideoLibrary.confirmBox(`Delete your style "${p ? p.name : ''}"?`)
            : window.confirm('Delete this style?');
        if (!ok) return;
        try {
            await apiDelete(`/api/image_presets.php?id=${encodeURIComponent(id)}`);
            const wasSelected = this.selectedId() === String(id);
            await this.loadPresets();
            if (wasSelected && this.presets[0]) this.choose((this.presets.find(x => /realistic cinematic/i.test(x.name)) || this.presets[0]).id, false);
            this.renderPresets();
        } catch (e) {
            Toast.error('Could not delete the style: ' + e.message);
        }
    },

    // ------------------------------------------------------------------
    // Used when a video starts
    // ------------------------------------------------------------------

    /** Style + lock fields for the job (empty when AI images are not used) */
    payloadFields() {
        const empty = {
            image_preset_id: '', image_preset_name: '', image_preset_instruction: '',
            visual_style_lock: false, character_lock: false, character_prompt: '', character_image_path: ''
        };
        if (!this.isActive()) return empty;
        const $ = (id) => document.getElementById(id);
        const p = this.presets.find(x => String(x.id) === this.selectedId());
        return {
            image_preset_id: p ? String(p.id) : '',
            image_preset_name: p ? p.name : '',
            image_preset_instruction: p ? (p.prompt_instruction || '') : '',
            visual_style_lock: !!($('visual-style-lock') && $('visual-style-lock').checked),
            character_lock: !!($('character-lock') && $('character-lock').checked),
            character_prompt: (($('character-lock-prompt') && $('character-lock-prompt').value) || '').trim(),
            character_image_path: this.characterImagePath || ''
        };
    },

    /** AI images picked but Flow not connected: offer to connect before the video starts */
    async readyToGenerate() {
        if (!this.needsFlow()) return true;
        // A cached "connected" flag can outlive the actual Google session.
        const s = await this.checkStatus(true);
        if (s && s.connected) return true;
        this.openModal('Connect your Google account to make AI pictures. (Or untick "AI Images" to use web/stock pictures.)');
        return false;
    }
};

window.AiImages = AiImages;
document.addEventListener('DOMContentLoaded', () => AiImages.init());
