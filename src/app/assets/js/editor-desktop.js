/**
 * VidPulse AI Desktop - Studio Timeline Editor Controller
 * Timeline editing, media search, live caption & motion preview (same rules as the renderer)
 * and rendering through the background queue.
 */

// Camera moves the renderer supports (ffmpegRenderer.buildVideoFilter)
const MOTIONS = [
    { value: 'random', label: 'Auto Mix', icon: 'shuffle' },
    { value: 'zoom_in', label: 'Zoom In', icon: 'zoom-in' },
    { value: 'zoom_out', label: 'Zoom Out', icon: 'zoom-out' },
    { value: 'pan_right', label: 'Pan Right', icon: 'arrow-right' },
    { value: 'pan_left', label: 'Pan Left', icon: 'arrow-left' },
    { value: 'pan_up', label: 'Pan Up', icon: 'arrow-up' },
    { value: 'pan_down', label: 'Pan Down', icon: 'arrow-down' },
    { value: 'dynamic_pan', label: 'Diagonal', icon: 'move-up-right' },
    { value: 'camera_push', label: 'Push In', icon: 'scan' },
    { value: 'punch_in', label: 'Punch In', icon: 'maximize-2' },
    { value: 'crash_zoom', label: 'Crash Zoom', icon: 'zap' },
    { value: 'whip_pan', label: 'Whip Pan', icon: 'wind' },
    { value: 'drift', label: 'Drift', icon: 'waves' },
    { value: 'shake', label: 'Handheld', icon: 'vibrate' },
    { value: 'pulse', label: 'Pulse', icon: 'activity' },
    { value: 'rotation_spin', label: 'Sway', icon: 'rotate-cw' },
    { value: 'glitch', label: 'Glitch', icon: 'sparkles' },
    { value: 'none', label: 'Static', icon: 'square' }
];
// Same cycle & list handling as FfmpegRenderer.motionFor
const RANDOM_CYCLE = ['zoom_in', 'pan_right', 'zoom_out', 'pan_left', 'camera_push', 'pan_up', 'dynamic_pan', 'pan_down'];
function motionFor(effect, sceneNum) {
    const list = String(effect || 'random').split(',').map(v => v.trim()).filter(Boolean);
    const pick = list.length ? list[sceneNum % list.length] : 'random';
    return pick === 'random' ? RANDOM_CYCLE[sceneNum % RANDOM_CYCLE.length] : pick;
}
const HISTORY_LIMIT = 60;

/**
 * Writing system of a caption text (mirrors engine/languageSupport.js + captionStyle.applyScript):
 * null for Latin text (preview unchanged), otherwise font stack, direction, case and width rules.
 * [name, letter regex, rtl, cased, no spaces, font stack, glyph width factor, weight]
 */
const CAPTION_SCRIPTS = (() => {
    const list = [
        ['arabic', 'Arabic', true, false, false, "'Noto Naskh Arabic', 'Segoe UI', Tahoma, sans-serif", 0.5, 1],
        ['hebrew', 'Hebrew', true, false, false, "'Noto Sans Hebrew', 'Segoe UI', Tahoma, sans-serif", 0.56, 1],
        ['devanagari', 'Devanagari', false, false, false, "'Noto Sans Devanagari', 'Nirmala UI', sans-serif", 0.62, 1],
        ['bengali', 'Bengali', false, false, false, "'Noto Sans Bengali', 'Nirmala UI', sans-serif", 0.62, 1],
        ['gurmukhi', 'Gurmukhi', false, false, false, "'Nirmala UI', sans-serif", 0.6, 1],
        ['gujarati', 'Gujarati', false, false, false, "'Nirmala UI', sans-serif", 0.6, 1],
        ['tamil', 'Tamil', false, false, false, "'Nirmala UI', sans-serif", 0.72, 1],
        ['telugu', 'Telugu', false, false, false, "'Nirmala UI', sans-serif", 0.66, 1],
        ['kannada', 'Kannada', false, false, false, "'Nirmala UI', sans-serif", 0.66, 1],
        ['malayalam', 'Malayalam', false, false, false, "'Nirmala UI', sans-serif", 0.72, 1],
        ['thai', 'Thai', false, false, true, "'Noto Sans Thai', 'Leelawadee UI', sans-serif", 0.56, 1],
        ['hangul', 'Hangul', false, false, false, "'Malgun Gothic', sans-serif", 1.0, 1.5],
        ['kana', 'Hiragana', false, false, true, "'Yu Gothic', 'Meiryo', sans-serif", 1.0, 2],
        ['kana', 'Katakana', false, false, true, "'Yu Gothic', 'Meiryo', sans-serif", 1.0, 2],
        ['han', 'Han', false, false, true, "'Microsoft YaHei', 'Yu Gothic', sans-serif", 1.0, 2],
        ['cyrillic', 'Cyrillic', false, true, false, null, 0, 1],
        ['greek', 'Greek', false, true, false, null, 0, 1]
    ];
    const out = [];
    for (const [name, prop, rtl, cased, noSpace, stack, width, weight] of list) {
        try { out.push({ name, re: new RegExp(`\\p{Script=${prop}}`, 'u'), rtl, cased, noSpace, stack, width, weight }); } catch (e) {}
    }
    return out;
})();
const captionScriptCache = new Map();
function captionScript(text) {
    const key = String(text || '');
    if (captionScriptCache.has(key)) return captionScriptCache.get(key);
    let result = null;
    try {
        const votes = new Map();
        let latin = 0;
        for (const ch of key) {
            if (!/\p{L}/u.test(ch)) continue;
            if (/\p{Script=Latin}/u.test(ch)) { latin++; continue; }
            const s = CAPTION_SCRIPTS.find(x => x.re.test(ch));
            if (s) votes.set(s, (votes.get(s) || 0) + s.weight);
        }
        // Han with kana present is Japanese: kanji votes go to the kana entry
        const kanaEntry = [...votes.keys()].find(s => s.name === 'kana');
        const hanEntry = [...votes.keys()].find(s => s.name === 'han');
        if (kanaEntry && hanEntry) {
            votes.set(kanaEntry, votes.get(kanaEntry) + votes.get(hanEntry));
            votes.delete(hanEntry);
        }
        let best = null, bestN = 0;
        for (const [s, n] of votes) {
            if (n > bestN) { best = s; bestN = n; }
        }
        if (best && bestN >= latin * 0.43) {
            const urdu = best.name === 'arabic' && /[ٹڈڑںھہےۓ]/.test(key);
            result = {
                script: best.name, rtl: best.rtl, cased: best.cased, noSpace: best.noSpace,
                // Cyrillic/Greek keep the style font (the renderer swaps it only when glyphs are missing)
                stack: urdu ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', 'Segoe UI', Tahoma, sans-serif" : best.stack,
                width: urdu ? 0.46 : best.width,
                nastaliq: urdu,
                lang: best.name === 'kana' ? 'ja' : (best.name === 'han' ? 'zh' : (best.name === 'thai' ? 'th' : null))
            };
        }
    } catch (e) {
        result = null;
    }
    captionScriptCache.set(key, result);
    return result;
}
/** Caption words: whitespace split, dictionary words for Chinese/Japanese/Thai (like the renderer) */
function captionWords(text, sc) {
    const spaced = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!sc || !sc.noSpace || typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return spaced;
    try {
        const seg = new Intl.Segmenter(sc.lang || 'zh', { granularity: 'word' });
        const out = [];
        for (const part of spaced) {
            for (const p of seg.segment(part)) {
                if (!p.segment.trim()) continue;
                if (!p.isWordLike && out.length) out[out.length - 1] += p.segment;
                else out.push(p.segment);
            }
        }
        return out.length ? out : spaced;
    } catch (e) {
        return spaced;
    }
}
function graphemeCount(text) {
    try {
        if (typeof Intl !== 'undefined' && Intl.Segmenter) {
            let n = 0;
            for (const _ of new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(String(text))) n++;
            return n;
        }
    } catch (e) {}
    return String(text).length;
}

const Editor = {
    project: null,
    currentSceneIndex: 0,
    isPlaying: false,
    renderedVideoPath: null,
    mediaSource: 'web',
    mediaPage: 1,
    style: null,            // resolved caption style from the engine (captionStyle.js)
    builtinStyles: [],
    captionFonts: [],
    lastPhraseKey: null,
    undoStack: [],
    redoStack: [],
    motionScope: 'scene',

    async init() {
        const urlParams = new URLSearchParams(window.location.search);
        const projectId = urlParams.get('project_id');

        // On the website (studio-web-bridge.js) the project comes from the server
        try {
            this.project = window.StudioBridge
                ? await window.StudioBridge.loadProject()
                : JSON.parse(localStorage.getItem('current_project') || 'null');
        } catch (e) {
            if (window.StudioBridge) return window.StudioBridge.showLoadError(e);
        }

        if (!this.project || !Array.isArray(this.project.scenes) || this.project.scenes.length === 0) {
            this.project = {
                projectId: projectId || 'demo_project',
                aspectRatio: '16:9',
                captionTemplate: 'mrbeast',
                animationEffect: 'random',
                scenes: [
                    { scene_number: 1, narration: 'Welcome to VidPulse AI Studio, the desktop video engine.', text: 'Welcome to VidPulse AI Studio, the desktop video engine.', duration: 3.5, localAssetPath: null },
                    { scene_number: 2, narration: 'Edit every scene, search new visuals, and render locally.', text: 'Edit every scene, search new visuals, and render locally.', duration: 4.0, localAssetPath: null }
                ]
            };
        }

        const titleEl = document.getElementById('project-title-display');
        if (titleEl) titleEl.textContent = this.project.title || `Project: ${this.project.projectId}`;
        if (this.project.imageSource) this.mediaSource = this.project.imageSource;
        this.updateTemplateRenderNote();

        this.project.captionOverrides = this.project.captionOverrides || {};
        await this.refreshCaptionStyle();
        this.buildCaptionOptions();
        this.buildMotionGrid();
        this.bindControls();
        this.setAspectRatio(this.project.aspectRatio || '16:9', true);
        this.bindTimelineZoom();
        this.capScope = 'video';
        document.querySelectorAll('#caption-scope button').forEach(b => b.addEventListener('click', () => this.setCaptionScope(b.dataset.val)));
        this.renderTimeline();
        this.setupAvatar();
        this.bindAvatarDrag();
        this.setupMusic();
        this.updateVoiceRetryBar();
        this.watchVoiceJob();
        this.syncVoiceFromDisk();
        this.selectScene(0);

        ['player-audio', 'player-audio-next'].forEach(id => {
            document.getElementById(id)?.addEventListener('ended', (e) => { if (e.target.id === 'player-audio') this.onSceneAudioEnded(); });
        });

        if (window.electronAPI && window.electronAPI.onRenderProgress) {
            window.electronAPI.onRenderProgress((data) => this.handleRenderProgress(data));
        }
        window.addEventListener('resize', () => { this.drawCaption(this.currentTime(), true); this.placeAvatarHit(); });
        document.getElementById('media-modal').addEventListener('click', (e) => {
            if (e.target.id === 'media-modal') this.closeMediaSearch();
        });

        if (window.lucide) window.lucide.createIcons();
    },

    /** ROUND 67: templates/retention are compiled by the final render, not this preview. */
    updateTemplateRenderNote() {
        const note = document.getElementById('template-render-note');
        if (!note) return;
        const project = this.project || {};
        const hasTemplates = project.shotTemplatesEnabled === true
            || project.retentionTemplatesEnabled === true
            || project.templateOverlaysEnabled === true;
        note.style.display = hasTemplates ? 'flex' : 'none';
    },

    save() {
        if (window.StudioBridge) return window.StudioBridge.queueSave(this.project);
        localStorage.setItem('current_project', JSON.stringify(this.project));
        const state = document.getElementById('save-state');
        if (state) {
            state.innerHTML = '<i data-lucide="check" class="icon-xs"></i> Saved';
            if (window.lucide) window.lucide.createIcons();
        }
    },

    // ------------------------------------------------------------------
    // Undo / redo: snapshots of the project taken before each edit
    // ------------------------------------------------------------------

    checkpoint() {
        this.undoStack.push(JSON.stringify(this.project));
        if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
        this.redoStack = [];
        this.updateHistoryButtons();
    },

    updateHistoryButtons() {
        const u = document.getElementById('btn-undo');
        const r = document.getElementById('btn-redo');
        if (u) u.disabled = !this.undoStack.length;
        if (r) r.disabled = !this.redoStack.length;
    },

    async restore(snapshot) {
        this.stopPlayback();
        this.project = JSON.parse(snapshot);
        this.currentSceneIndex = Math.min(this.currentSceneIndex, this.project.scenes.length - 1);
        await this.refreshCaptionStyle();
        this.buildCaptionOptions();
        this.setAspectRatio(this.project.aspectRatio || '16:9', true);
        this.renderTimeline();
        this.setupAvatar();
        this.setupMusic();
        this.selectScene(this.currentSceneIndex);
        this.save();
        this.updateHistoryButtons();
    },

    undo() {
        if (!this.undoStack.length) return;
        this.redoStack.push(JSON.stringify(this.project));
        this.restore(this.undoStack.pop());
    },

    redo() {
        if (!this.redoStack.length) return;
        this.undoStack.push(JSON.stringify(this.project));
        this.restore(this.redoStack.pop());
    },

    // ------------------------------------------------------------------
    // Inspector: tabs, caption controls, keyboard shortcuts
    // ------------------------------------------------------------------

    showTab(name) {
        document.querySelectorAll('.insp-tab').forEach(t => t.classList.toggle('is-active', t.dataset.tab === name));
        document.querySelectorAll('.insp-pane').forEach(p => p.classList.toggle('is-active', p.dataset.pane === name));
    },

    bindControls() {
        const seg = (id, key, parse = (v) => v) => {
            document.querySelectorAll(`#${id} button`).forEach(b => b.addEventListener('click', () => this.setOverride(key, b.dataset.val === '' ? null : parse(b.dataset.val))));
        };
        seg('edit-caption-position', 'position');
        seg('edit-caption-words', 'maxWords', (v) => parseInt(v, 10));
        document.querySelectorAll('#motion-scope button').forEach(b => b.addEventListener('click', () => {
            this.motionScope = b.dataset.val;
            this.syncMotionGrid();
        }));
        document.addEventListener('keydown', (e) => this.onKey(e));
    },

    onKey(e) {
        const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
        const ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { if (!typing) { e.preventDefault(); this.undo(); } return; }
        if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { if (!typing) { e.preventDefault(); this.redo(); } return; }
        if (ctrl && e.key === 'Enter') { e.preventDefault(); this.startRender(); return; }
        if (typing) return;
        if (e.key === ' ') { e.preventDefault(); this.togglePlay(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); this.stopPlayback(); this.selectScene(this.currentSceneIndex - 1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); this.stopPlayback(); this.selectScene(this.currentSceneIndex + 1); }
        else if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); this.duplicateScene(); }
        else if (e.key === 'Delete') { e.preventDefault(); this.deleteScene(); }
        else if (e.key.toLowerCase() === 'r' && !ctrl) { e.preventDefault(); this.openMediaSearch(); }
        else if (e.key === 'Escape') { this.closeMediaSearch(); document.getElementById('shortcuts-sheet').style.display = 'none'; }
    },

    toggleShortcuts() {
        const sheet = document.getElementById('shortcuts-sheet');
        sheet.style.display = sheet.style.display === 'flex' ? 'none' : 'flex';
    },

    /**
     * Caption choices on top of the style (font, position, size, colors...). null clears one.
     */
    // ------------------------------------------------------------------
    // Caption scope: whole video, or the selected scene only (scene.captionStyle)
    // ------------------------------------------------------------------

    /** The caption look a scene uses: its own, else the video's */
    lookFor(scene) {
        const cs = scene && scene.captionStyle;
        if (cs) return { template: cs.template || this.project.captionTemplate, preset: cs.template ? (cs.preset || null) : this.project.captionPreset, overrides: cs.overrides || {} };
        return { template: this.project.captionTemplate, preset: this.project.captionPreset, overrides: this.project.captionOverrides || {} };
    },

    /** Where caption edits go: the selected scene's own look (created from the video's) or the video's */
    editTarget() {
        if (this.capScope === 'scene') {
            const scene = this.scene();
            if (scene && !scene.captionStyle) {
                scene.captionStyle = { template: this.project.captionTemplate, preset: this.project.captionPreset || null, overrides: { ...(this.project.captionOverrides || {}) } };
            }
            if (scene) return { scene, look: scene.captionStyle };
        }
        return { scene: null, look: null };
    },

    setCaptionScope(scope) {
        this.capScope = scope === 'scene' ? 'scene' : 'video';
        document.querySelectorAll('#caption-scope button').forEach(b => b.classList.toggle('is-active', b.dataset.val === this.capScope));
        this.updateCaptionScopeHint();
    },

    updateCaptionScopeHint() {
        const hint = document.getElementById('caption-scope-hint');
        const reset = document.getElementById('caption-scene-reset');
        const scene = this.scene();
        const own = !!(scene && scene.captionStyle);
        if (hint) hint.textContent = this.capScope === 'scene'
            ? `Changes apply only to scene ${this.currentSceneIndex + 1}.`
            : (own ? `Changes apply to every scene that uses the video's style. Scene ${this.currentSceneIndex + 1} has its own style.` : "Changes apply to every scene's captions.");
        if (reset) reset.style.display = own ? '' : 'none';
    },

    async clearSceneCaptionStyle() {
        const scene = this.scene();
        if (!scene || !scene.captionStyle) return;
        this.checkpoint();
        delete scene.captionStyle;
        this.save();
        await this.refreshCaptionStyle();
        this.syncCaptionControls();
        this.renderTimeline();
        this.drawCaption(this.currentTime(), true);
    },

    async setOverride(key, value) {
        this.checkpoint();
        const target = this.editTarget().look;
        const o = target ? (target.overrides || (target.overrides = {})) : (this.project.captionOverrides || (this.project.captionOverrides = {}));
        if (value === null || value === '' || value === undefined || (key === 'sizeScale' && Number(value) === 1)) delete o[key];
        else o[key] = value;
        this.save();
        await this.refreshCaptionStyle();
        this.syncCaptionControls();
        this.drawCaption(this.currentTime(), true);
    },

    async resetOverrides() {
        this.checkpoint();
        const target = this.editTarget().look;
        if (target) target.overrides = {};
        else this.project.captionOverrides = {};
        this.save();
        await this.refreshCaptionStyle();
        this.syncCaptionControls();
        this.drawCaption(this.currentTime(), true);
    },

    onSizeInput(value) {
        const label = document.getElementById('edit-caption-size-label');
        if (label) label.textContent = `${value}%`;
    },

    syncCaptionControls() {
        const o = this.lookFor(this.scene()).overrides || {};
        this.updateCaptionScopeHint();
        const st = this.style;
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        set('edit-caption-font', o.font || '');
        set('edit-caption-anim', o.animation || '');
        set('edit-caption-size', Math.round((o.sizeScale || 1) * 100));
        this.onSizeInput(Math.round((o.sizeScale || 1) * 100));
        const hex = (css) => {
            const m = String(css || '').match(/rgba?\((\d+),(\d+),(\d+)/);
            return m ? '#' + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('') : '#ffffff';
        };
        if (st) {
            set('edit-caption-primary', o.primary || hex(st.css.primary));
            set('edit-caption-highlight', o.highlight || hex(st.css.highlight));
            const upper = document.getElementById('edit-caption-upper');
            if (upper) upper.checked = !!st.uppercase;
        }
        const mark = (id, v) => document.querySelectorAll(`#${id} button`).forEach(b => b.classList.toggle('is-active', b.dataset.val === (v === undefined || v === null ? '' : String(v))));
        mark('edit-caption-position', o.position);
        mark('edit-caption-words', o.maxWords);
        this.markCaptionPickers();
    },

    // ------------------------------------------------------------------
    // Camera motion: per scene or for the whole video
    // ------------------------------------------------------------------

    buildMotionGrid() {
        const grid = document.getElementById('edit-motion-grid');
        if (!grid) return;
        grid.innerHTML = MOTIONS.map(m => `
            <button type="button" class="mfx-card" data-val="${m.value}">
                <span class="mfx-stage"><span class="mfx-img mfx-${m.value}" style="background-image:url('assets/img/motion-sample.svg')"></span></span>
                <span class="mfx-foot"><i data-lucide="${m.icon}"></i><span>${m.label}</span></span>
                <span class="mfx-check"><i data-lucide="check"></i></span>
            </button>`).join('');
        grid.querySelectorAll('.mfx-card').forEach(card => card.addEventListener('click', () => this.onMotionPick(card.dataset.val)));
        if (window.lucide) window.lucide.createIcons();
    },

    syncMotionGrid() {
        const scene = this.scene();
        const projectEffect = this.project.animationEffect || 'random';
        const sceneOnly = this.motionScope === 'scene';
        const selected = sceneOnly ? (scene && scene.motion) || null : projectEffect;
        document.querySelectorAll('#motion-scope button').forEach(b => b.classList.toggle('is-active', b.dataset.val === this.motionScope));
        document.querySelectorAll('#edit-motion-grid .mfx-card').forEach(c => {
            c.classList.toggle('is-selected', selected ? selected.split(',').includes(c.dataset.val) : false);
            c.classList.toggle('is-project', sceneOnly && !selected && projectEffect.split(',').includes(c.dataset.val));
        });
        const hint = document.getElementById('motion-scope-hint');
        if (hint) {
            const effective = scene ? motionFor(scene.motion || projectEffect, this.currentSceneIndex + 1) : '';
            const label = (MOTIONS.find(m => m.value === effective) || {}).label || effective;
            const clip = scene && this.isVideoPath(scene.localAssetPath) ? ' Camera moves apply to photos; this scene is a video clip.' : '';
            hint.textContent = (sceneOnly
                ? (scene && scene.motion ? `Scene #${this.currentSceneIndex + 1} uses its own move: ${label}.` : `Scene #${this.currentSceneIndex + 1} follows the video setting (now: ${label}). Pick a move to change only this scene.`)
                : 'Applies to every scene and clears per-scene choices.') + (sceneOnly ? clip : '');
        }
    },

    onMotionPick(value) {
        this.checkpoint();
        if (this.motionScope === 'scene') {
            const scene = this.scene();
            if (scene.motion === value || value === 'random') delete scene.motion;
            else scene.motion = value;
        } else {
            this.project.animationEffect = value;
            this.project.scenes.forEach(s => { delete s.motion; });
        }
        this.save();
        this.renderTimeline();
        this.syncMotionGrid();
        this.applyMotion(true);
        if (!this.isPlaying) {
            clearTimeout(this.motionPreviewTimer);
            this.motionPreviewTimer = setTimeout(() => { if (!this.isPlaying) this.applyMotion(false); }, 2500);
        }
    },

    scene() {
        return this.project.scenes[this.currentSceneIndex];
    },

    // ------------------------------------------------------------------
    // Caption style (resolved by the engine, identical to the render)
    // ------------------------------------------------------------------

    async refreshCaptionStyle() {
        if (!window.electronAPI || !window.electronAPI.getCaptionStyle) return;
        const look = this.lookFor(this.scene());
        this.loadedLookKey = JSON.stringify(look);
        const res = await window.electronAPI.getCaptionStyle({
            template: look.template,
            preset: look.preset,
            aspectRatio: this.project.aspectRatio || '16:9',
            overrides: look.overrides || {}
        });
        this.style = res.style;
        this.builtinStyles = res.builtins || [];
        this.captionFonts = res.fonts || [];
        if (!document.getElementById('caption-font-faces')) {
            const tag = document.createElement('style');
            tag.id = 'caption-font-faces';
            tag.textContent = res.fontCss;
            document.head.appendChild(tag);
        }
        // Make sure the caption font is loaded before measuring/drawing
        try { await document.fonts.load(`${this.style.css.weight} 40px '${this.style.css.family}'`); } catch (e) {}
        this.lastPhraseKey = null;
    },

    buildCaptionOptions() {
        const select = document.getElementById('edit-caption-style');
        if (!select) return;
        const presets = Array.isArray(this.project.captionPresets) ? this.project.captionPresets : [];
        const current = this.project.captionTemplate || 'mrbeast';

        let html = '<option value="none">No captions</option>' + this.builtinStyles.map(b => `<option value="${escapeHtml(b.value)}">${escapeHtml(b.label)}</option>`).join('');
        if (presets.length) {
            html += '<optgroup label="Your Caption Presets">' + presets
                .map(p => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`).join('') + '</optgroup>';
        }
        const known = current === 'none' || this.builtinStyles.some(b => b.value === current) || presets.some(p => p.name === current);
        if (!known) html += `<option value="${escapeHtml(current)}">${escapeHtml(current)}</option>`;
        select.innerHTML = html;
        select.value = current;

        const fontSelect = document.getElementById('edit-caption-font');
        if (fontSelect) {
            fontSelect.innerHTML = '<option value="">Style font</option>' + this.captionFonts
                .map(f => `<option value="${escapeHtml(f.value)}">${escapeHtml(f.label)}</option>`).join('');
        }
        this.renderCaptionPickers();
        this.syncCaptionControls();
    },

    /**
     * Visual pickers for caption style, font and entry animation (each card shows the look);
     * they set the hidden selects and call the same handlers as before
     */
    async renderCaptionPickers() {
        const grid = document.getElementById('cap-style-grid');
        const fontGrid = document.getElementById('cap-font-grid');
        const animGrid = document.getElementById('cap-anim-grid');
        if (!grid) return;
        const presets = Array.isArray(this.project.captionPresets) ? this.project.captionPresets : [];
        if (!this.capLooks && window.electronAPI && window.electronAPI.getCaptionStylePreviews) {
            try {
                this.capLooks = await window.electronAPI.getCaptionStylePreviews({ presets, aspectRatio: this.project.aspectRatio || '16:9' });
            } catch (e) {
                this.capLooks = [];
            }
        }
        const looks = (this.capLooks && this.capLooks.length) ? this.capLooks
            : this.builtinStyles.map(b => ({ value: b.value, label: b.label, css: null }));
        const sample = (l) => {
            const c = l.css;
            if (!c) return '<span style="font-weight:800;">Your <span style="color:var(--primary);">caption</span></span>';
            const up = (t) => (l.uppercase ? t.toUpperCase() : t);
            const stroke = l.stroke ? `-webkit-text-stroke:${Math.max(0.6, l.stroke * 0.45).toFixed(1)}px ${c.outline};paint-order:stroke fill;` : '';
            const shadow = c.softShadow ? `text-shadow:0 2px 6px ${c.shadow};` : `text-shadow:1px 1px 0 ${c.shadow};`;
            const hl = c.gradient
                ? `background:${c.gradient};-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;`
                : `color:${c.highlight};${c.glow ? `filter:drop-shadow(0 0 4px ${c.glow});` : ''}`;
            const words = `<span style="color:${c.primary};${stroke}${shadow}">${up('Your')}</span> <span style="${hl}${stroke}${l.wordPop ? 'display:inline-block;transform:scale(1.1);' : ''}">${up('caption')}</span>`;
            const inner = c.box ? `<span style="background:${c.box};padding:2px 6px;">${words}</span>` : words;
            return `<span style="font-family:'${c.family}',sans-serif;font-weight:${c.weight};">${inner}</span>`;
        };
        grid.innerHTML = looks.map(l => `
            <button type="button" class="cap-card" data-val="${escapeHtml(l.value)}" title="${escapeHtml(l.label)}">
                ${l.own ? '<span class="cap-own">MINE</span>' : ''}
                <span class="cap-prev">${sample(l)}</span>
                <span class="cap-name">${escapeHtml(l.label)}</span>
            </button>`).join('');
        grid.onclick = (e) => {
            const card = e.target.closest('.cap-card');
            if (!card || card.dataset.val === this.lookFor(this.scene()).template) return;
            document.getElementById('edit-caption-style').value = card.dataset.val;
            this.onStyleChange(card.dataset.val);
        };
        if (fontGrid) {
            fontGrid.innerHTML = '<button type="button" data-val=""><b>Aa</b><em>Style font</em></button>' + this.captionFonts.map(f => {
                // value is "Family:weight", e.g. "Montserrat:900"
                const [fam, weight] = String(f.value || '').split(':');
                return `<button type="button" data-val="${escapeHtml(f.value)}" title="${escapeHtml(f.label)}"><b style="font-family:'${escapeHtml(fam.replace(/'/g, ''))}',sans-serif;font-weight:${escapeHtml(weight || '700')};">Aa</b><em>${escapeHtml(f.label)}</em></button>`;
            }).join('');
            fontGrid.onclick = (e) => { const b = e.target.closest('button'); if (b) this.setOverride('font', b.dataset.val); };
        }
        if (animGrid) animGrid.onclick = (e) => { const b = e.target.closest('button'); if (b) this.setOverride('animation', b.dataset.val); };
        this.markCaptionPickers();
    },

    markCaptionPickers() {
        const look = this.lookFor(this.scene());
        const o = look.overrides || {};
        const style = look.template || '';
        let styleLabel = '';
        document.querySelectorAll('#cap-style-grid .cap-card').forEach(c => {
            const on = c.dataset.val === style;
            c.classList.toggle('is-on', on);
            if (on) styleLabel = c.title;
        });
        const name = document.getElementById('cap-style-name');
        if (name) name.textContent = styleLabel;
        let fontLabel = 'Style font';
        document.querySelectorAll('#cap-font-grid button').forEach(b => {
            const on = b.dataset.val === (o.font || '');
            b.classList.toggle('is-on', on);
            if (on) fontLabel = b.title || 'Style font';
        });
        const fn = document.getElementById('cap-font-name');
        if (fn) fn.textContent = fontLabel;
        document.querySelectorAll('#cap-anim-grid button').forEach(b => b.classList.toggle('is-on', b.dataset.val === (o.animation || '')));
    },

    /**
     * Same one-line phrase split as SubtitleGenerator.lineChunks
     */
    phrases(words, sc = null) {
        const st = this.style;
        // Non-Latin scripts: the renderer measures user-perceived characters with the script font's width
        const lenOf = sc ? graphemeCount : (t) => t.length;
        const charWidth = sc && sc.width ? st.fontSize * (sc.nastaliq ? 1.1 : 1) * sc.width : st.charWidth;
        const chunks = [];
        let start = 0;
        while (start < words.length) {
            let count = 1;
            let chars = lenOf(words[start]);
            while (count < st.maxWords && start + count < words.length) {
                const next = chars + 1 + lenOf(words[start + count]);
                if (next * charWidth > st.lineWidth) break;
                chars = next;
                count++;
            }
            chunks.push([start, count]);
            start += count;
        }
        return chunks;
    },

    /**
     * Word start times in a scene: pinned to real timings (voice engine / speech recognition)
     * where the words match, spread evenly otherwise (same idea as the renderer)
     */
    wordStarts(scene, words) {
        const dur = this.sceneDuration(scene);
        const norm = (w) => String(w).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
        const trusted = (scene.wordTimesSource === 'tts' || scene.wordTimesSource === 'whisper' || scene.wordTimesSource === 'text') && Array.isArray(scene.wordTimestamps);
        const stamps = trusted ? scene.wordTimestamps.filter(t => Number.isFinite(t.offsetMs)) : [];

        const starts = new Array(words.length).fill(null);
        let j = 0;
        words.forEach((w, i) => {
            const target = norm(w);
            for (let k = j; k < Math.min(stamps.length, j + 5); k++) {
                if (norm(stamps[k].word) === target) { starts[i] = stamps[k].offsetMs / 1000; j = k + 1; return; }
            }
        });

        // Fill gaps between known points by word length
        const spanEnd = scene.speechDuration > 0 ? Math.min(scene.speechDuration, dur) : dur;
        let i = 0;
        while (i < words.length) {
            if (starts[i] !== null) { i++; continue; }
            let k = i;
            while (k < words.length && starts[k] === null) k++;
            const from = i > 0 ? starts[i - 1] + 0.05 : (stamps.length ? Math.max(0, stamps[0].offsetMs / 1000) : 0);
            const to = k < words.length ? starts[k] : spanEnd;
            const weights = words.slice(i, k).map(w => w.length + 2);
            const total = weights.reduce((a, b) => a + b, 0) || 1;
            let cursor = from;
            for (let n = i; n < k; n++) {
                starts[n] = cursor;
                cursor += (Math.max(0, to - from) * weights[n - i]) / total;
            }
            i = k;
        }
        return starts;
    },

    currentTime() {
        const audioEl = document.getElementById('player-audio');
        if (this.isPlaying && audioEl && !audioEl.paused) return audioEl.currentTime;
        if (this.isPlaying && this.silentStartedAt) return (performance.now() - this.silentStartedAt) / 1000;
        return 0;
    },

    /**
     * Draw the caption line for the current scene at time t (seconds into the scene)
     */
    drawCaption(t, force = false) {
        const el = document.getElementById('player-caption');
        const box = document.getElementById('viewport-box');
        const scene = this.scene();
        const st = this.style;
        if (!el || !box || !scene || !st) return;
        if (this.project.captionTemplate === 'none') { el.innerHTML = ''; return; }   // "No captions"

        // Writing system: Urdu/Arabic/Hebrew run right-to-left, uncased scripts skip uppercase
        const sc = captionScript(scene.narration || scene.text || '');
        const raw = captionWords(scene.narration || scene.text || '', sc);
        if (!raw.length) { el.innerHTML = ''; return; }
        const upper = st.uppercase && (!sc || sc.cased);
        const words = raw.map(w => (upper ? w.toUpperCase() : w));
        const starts = this.wordStarts(scene, raw);

        let active = 0;
        while (active + 1 < starts.length && starts[active + 1] <= t) active++;
        const [cStart, cCount] = this.phrases(raw, sc).find(([s, n]) => active >= s && active < s + n) || [0, 1];

        const scale = box.clientHeight / st.playResY;
        const px = (v) => `${(v * scale).toFixed(2)}px`;
        const css = st.css;
        el.style.fontFamily = sc && sc.stack ? sc.stack : `'${css.family}', 'Archivo Black', Impact, sans-serif`;
        el.style.fontWeight = String(sc && sc.stack ? (css.weight >= 600 ? 700 : 400) : css.weight);
        el.style.fontSize = px(st.fontSize * (sc && sc.nastaliq ? 1.1 : 1));
        // Captions keep clear of the presenter avatar, as in the render
        const safe = this.avatarSafeArea();
        el.style.left = px(st.marginH + (safe ? st.playResX * safe.x0 : 0));
        el.style.right = px(st.marginH + (safe ? st.playResX * (1 - safe.x1) : 0));
        el.style.top = el.style.bottom = el.style.transform = '';
        const marginV = safe && safe.yBottom != null && st.alignment === 2
            ? Math.max(st.marginV, st.playResY * (1 - safe.yBottom) + st.playResY * 0.03) : st.marginV;
        if (st.alignment === 8) el.style.top = px(marginV);
        else if (st.alignment === 5) { el.style.top = '50%'; el.style.transform = 'translateY(-50%)'; }
        else el.style.bottom = px(marginV);

        const phraseKey = `${this.currentSceneIndex}:${cStart}:${sc ? sc.script : ''}`;
        const phraseChanged = phraseKey !== this.lastPhraseKey;
        if (!phraseChanged && !force && el.dataset.active === String(active)) return;
        this.lastPhraseKey = phraseKey;
        el.dataset.active = String(active);

        const shadow = st.box ? 'none'
            : (st.softShadow ? `0 ${px(st.softShadow.offset)} ${px(st.softShadow.blur)} ${css.shadow}`
                : (st.shadowDepth > 0 ? `${px(st.shadowDepth)} ${px(st.shadowDepth)} 0 ${css.shadow}` : 'none'));
        const stroke = st.box ? 0 : st.outlineWidth * 2;
        const glow = css.glow && !st.box ? `drop-shadow(0 0 ${px(st.fontSize * 0.14)} ${css.glow})` : '';
        const wordsHtml = words.slice(cStart, cStart + cCount).map((w, i) => {
            const on = cStart + i === active;
            const fill = on && css.gradient
                ? `background:${css.gradient};-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;text-shadow:none;`
                : `color:${on ? css.highlight : css.primary};text-shadow:${!on && css.textGlow ? `0 0 ${px(st.fontSize * 0.18)} ${css.textGlow}, 0 0 ${px(st.fontSize * 0.42)} ${css.textGlow.replace(/[\d.]+\)$/, '0.3)')}, ` : ''}${shadow};`;
            return `<span class="cap-word" style="${fill}` +
                `-webkit-text-stroke:${on && css.gradient ? '0' : px(stroke)} ${on ? css.highlightStroke : css.outline};` +
                `${on && glow ? `filter:${glow};` : ''}transform:scale(${on && st.wordPop ? 1.12 : 1});">${escapeHtml(w)}</span>`;
        }).join(sc && sc.noSpace ? '' : ' ');
        const dirAttr = sc && sc.rtl ? ' dir="rtl"' : '';

        // Bounding-box presets: the whole line sits on a colored box, like libass BorderStyle 3
        const pad = st.box ? px(st.fontSize * 0.16) : '0';
        const inner = st.box
            ? `<span style="display:inline-block; background:${css.box}; padding:${pad} calc(${pad} * 1.2); line-height:1.1;">${wordsHtml}</span>`
            : wordsHtml;

        if (phraseChanged) {
            // Phrase entry animation (pop / bounce / slide-up / fade), replayed on each new phrase
            el.innerHTML = `<span class="cap-line anim-${escapeHtml(st.animation || 'none')}"${dirAttr}>${inner}</span>`;
        } else {
            const line = el.querySelector('.cap-line');
            if (line) line.innerHTML = inner;
            else el.innerHTML = `<span class="cap-line"${dirAttr}>${inner}</span>`;
        }
    },

    captionLoop() {
        // A timer rather than requestAnimationFrame, which pauses while the window is in the background
        clearInterval(this.captionTimer);
        const tick = () => {
            if (!this.isPlaying) return clearInterval(this.captionTimer);
            const t = this.currentTime();
            this.drawCaption(t);
            this.updateTimecode(t);
            const bar = document.querySelectorAll('.scene-block')[this.currentSceneIndex]?.querySelector('.scene-progress');
            if (bar) bar.style.width = `${Math.min(100, (t / this.sceneDuration(this.scene())) * 100)}%`;
        };
        tick();
        this.captionTimer = setInterval(tick, 40);
    },

    /**
     * Ken Burns preview on photos while playing, matching the renderer's motion for this scene
     */
    applyMotion(playing) {
        const img = document.getElementById('player-media-img');
        if (!img) return;
        MOTIONS.forEach(m => img.classList.remove(`motion-${m.value}`));
        img.style.animationDuration = '';
        const scene = this.scene();
        if (!playing || !scene || this.isVideoPath(scene.localAssetPath)) return;
        const mode = motionFor(scene.motion || this.project.animationEffect || 'random', this.currentSceneIndex + 1);
        if (mode === 'none' || !MOTIONS.some(m => m.value === mode)) return;
        void img.offsetWidth; // restart the animation
        img.style.animationDuration = `${this.sceneDuration(scene)}s`;
        img.classList.add(`motion-${mode}`);
    },

    // ------------------------------------------------------------------
    // Layout, timeline & scene selection
    // ------------------------------------------------------------------

    setAspectRatio(ratio, silent = false) {
        if (!silent && ratio !== this.project.aspectRatio) this.checkpoint();
        this.project.aspectRatio = ratio;
        document.querySelectorAll('.btn-ratio').forEach(btn => {
            btn.style.color = 'var(--text-secondary)';
            btn.classList.remove('active');
        });
        const activeBtn = document.getElementById(`ratio-${ratio.replace(':', '-')}`);
        if (activeBtn) {
            activeBtn.style.color = '#FFF';
            activeBtn.classList.add('active');
        }
        const viewport = document.getElementById('viewport-box');
        if (viewport) viewport.className = `canvas-container ratio-${ratio.replace(':', '-')}`;
        this.placeAvatarHit();
        this.save();
        this.refreshCaptionStyle().then(() => this.drawCaption(this.currentTime(), true));
    },

    /** Timeline zoom: -1 out, 1 in, 0 fit every scene in view */
    zoomTimeline(dir) {
        const steps = [0.35, 0.5, 0.65, 0.8, 1, 1.25, 1.5, 2, 2.5, 3];
        let z = this.timelineZoom || 1;
        if (dir === 0) {
            const track = document.getElementById('timeline-scene-track');
            const total = this.project.scenes.reduce((n, s) => n + this.sceneDuration(s) * 35 + 4, 0);
            const room = (track ? track.clientWidth : 1000) - 40;
            z = Math.max(steps[0], Math.min(1, room / Math.max(1, total)));
        } else {
            const i = steps.findIndex(v => v >= z - 0.001);
            z = steps[Math.max(0, Math.min(steps.length - 1, (i < 0 ? steps.length - 1 : i) + dir))];
        }
        this.timelineZoom = Math.round(z * 100) / 100;
        try { localStorage.setItem('vp_timeline_zoom', String(this.timelineZoom)); } catch (e) { /* storage unavailable */ }
        const val = document.getElementById('tl-zoom-val');
        if (val) val.textContent = `${Math.round(this.timelineZoom * 100)}%`;
        this.renderTimeline();
    },

    bindTimelineZoom() {
        try { const z = parseFloat(localStorage.getItem('vp_timeline_zoom')); if (z > 0.2 && z <= 3) this.timelineZoom = z; } catch (e) { /* storage unavailable */ }
        const val = document.getElementById('tl-zoom-val');
        if (val) val.textContent = `${Math.round((this.timelineZoom || 1) * 100)}%`;
        const track = document.getElementById('timeline-scene-track');
        if (track) track.addEventListener('wheel', (e) => {
            if (!e.ctrlKey) return;
            e.preventDefault();
            this.zoomTimeline(e.deltaY < 0 ? 1 : -1);
        }, { passive: false });
    },

    renderTimeline() {
        const container = document.getElementById('timeline-scene-track');
        if (!container) return;
        const scenes = this.project.scenes;
        const badge = document.getElementById('scene-counter-badge');
        if (badge) badge.textContent = `${scenes.length} Scenes`;

        container.innerHTML = '';
        const track = document.createElement('div');
        track.className = 'timeline-track';
        container.appendChild(track);

        scenes.forEach((scene, index) => {
            const block = document.createElement('div');
            block.className = `scene-block ${index === this.currentSceneIndex ? 'active' : ''}`;
            const dur = this.sceneDuration(scene).toFixed(1);
            const thumb = this.thumbUrl(scene);
            const z = this.timelineZoom || 1;
            block.style.width = `${Math.max(z < 1 ? Math.round(130 * z) : 130, Math.round(dur * 35 * z))}px`;
            block.innerHTML = `
                ${thumb ? `<div class="scene-thumb" style="background-image:url('${escapeHtml(thumb)}')"></div>` : ''}
                <span class="scene-progress"></span>
                <div style="position:relative; display:flex; flex-direction:column; justify-content:center; width:100%;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                        <span style="font-size:0.7rem; font-weight:800; color:var(--primary);">#${index + 1}${this.isVideoPath(scene.localAssetPath) ? ' 🎬' : ''}${scene.motion ? ` <span class="motion-tag" title="Own camera move">${escapeHtml((MOTIONS.find(m => m.value === scene.motion) || {}).label || scene.motion)}</span>` : ''}</span>
                        <span style="font-size:0.65rem; color:#CBD5E1; font-family:var(--font-mono);">${scene.captionStyle ? '<span class="scene-cap-tag" title="This scene has its own caption style">Aa</span> ' : ''}${this.isSilent(scene) ? '<span class="silent-tag" title="No voice: use Retry voice">no voice</span> ' : ''}${dur}s</span>
                    </div>
                    <span class="scene-block-title">${escapeHtml(scene.narration || scene.text || `Scene ${index + 1}`)}</span>
                </div>`;
            block.onclick = () => {
                this.stopPlayback();
                this.selectScene(index);
            };
            track.appendChild(block);
        });
    },

    isVideoPath(p) {
        return !!p && /\.(mp4|mov|webm|mkv)$/i.test(p);
    },

    thumbUrl(scene) {
        const p = scene.localAssetPath;
        if (!p || this.isVideoPath(p)) return '';
        return toFileUrl(p);
    },

    sceneDuration(scene) {
        return Math.max(0.5, parseFloat(scene.duration || scene.audio_duration || 3.0) || 3.0);
    },

    // ------------------------------------------------------------------
    // Presenter avatar (preview; the renderer draws the same layout)
    // ------------------------------------------------------------------

    setupAvatar() {
        const el = document.getElementById('player-avatar');
        const panel = document.getElementById('avatar-panel');
        const av = this.project.avatar;
        if (!el) return;
        const controls = document.getElementById('avatar-controls');
        const chooseTitle = document.getElementById('avatar-choose-title');
        if (!av || !av.path) {
            el.pause();
            el.style.display = 'none';
            const hit = document.getElementById('avatar-hit');
            if (hit) hit.style.display = 'none';
            el.removeAttribute('src');
            delete el.dataset.src;
            if (controls) controls.style.display = 'none';
            const nm = document.getElementById('avatar-panel-name');
            if (nm) nm.textContent = 'No avatar in this video. Pick one below to add a presenter.';
            if (chooseTitle) chooseTitle.textContent = 'Add a presenter';
            this.renderAvatarChoices();
            return;
        }
        if (controls) controls.style.display = '';
        if (chooseTitle) chooseTitle.textContent = 'Change avatar';
        if (el.dataset.src !== av.path) {
            el.src = toFileUrl(av.path);
            el.dataset.src = av.path;
        }
        el.loop = av.loop !== false;
        el.muted = true;
        const custom = av.layout === 'custom' && av.box;
        el.className = `player-avatar av-${custom ? 'custom' : (av.layout || 'card_right')}`;
        if (custom) {
            Object.assign(el.style, { left: `${av.box.x * 100}%`, top: `${av.box.y * 100}%`, width: `${av.box.w * 100}%`, height: `${av.box.h * 100}%`, borderRadius: av.round === false ? '0' : '1.2vmin' });
        } else {
            ['left', 'top', 'width', 'height', 'borderRadius'].forEach(k => { el.style[k] = ''; });
            if (av.round === false) el.style.borderRadius = '0';
        }
        el.style.display = 'block';
        this.renderAvatarChoices();
        const roundBox = document.getElementById('avatar-round');
        if (roundBox) roundBox.checked = av.round !== false && (custom || String(av.layout || 'card_right').startsWith('card'));
        const resetBtn = document.getElementById('avatar-reset-btn');
        if (resetBtn) resetBtn.style.display = custom ? '' : 'none';
        this.placeAvatarHit();
        const name = document.getElementById('avatar-panel-name');
        if (name) name.textContent = `${av.name || 'Avatar'} · ${av.loop === false ? 'runs with its own voice' : 'loops through the video'}`;
        document.querySelectorAll('#avatar-layout-btns [data-layout]').forEach(b => b.classList.toggle('is-active', b.dataset.layout === (av.layout || 'card_right')));
    },

    /** Keep the drag area exactly over the avatar */
    placeAvatarHit() {
        const el = document.getElementById('player-avatar');
        const hit = document.getElementById('avatar-hit');
        const box = document.getElementById('viewport-box');
        if (!el || !hit || !box) return;
        if (el.style.display === 'none') { hit.style.display = 'none'; return; }
        requestAnimationFrame(() => {
            const r = el.getBoundingClientRect();
            const v = box.getBoundingClientRect();
            Object.assign(hit.style, { display: 'block', left: `${r.left - v.left}px`, top: `${r.top - v.top}px`, width: `${r.width}px`, height: `${r.height}px` });
        });
    },

    /**
     * Move the avatar by dragging it, resize it by dragging its corner. It becomes a hand-placed
     * ("custom") layout, kept as parts of the frame so it matches the render at any size.
     */
    bindAvatarDrag() {
        const hit = document.getElementById('avatar-hit');
        const el = document.getElementById('player-avatar');
        const box = document.getElementById('viewport-box');
        if (!hit || !el || !box) return;
        let drag = null;
        hit.addEventListener('pointerdown', (e) => {
            if (!this.project.avatar) return;
            e.preventDefault();
            const v = box.getBoundingClientRect();
            const r = el.getBoundingClientRect();
            drag = {
                resize: e.target.classList.contains('avatar-grip'),
                startX: e.clientX, startY: e.clientY, vw: v.width, vh: v.height,
                box: { x: (r.left - v.left) / v.width, y: (r.top - v.top) / v.height, w: r.width / v.width, h: r.height / v.height },
                moved: false
            };
            hit.setPointerCapture(e.pointerId);
            hit.classList.add('is-dragging');
        });
        hit.addEventListener('pointermove', (e) => {
            if (!drag) return;
            const dx = (e.clientX - drag.startX) / drag.vw;
            const dy = (e.clientY - drag.startY) / drag.vh;
            if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 0.004) return;
            if (!drag.moved) { this.checkpoint(); drag.moved = true; }
            const b = { ...drag.box };
            if (drag.resize) {
                b.w = Math.min(1 - b.x, Math.max(0.08, b.w + dx));
                b.h = Math.min(1 - b.y, Math.max(0.08, b.h + dy));
            } else {
                b.x = Math.min(1 - b.w, Math.max(0, b.x + dx));
                b.y = Math.min(1 - b.h, Math.max(0, b.y + dy));
            }
            const round = (n) => Math.round(n * 10000) / 10000;
            this.project.avatar.layout = 'custom';
            this.project.avatar.box = { x: round(b.x), y: round(b.y), w: round(b.w), h: round(b.h) };
            this.setupAvatar();
        });
        const end = () => {
            if (!drag) return;
            hit.classList.remove('is-dragging');
            if (drag.moved) {
                this.save();
                this.drawCaption(this.currentTime(), true);
            }
            drag = null;
        };
        hit.addEventListener('pointerup', end);
        hit.addEventListener('pointercancel', end);
    },

    /** Admin avatars (downloaded once when used) and the user's own clip, to add or swap the presenter */
    async renderAvatarChoices() {
        const grid = document.getElementById('avatar-choices');
        if (!grid || !window.electronAPI || !window.electronAPI.avatarsList) return;
        if (!this.avatarList) {
            this.avatarList = [];
            try {
                const res = await window.electronAPI.avatarsList();
                this.avatarList = res && res.ok ? res.avatars : [];
            } catch (e) { /* offline: only "My own clip" */ }
        }
        const cur = this.project.avatar;
        const fileUrl = (p) => toFileUrl(p);
        grid.innerHTML = this.avatarList.map(a => `
            <button type="button" data-id="${a.id}" class="${cur && cur.id === a.id ? 'is-on' : ''}" title="${escapeHtml(a.name)}">
                <video src="${escapeHtml(a.localPath ? fileUrl(a.localPath) : a.url)}#t=1" muted loop playsinline preload="metadata"></video>
                <em>${escapeHtml(a.name)}</em>
            </button>`).join('') + `
            <button type="button" data-own="1" title="Use a video from this PC (a short clip loops)">
                <span class="ac-thumb"><i data-lucide="upload" class="icon-sm"></i></span><em>My own clip</em>
            </button>`;
        grid.querySelectorAll('button').forEach(b => {
            const v = b.querySelector('video');
            if (v) { b.onmouseenter = () => v.play().catch(() => {}); b.onmouseleave = () => v.pause(); }
            b.onclick = () => this.chooseAvatar(b.dataset.own ? null : this.avatarList.find(x => String(x.id) === b.dataset.id));
        });
        if (window.lucide) window.lucide.createIcons();
    },

    async chooseAvatar(preset) {
        let next;
        if (preset) {
            this.notify(`Getting the avatar "${preset.name}"...`);
            const res = await window.electronAPI.avatarLocal(preset);
            if (!res || !res.ok) return this.notify('The avatar could not be downloaded: ' + ((res && res.message) || 'unknown error'), 'error');
            preset.localPath = res.path;
            next = { path: res.path, loop: true, name: preset.name, id: preset.id };
        } else {
            const file = await window.electronAPI.selectVideoFile();
            if (!file) return;
            next = { path: file, loop: true, name: file.split(/[\\/]/).pop() };
        }
        this.checkpoint();
        const prev = this.project.avatar || {};
        // Keep where it was placed; a video voiced by its own avatar keeps that voice either way
        this.project.avatar = { ...next, layout: prev.layout || 'card_right', ...(prev.layout === 'custom' && prev.box ? { box: prev.box } : {}), ...(prev.round === false ? { round: false } : {}) };
        this.save();
        this.setupAvatar();
        this.syncAvatar(this.isPlaying);
        this.drawCaption(this.currentTime(), true);
        this.notify(`Avatar: ${next.name}`);
    },

    setAvatarRound(on) {
        if (!this.project.avatar) return;
        this.checkpoint();
        this.project.avatar.round = !!on;
        this.save();
        this.setupAvatar();
    },

    // ------------------------------------------------------------------
    // Retry voice (scenes every voice engine failed for)
    // ------------------------------------------------------------------

    /** A short message in the corner (the editor page has no toast library) */
    notify(text, kind = 'ok') {
        const el = document.createElement('div');
        el.textContent = text;
        // Same look as the dashboard notifications: dark card, colored edge
        const edge = kind === 'error' ? '#F87171' : (kind === 'warn' ? '#FBBF24' : '#BEFF00');
        el.style.cssText = `position:fixed; right:18px; bottom:${18 + 64 * document.querySelectorAll('.vp-note').length}px; z-index:100000; max-width:380px; padding:12px 16px 12px 18px; border-radius:16px; font-size:0.84rem; font-weight:600; color:#EDEFF2; background:linear-gradient(180deg,#17181C,#111215); border:1px solid rgba(255,255,255,0.08); box-shadow:inset 4px 0 0 ${edge}, 0 20px 40px -16px rgba(0,0,0,0.85); transition:opacity .3s;`;
        el.className = 'vp-note';
        document.body.appendChild(el);
        setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 5000);
    },

    isSilent(scene) {
        return !!(scene && (scene.narration || scene.text || '').trim() && !scene.localAudioPath);
    },

    updateVoiceRetryBar() {
        const bar = document.getElementById('voice-retry-bar');
        if (!bar) return;
        const silent = (this.project.scenes || []).filter(s => this.isSilent(s)).length;
        const canRetry = !!(window.electronAPI && window.electronAPI.retryVoice) && this.project.voiceSource !== 'upload';
        bar.style.display = silent && canRetry ? 'flex' : 'none';
        document.getElementById('voice-retry-text').textContent = `${silent} scene${silent === 1 ? ' has' : 's have'} no voice (the voice service did not answer). Retry makes only those clips, with the same voice.`;
        if (window.lucide) window.lucide.createIcons();
    },

    async retryVoice() {
        const btn = document.getElementById('voice-retry-btn');
        if (!btn || btn.disabled) return;
        this.stopPlayback();
        btn.disabled = true;
        const label = btn.innerHTML;
        btn.innerHTML = '<span class="vs-spinner"></span> Making voice...';
        if (!this.voiceProgressBound && window.electronAPI.onVoiceRetryProgress) {
            this.voiceProgressBound = true;
            window.electronAPI.onVoiceRetryProgress(({ done, total }) => {
                const b = document.getElementById('voice-retry-btn');
                if (b && b.disabled) b.innerHTML = `<span class="vs-spinner"></span> ${done} of ${total}...`;
            });
        }
        try {
            // The engine session must be current (HeyGen voices are made by the server)
            if (window.Auth && Auth.token && window.electronAPI.saveAuth) await window.electronAPI.saveAuth(Auth.token, Auth.user);
            const res = await window.electronAPI.retryVoice({ project: this.project });
            if (!res || !res.ok) throw new Error((res && res.message) || 'Voice retry failed');
            this.checkpoint();
            this.project.scenes = res.project.scenes;
            this.save();
            this.renderTimeline();
            this.selectScene(this.currentSceneIndex);
            if (res.failed) this.notify(`${res.fixed} fixed, ${res.failed} still without a voice: ${res.error || 'try again in a minute'}`, 'error');
            else this.notify(res.fixed ? `Voice ready for ${res.fixed} scene(s).` : 'Every scene already has a voice.');
        } catch (e) {
            this.notify('Could not make the voice: ' + e.message, 'error');
        } finally {
            btn.disabled = false;
            btn.innerHTML = label;
            this.updateVoiceRetryBar();
        }
    },

    // ------------------------------------------------------------------
    // Background music
    // ------------------------------------------------------------------

    setupMusic() {
        const m = this.project.bgMusic;
        const panel = document.getElementById('music-panel');
        const empty = document.getElementById('music-panel-empty');
        if (!panel || !empty) return;
        panel.style.display = m && m.url ? '' : 'none';
        empty.style.display = m && m.url ? 'none' : '';
        if (!m || !m.url) return;
        const pct = Math.round((Number(m.volume) || 0.15) * 100);
        document.getElementById('music-title').textContent = m.title || 'Background music';
        document.getElementById('music-volume').value = String(pct);
        document.getElementById('music-volume-val').textContent = `${pct}%`;
    },

    setMusicVolume(value, commit) {
        if (!this.project.bgMusic) return;
        const pct = Math.min(60, Math.max(2, parseInt(value, 10) || 15));
        if (commit) this.checkpoint();
        this.project.bgMusic.volume = pct / 100;
        document.getElementById('music-volume-val').textContent = `${pct}%`;
        if (this.musicPreview) this.musicPreview.volume = Math.min(1, pct / 100 * 2);
        if (commit) this.save();
    },

    toggleMusicPreview() {
        const btn = document.getElementById('music-preview-btn');
        if (this.musicPreview) {
            this.musicPreview.pause();
            this.musicPreview = null;
            btn.innerHTML = '<i data-lucide="play" class="icon-xs"></i> Preview';
        } else if (this.project.bgMusic && this.project.bgMusic.url) {
            this.musicPreview = new Audio(this.project.bgMusic.url);
            this.musicPreview.volume = Math.min(1, (Number(this.project.bgMusic.volume) || 0.15) * 2);
            this.musicPreview.play().catch(() => this.notify('The music could not be played. Check your internet connection.', 'error'));
            this.musicPreview.onended = () => this.toggleMusicPreview();
            btn.innerHTML = '<i data-lucide="pause" class="icon-xs"></i> Stop';
        }
        if (window.lucide) window.lucide.createIcons();
    },

    removeMusic() {
        if (!this.project.bgMusic) return;
        if (this.musicPreview) this.toggleMusicPreview();
        this.checkpoint();
        this.project.bgMusic = null;
        this.save();
        this.setupMusic();
    },

    /** Show the avatar at this scene's moment (its own voice) or loop position */
    syncAvatar(play = false) {
        const av = this.project && this.project.avatar;
        const el = document.getElementById('player-avatar');
        if (!av || !el || el.style.display === 'none') return;
        const t = this.sceneStart(this.currentSceneIndex);
        const seek = () => {
            const d = el.duration;
            if (!(d > 0)) return;
            el.currentTime = av.loop === false ? Math.min(t, Math.max(0, d - 0.05)) : t % d;
        };
        if (el.readyState >= 1) seek(); else el.addEventListener('loadedmetadata', seek, { once: true });
        if (play) el.play().catch(() => {}); else el.pause();
    },

    /** Part of the frame free of the avatar (0..1), matching the renderer's layouts */
    avatarSafeArea() {
        const av = this.project && this.project.avatar;
        if (!av || !av.path) return null;
        const layout = av.layout || 'card_right';
        if (layout === 'custom' && av.box) {
            const b = av.box;
            const m = 0.03;
            if (b.h >= 0.5) return b.x + b.w / 2 > 0.5 ? { x0: 0, x1: Math.max(0.3, b.x - m) } : { x0: Math.min(0.7, b.x + b.w + m), x1: 1 };
            if (b.y + b.h / 2 > 0.5) return { x0: 0, x1: 1, yBottom: b.y };
            return { x0: 0, x1: 1 };
        }
        const right = !layout.endsWith('_left');
        const strip = layout.startsWith('strip');
        const ratio = this.project.aspectRatio || '16:9';
        if (ratio === '9:16') {
            if (strip) return right ? { x0: 0, x1: 1, yBottom: 0.58 } : { x0: 0, x1: 1 };
            const w = 0.36 * 1080;
            const h = w / 0.68;
            return { x0: 0, x1: 1, yBottom: (1920 - h - 1920 * 0.06) / 1920 };
        }
        const W = ratio === '1:1' ? 1080 : 1920;
        const H = 1080;
        if (strip) return right ? { x0: 0, x1: 0.66 } : { x0: 0.34, x1: 1 };
        const m = H * 0.05;
        const w = (H - 2 * m) * 0.68;
        return right ? { x0: 0, x1: (W - w - 2 * m) / W } : { x0: (w + 2 * m) / W, x1: 1 };
    },

    setAvatarLayout(layout) {
        if (!this.project.avatar) return;
        this.checkpoint();
        this.project.avatar.layout = layout;
        delete this.project.avatar.box;
        this.save();
        this.setupAvatar();
        this.syncAvatar(this.isPlaying);
        this.drawCaption(this.currentTime(), true);
    },

    removeAvatar() {
        if (!this.project.avatar) return;
        const own = this.project.avatar.loop === false;
        if (!confirm(own ? 'Remove the avatar picture? Its voice stays as the voiceover.' : 'Remove the presenter avatar from this video?')) return;
        this.checkpoint();
        this.project.avatar = null;
        this.save();
        this.setupAvatar();
        this.drawCaption(this.currentTime(), true);
    },

    sceneStart(index) {
        return this.project.scenes.slice(0, index).reduce((sum, s) => sum + this.sceneDuration(s), 0);
    },

    totalDuration() {
        return this.project.scenes.reduce((sum, s) => sum + this.sceneDuration(s), 0);
    },

    updateTimecode(offsetInScene = 0) {
        const el = document.getElementById('player-timecode');
        if (!el) return;
        const fmt = (sec) => {
            const s = Math.max(0, Math.floor(sec));
            return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        };
        el.textContent = `${fmt(this.sceneStart(this.currentSceneIndex) + offsetInScene)} / ${fmt(this.totalDuration())}`;
    },

    selectScene(index) {
        if (!this.project.scenes[index]) return;
        document.querySelectorAll('.scene-progress').forEach(b => { b.style.width = '0'; });
        this.currentSceneIndex = index;
        const scene = this.scene();
        this.syncAvatar(this.isPlaying);
        if (this.style && JSON.stringify(this.lookFor(scene)) !== this.loadedLookKey) {
            this.refreshCaptionStyle().then(() => { this.syncCaptionControls(); this.drawCaption(this.currentTime(), true); });
        } else {
            this.updateCaptionScopeHint();
        }

        document.querySelectorAll('.scene-block').forEach((b, i) => {
            b.classList.toggle('active', i === index);
            if (i === index) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });

        const imgEl = document.getElementById('player-media-img');
        let vidEl = document.getElementById('player-media-vid');
        const assetPath = scene.localAssetPath;
        if (assetPath && this.isVideoPath(assetPath)) {
            const ready = document.getElementById('player-media-vid-next');
            if (this.isPlaying && ready && ready.dataset.path === assetPath) {
                // Already loaded in the background while playing: swap the two players (the ids follow the one on screen)
                vidEl.pause();
                vidEl.style.display = 'none';
                vidEl.id = 'player-media-vid-next';
                vidEl.dataset.path = '';
                ready.id = 'player-media-vid';
                vidEl = ready;
            } else {
                vidEl.src = toFileUrl(assetPath);
            }
            this.fitClipSpeed(vidEl, scene);
            vidEl.style.display = 'block';
            imgEl.style.display = 'none';
            // A preloaded clip already sits on its first frame: seeking again would only add a pause
            if (vidEl.currentTime > 0.05) vidEl.currentTime = 0;
            if (this.isPlaying) vidEl.play().catch(() => {});
        } else {
            vidEl.pause();
            vidEl.style.display = 'none';
            imgEl.src = assetPath ? toFileUrl(assetPath) : 'assets/img/icon-512.png';
            imgEl.style.display = 'block';
        }

        const preview = document.getElementById('asset-preview');
        const kind = document.getElementById('asset-kind');
        if (preview) {
            const thumb = this.thumbUrl(scene);
            preview.style.backgroundImage = thumb ? `url('${thumb}')` : 'none';
            preview.style.aspectRatio = (this.project.aspectRatio || '16:9').replace(':', ' / ');
            if (kind) kind.textContent = this.isVideoPath(assetPath) ? 'Video clip' : (assetPath ? 'Image' : 'No visual');
            // Video clips have no image thumbnail: show the clip's first frame
            let clip = preview.querySelector('video');
            if (this.isVideoPath(assetPath)) {
                if (!clip) {
                    clip = document.createElement('video');
                    clip.muted = true;
                    clip.preload = 'metadata';
                    preview.insertBefore(clip, kind);
                }
                clip.src = toFileUrl(assetPath) + '#t=0.5';
            } else if (clip) {
                clip.remove();
            }
        }

        const textInput = document.getElementById('edit-scene-text');
        if (textInput) textInput.value = scene.narration || scene.text || '';
        const styleSelect = document.getElementById('edit-caption-style');
        if (styleSelect) styleSelect.value = this.project.captionTemplate || 'mrbeast';
        this.syncMotionGrid();
        const info = document.getElementById('scene-info');
        if (info) info.textContent = `#${index + 1} of ${this.project.scenes.length} · ${this.sceneDuration(scene).toFixed(1)}s`;

        this.updateTimecode(0);
        this.lastPhraseKey = null;
        this.drawCaption(0, true);
        this.applyMotion(this.isPlaying);
    },

    // ------------------------------------------------------------------
    // Editing
    // ------------------------------------------------------------------

    onTextChange(newText) {
        const scene = this.scene();
        if (!scene) return;
        // One undo step per typing burst
        if (!this.typingBurst) this.checkpoint();
        clearTimeout(this.typingBurst);
        this.typingBurst = setTimeout(() => { this.typingBurst = null; }, 1200);
        scene.narration = newText;
        scene.text = newText;
        const title = document.querySelectorAll('.scene-block .scene-block-title')[this.currentSceneIndex];
        if (title) title.textContent = newText || `Scene ${this.currentSceneIndex + 1}`;
        this.drawCaption(this.currentTime(), true);
        this.save();
    },

    async onStyleChange(newStyle) {
        this.checkpoint();
        const presets = Array.isArray(this.project.captionPresets) ? this.project.captionPresets : [];
        const builtin = this.builtinStyles.some(b => b.value === newStyle);
        // "No captions" (or leaving it) always applies to the whole video
        const target = (newStyle === 'none' || this.project.captionTemplate === 'none') ? null : this.editTarget().look;
        if (target) {
            target.template = newStyle;
            target.preset = builtin ? null : (presets.find(p => p.name === newStyle) || target.preset || null);
        } else {
            this.project.captionTemplate = newStyle;
            this.project.captionPreset = builtin ? null : (presets.find(p => p.name === newStyle) || this.project.captionPreset || null);
        }
        this.renderTimeline();
        this.save();
        await this.refreshCaptionStyle();
        this.syncCaptionControls();
        this.drawCaption(this.currentTime(), true);
    },

    applyAsset(filePath) {
        const scene = this.scene();
        if (!scene) return;
        this.checkpoint();
        scene.localAssetPath = filePath;
        scene.isLocalAssetVideo = this.isVideoPath(filePath);
        this.renderTimeline();
        this.selectScene(this.currentSceneIndex);
        this.save();
    },

    async replaceAsset() {
        if (!window.electronAPI || !window.electronAPI.selectImageFile) return;
        const filePath = await window.electronAPI.selectImageFile();
        if (filePath) this.applyAsset(filePath);
    },

    renumber() {
        this.project.scenes.forEach((s, i) => { s.scene_number = i + 1; });
    },

    moveScene(delta) {
        const from = this.currentSceneIndex;
        const to = from + delta;
        if (to < 0 || to >= this.project.scenes.length) return;
        this.checkpoint();
        const [scene] = this.project.scenes.splice(from, 1);
        this.project.scenes.splice(to, 0, scene);
        this.renumber();
        this.currentSceneIndex = to;
        this.renderTimeline();
        this.selectScene(to);
        this.save();
    },

    duplicateScene() {
        this.checkpoint();
        const copy = JSON.parse(JSON.stringify(this.scene()));
        this.project.scenes.splice(this.currentSceneIndex + 1, 0, copy);
        this.renumber();
        this.renderTimeline();
        this.selectScene(this.currentSceneIndex + 1);
        this.save();
    },

    deleteScene() {
        if (this.project.scenes.length <= 1) {
            alert('A video needs at least one scene.');
            return;
        }
        if (!confirm(`Delete scene #${this.currentSceneIndex + 1}? Its voiceover is removed from the video too. (Ctrl+Z brings it back)`)) return;
        this.stopPlayback();
        this.checkpoint();
        this.project.scenes.splice(this.currentSceneIndex, 1);
        this.renumber();
        const next = Math.min(this.currentSceneIndex, this.project.scenes.length - 1);
        this.currentSceneIndex = next;
        this.renderTimeline();
        this.selectScene(next);
        this.save();
    },

    addScene() {
        this.checkpoint();
        const newNum = this.project.scenes.length + 1;
        this.project.scenes.push({
            scene_number: newNum,
            narration: `New scene narration text for scene ${newNum}`,
            text: `New scene narration text for scene ${newNum}`,
            duration: 3.5,
            localAssetPath: null
        });
        this.renderTimeline();
        this.selectScene(this.project.scenes.length - 1);
        this.save();
    },

    // ------------------------------------------------------------------
    // Media search (web images / stock images / stock videos)
    // ------------------------------------------------------------------

    openMediaSearch() {
        if (!this.project.desktopJobId) {
            alert('Media search is available for videos created in this app. Use Upload to pick a file from your PC.');
            return;
        }
        const scene = this.scene();
        const query = document.getElementById('media-query');
        const suggested = (Array.isArray(scene.search_terms) && scene.search_terms[0])
            || (scene.narration || '').split(/\s+/).filter(w => w.length > 3).slice(0, 5).join(' ');
        query.value = suggested || '';
        document.getElementById('media-modal').style.display = 'flex';
        this.setMediaSource(this.mediaSource);
        if (query.value) this.runMediaSearch(1);
        setTimeout(() => query.focus(), 50);
    },

    closeMediaSearch() {
        document.getElementById('media-modal').style.display = 'none';
    },

    setMediaSource(source) {
        this.mediaSource = source;
        document.querySelectorAll('.media-tab').forEach(t => t.classList.toggle('active', t.dataset.source === source));
        const ai = source === 'ai';
        document.getElementById('media-ai').style.display = ai ? 'grid' : 'none';
        ['media-grid', 'media-status'].forEach(id => { document.getElementById(id).style.display = ai ? 'none' : ''; });
        document.getElementById('media-search-form').style.visibility = ai ? 'hidden' : 'visible';
        document.getElementById('media-more').parentElement.style.display = ai ? 'none' : 'flex';
        if (ai) {
            this.openAiImage();
            return;
        }
        if (document.getElementById('media-query').value.trim()) this.runMediaSearch(1);
    },

    // ------------------------------------------------------------------
    // AI picture for the selected scene (Google Flow) with a style preset
    // ------------------------------------------------------------------

    async openAiImage() {
        const scene = this.scene();
        const box = document.getElementById('ai-img-prompt');
        if (scene && (!box.value || box.dataset.scene !== String(this.currentSceneIndex))) {
            box.value = scene.image_prompt || `A clear, detailed scene that shows: ${(scene.narration || scene.text || '').trim()}`;
            box.dataset.scene = String(this.currentSceneIndex);
            document.getElementById('ai-img-result').innerHTML = '<div class="ai-empty"><i data-lucide="image" class="icon-md"></i><span>Your picture appears here</span></div>';
        }
        const chips = document.getElementById('ai-preset-chips');
        if (!this.aiPresets) {
            this.aiPresets = [];
            try {
                const res = await window.electronAPI.imagePresetsList();
                this.aiPresets = res && res.presets ? res.presets : [];
            } catch (e) { /* none */ }
        }
        let chosen = '';
        try { chosen = localStorage.getItem('vp_ai_preset') || ''; } catch (e) { /* storage unavailable */ }
        if (!this.aiPresets.some(p => String(p.id) === chosen)) {
            chosen = String((this.aiPresets.find(p => /realistic cinematic/i.test(p.name)) || this.aiPresets[0] || {}).id || '');
        }
        chips.innerHTML = '<button type="button" data-id="">No style</button>' + this.aiPresets.map(p =>
            `<button type="button" data-id="${p.id}" title="${escapeHtml(p.instruction)}">${p.own ? '★ ' : ''}${escapeHtml(p.name)}</button>`).join('');
        const mark = (id) => chips.querySelectorAll('button').forEach(b => b.classList.toggle('is-on', b.dataset.id === id));
        mark(chosen);
        this.aiPresetId = chosen;
        chips.onclick = (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            this.aiPresetId = b.dataset.id;
            try { localStorage.setItem('vp_ai_preset', b.dataset.id); } catch (err) { /* storage unavailable */ }
            mark(b.dataset.id);
        };
        if (window.lucide) window.lucide.createIcons();
    },

    async generateAiImage() {
        const btn = document.getElementById('ai-img-generate');
        const status = document.getElementById('ai-img-status');
        const result = document.getElementById('ai-img-result');
        const prompt = document.getElementById('ai-img-prompt').value.trim();
        if (!prompt) return this.notify('Write what the picture should show.', 'error');
        const preset = (this.aiPresets || []).find(p => String(p.id) === String(this.aiPresetId));
        const sceneIndex = this.currentSceneIndex;
        btn.disabled = true;
        status.textContent = 'Google Flow is drawing your picture (about 30 seconds)...';
        result.innerHTML = '<div class="ai-empty"><span class="vs-spinner"></span><span>Drawing...</span></div>';
        try {
            const res = await window.electronAPI.aiImageGenerate({
                prompt, style: preset ? preset.instruction : '', aspectRatio: this.project.aspectRatio || '16:9',
                workDir: this.project.workDir, sceneNumber: sceneIndex + 1
            });
            if (!res || !res.ok) throw new Error((res && res.message) || 'The picture could not be made');
            status.textContent = preset ? `Style: ${preset.name}` : 'Done';
            result.innerHTML = `<img src="${escapeHtml(toFileUrl(res.path))}" alt="AI picture">
                <div style="display:flex; gap:8px;">
                    <button type="button" class="btn btn-primary btn-sm" style="flex:1; justify-content:center;" id="ai-img-use"><i data-lucide="check" class="icon-xs"></i> Use this picture</button>
                    <button type="button" class="btn btn-ghost btn-sm" onclick="Editor.generateAiImage()"><i data-lucide="refresh-cw" class="icon-xs"></i> Again</button>
                </div>`;
            document.getElementById('ai-img-use').onclick = () => {
                if (this.currentSceneIndex !== sceneIndex) this.selectScene(sceneIndex);
                const scene = this.scene();
                if (scene) { scene.image_prompt = prompt; scene.media_source = 'ai_images'; }
                this.applyAsset(res.path);
                this.closeMediaSearch();
                this.notify(`AI picture added to scene ${sceneIndex + 1}`);
            };
        } catch (e) {
            status.textContent = e.message;
            result.innerHTML = `<div class="ai-empty" style="color:#F87171;"><i data-lucide="alert-triangle" class="icon-md"></i><span>${escapeHtml(e.message)}</span></div>`;
        } finally {
            btn.disabled = false;
            if (window.lucide) window.lucide.createIcons();
        }
    },

    async runMediaSearch(page) {
        const query = document.getElementById('media-query').value.trim();
        const grid = document.getElementById('media-grid');
        const status = document.getElementById('media-status');
        const more = document.getElementById('media-more');
        if (!query) return;

        const token = (this.mediaSearchToken || 0) + 1;
        this.mediaSearchToken = token;
        this.mediaPage = page;
        const shape = this.mediaTileShape();
        if (page === 1) {
            // Placeholder tiles while the search runs, so the window does not look frozen
            grid.innerHTML = Array.from({ length: 15 }, () => `<div class="media-item skeleton ${shape}"></div>`).join('');
            grid.scrollTop = 0;
        }
        status.textContent = 'Searching...';
        more.style.display = 'none';

        // Stock sources use the local stock engine (no web/Google logic involved)
        if (this.mediaSource === 'stock_images' || this.mediaSource === 'stock_videos' || this.mediaSource === 'videos') {
            const kind = this.mediaSource === 'stock_images' ? 'photo' : 'video';
            const count = Math.min(15 * page, 50);
            const res = await window.electronAPI.stockMediaSearch({
                query, kind, count, aspectRatio: this.project.aspectRatio || '16:9'
            });
            if (token !== this.mediaSearchToken) return;
            grid.querySelectorAll('.media-item').forEach(el => el.remove());
            if (!res || !res.ok) {
                const reason = (res && (res.error || res.message)) || 'unknown error';
                if (res && res.code === 'no-stock-provider') {
                    status.textContent = 'No stock provider selected. Turn one on in Create Video, then search again.';
                } else {
                    status.textContent = 'Stock search failed: ' + reason + ' — check the keyless providers in Create Video.';
                }
                return;
            }
            const items = res.items || [];
            if (!items.length) {
                status.textContent = 'No stock results. Try different words or another tab.';
                return;
            }
            status.textContent = 'Click a result to use it for this scene.';
            grid.insertAdjacentHTML('beforeend', items.map((item) => {
                const data = encodeURIComponent(JSON.stringify({ url: item.url, type: item.type }));
                const credit = [item.provider, item.type, item.attribution, item.license].filter(Boolean).join(' · ');
                return `<div class="media-item ${shape}" data-item="${data}" title="${escapeHtml(credit)}" onclick="Editor.pickMedia(this)">
                            <img src="${escapeHtml(item.thumbnail || item.url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"
                                 onload="this.classList.add('loaded')" onerror="this.closest('.media-item').remove()">
                            ${credit ? `<span class="media-badge" style="left:6px;right:auto;max-width:calc(100% - 12px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(credit)}</span>` : ''}
                        </div>`;
            }).join(''));
            // Stock search takes a count instead of pages; show more only when the request was filled
            more.style.display = items.length >= count ? 'inline-flex' : 'none';
            return;
        }

        const res = await window.electronAPI.searchMedia({
            videoId: this.project.desktopJobId, query, source: this.mediaSource,
            aspectRatio: this.project.aspectRatio || '16:9', page
        });
        if (token !== this.mediaSearchToken) return; // a newer search replaced this one

        grid.querySelectorAll('.media-item.skeleton').forEach(el => el.remove());
        if (!res || !res.success) {
            status.textContent = 'Search failed: ' + (res ? res.error : 'unknown error');
            return;
        }
        const items = res.items || [];
        if (page === 1 && !items.length) {
            status.textContent = 'No results. Try different words or another tab.';
            return;
        }
        status.textContent = 'Click a result to use it for this scene.';
        grid.insertAdjacentHTML('beforeend', items.map((item) => {
            const data = encodeURIComponent(JSON.stringify({ url: item.url, type: item.type }));
            const badge = item.type === 'video'
                ? `▶ ${item.duration ? item.duration + 's' : 'Video'}`
                : (item.width && item.height ? `${item.width}×${item.height}` : item.provider || '');
            // Lazy <img>: only tiles on screen load, and the small thumbnail is preferred over the full file
            return `<div class="media-item ${shape}" data-item="${data}" onclick="Editor.pickMedia(this)">
                        <img src="${escapeHtml(item.thumb || item.url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"
                             onload="this.classList.add('loaded')" onerror="this.closest('.media-item').remove()">
                        ${badge ? `<span class="media-badge">${escapeHtml(badge)}</span>` : ''}
                    </div>`;
        }).join(''));
        // Web search returns one page; stock sources can page further
        more.style.display = this.mediaSource !== 'web' && items.length ? 'inline-flex' : 'none';
    },

    /** Tile shape matching the video: 16:9 landscape, 9:16 portrait or 1:1 */
    mediaTileShape() {
        const ratio = (this.project && this.project.aspectRatio) || '16:9';
        return ratio === '9:16' ? 'portrait' : (ratio === '1:1' ? 'square' : '');
    },

    async pickMedia(el) {
        if (el.classList.contains('loading')) return;
        const item = JSON.parse(decodeURIComponent(el.dataset.item));
        const workDir = this.project.workDir;
        if (!workDir) {
            alert('This project has no folder on disk; re-create the video to use media search.');
            return;
        }
        el.classList.add('loading');
        const res = await window.electronAPI.downloadMedia({ workDir, url: item.url, type: item.type });
        el.classList.remove('loading');
        if (!res || !res.success) {
            document.getElementById('media-status').textContent = 'That file could not be downloaded (' + (res ? res.error : 'error') + '). Try another result.';
            return;
        }
        this.applyAsset(res.path);
        this.closeMediaSearch();
    },

    // ------------------------------------------------------------------
    // Playback
    // ------------------------------------------------------------------

    prevScene() {
        if (this.currentSceneIndex > 0) {
            this.selectScene(this.currentSceneIndex - 1);
            if (this.isPlaying) this.playCurrentScene();
        }
    },

    nextScene() {
        if (this.currentSceneIndex < this.project.scenes.length - 1) {
            this.selectScene(this.currentSceneIndex + 1);
            if (this.isPlaying) this.playCurrentScene();
        }
    },

    setPlayIcon(playing) {
        const btn = document.getElementById('btn-play-pause');
        if (btn) btn.innerHTML = `<i data-lucide="${playing ? 'pause' : 'play'}" class="icon-xs" id="play-icon"></i>`;
        if (window.lucide) window.lucide.createIcons();
    },

    playCurrentScene() {
        const audioEl = document.getElementById('player-audio');
        const vidEl = document.getElementById('player-media-vid');
        const scene = this.scene();
        clearTimeout(this.silentTimer);
        this.silentStartedAt = null;
        if (!scene) return this.stopPlayback();

        if (vidEl.style.display !== 'none') vidEl.play().catch(() => {});
        this.applyMotion(true);
        if (scene.localAudioPath) {
            let voice = audioEl;
            const ready = document.getElementById('player-audio-next');
            if (ready && ready.dataset.path === scene.localAudioPath) {
                audioEl.pause();
                audioEl.id = 'player-audio-next';
                audioEl.dataset.path = '';
                ready.id = 'player-audio';
                voice = ready;
            } else {
                audioEl.src = toFileUrl(scene.localAudioPath);
            }
            voice.currentTime = 0;
            voice.play().catch(() => this.onSceneAudioEnded());
        } else {
            this.silentStartedAt = performance.now();
            this.silentTimer = setTimeout(() => this.onSceneAudioEnded(), this.sceneDuration(scene) * 1000);
        }
        this.captionLoop();
        this.syncAvatar(true);
        this.preloadNextScene();
    },

    /**
     * Load the next scene's clip and voice in the background players, so the change to it is instant
     * (one player loading a new file at the cut showed a frozen frame and a short silence)
     */
    preloadNextScene() {
        const next = this.project.scenes[this.currentSceneIndex + 1];
        if (!next) return;
        const vid = document.getElementById('player-media-vid-next');
        const assetPath = next.localAssetPath;
        if (vid && assetPath && this.isVideoPath(assetPath) && vid.dataset.path !== assetPath) {
            vid.src = toFileUrl(assetPath);
            vid.dataset.path = assetPath;
            // A hidden player stops at the file's details; a tiny seek makes it decode the first frame too
            vid.addEventListener('loadedmetadata', () => { vid.currentTime = 0.001; }, { once: true });
            vid.load();
        } else if (assetPath && !this.isVideoPath(assetPath)) {
            new Image().src = toFileUrl(assetPath);
        }
        const voice = document.getElementById('player-audio-next');
        if (voice && next.localAudioPath && voice.dataset.path !== next.localAudioPath) {
            voice.src = toFileUrl(next.localAudioPath);
            voice.dataset.path = next.localAudioPath;
            voice.load();
        }
    },

    /** Like the final render: a clip a little shorter than its scene plays up to 1.5x slower instead of looping */
    fitClipSpeed(vidEl, scene) {
        const apply = () => {
            const clip = vidEl.duration, len = this.sceneDuration(scene);
            const rate = clip > 0.5 && clip < len ? Math.max(clip / len, 1 / 1.5) : 1;
            vidEl.defaultPlaybackRate = rate;
            vidEl.playbackRate = rate;
        };
        if (vidEl.readyState >= 1) apply(); else vidEl.addEventListener('loadedmetadata', apply, { once: true });
    },

    onSceneAudioEnded() {
        if (!this.isPlaying) return;
        if (this.currentSceneIndex < this.project.scenes.length - 1) {
            this.selectScene(this.currentSceneIndex + 1);
            this.playCurrentScene();
        } else {
            this.stopPlayback();
        }
    },

    stopPlayback() {
        clearTimeout(this.silentTimer);
        clearInterval(this.captionTimer);
        this.silentStartedAt = null;
        document.getElementById('player-audio').pause();
        document.getElementById('player-media-vid').pause();
        ['player-audio-next', 'player-media-vid-next'].forEach(id => {
            const el = document.getElementById(id);
            if (el) { el.pause(); el.dataset.path = ''; }
        });
        document.getElementById('player-avatar')?.pause();
        this.isPlaying = false;
        this.setPlayIcon(false);
        this.applyMotion(false);
    },

    togglePlay() {
        if (!this.scene()) return;
        if (this.isPlaying) {
            this.stopPlayback();
        } else {
            this.isPlaying = true;
            this.setPlayIcon(true);
            this.playCurrentScene();
        }
    },

    // ------------------------------------------------------------------
    // Render
    // ------------------------------------------------------------------

    showRenderModal() {
        document.getElementById('render-modal-success-actions').style.display = 'none';
        document.getElementById('render-modal-error-actions').style.display = 'none';
        document.getElementById('render-modal-title').textContent = 'Rendering Master Video';
        document.getElementById('render-modal-msg').textContent = 'Queued: rendering starts when the current job finishes...';
        document.getElementById('render-modal-bar').style.width = '5%';
        document.getElementById('render-modal-percent').textContent = '5%';
        document.getElementById('render-modal').style.display = 'flex';
    },

    closeRenderModal() {
        document.getElementById('render-modal').style.display = 'none';
    },

    showRenderError(message) {
        document.getElementById('render-modal-title').textContent = 'Render Failed';
        document.getElementById('render-modal-msg').innerHTML = `<span style="color:#F87171;">${escapeHtml(message || 'Unknown error')}</span>`;
        document.getElementById('render-modal-error-actions').style.display = 'flex';
        if (window.lucide) window.lucide.createIcons();
    },

    async startRender() {
        if (!this.project.scenes.length) return alert('No scenes to render!');
        if (!window.electronAPI || !window.electronAPI.renderStoryboard) return alert('Rendering is only available in the VidPulse desktop app.');

        this.stopPlayback();
        this.showRenderModal();
        this.renderBackground = false;
        const bg = document.getElementById('render-modal-bg-actions');
        if (bg) bg.style.display = 'flex';
        try {
            const result = await window.electronAPI.renderStoryboard(this.project);
            if (bg) bg.style.display = 'none';
            // Sent to the background: a note here (the app also shows a Windows notification)
            if (this.renderBackground) {
                if (result && result.success) {
                    this.renderedVideoPath = result.videoPath;
                    const downloadBtn = document.getElementById('btn-download-video');
                    if (downloadBtn) { downloadBtn.style.display = 'inline-flex'; downloadBtn.innerHTML = '<i data-lucide="play" class="icon-xs"></i> Open Video'; if (window.lucide) window.lucide.createIcons(); }
                    this.notify('Your video is ready. Use Open Video at the top, or find it in My Videos.');
                } else {
                    this.notify('Render failed: ' + ((result && result.error) || 'unknown error'), 'error');
                }
                return;
            }
            if (result && result.redirected) return; // website: the render continues in My Videos / My Jobs
            if (result && result.success) {
                this.renderedVideoPath = result.videoPath;
                const downloadBtn = document.getElementById('btn-download-video');
                if (downloadBtn) {
                    downloadBtn.style.display = 'inline-flex';
                    downloadBtn.innerHTML = '<i data-lucide="play" class="icon-xs"></i> Open Video';
                }
                document.getElementById('render-modal-title').textContent = 'Video Ready';
                document.getElementById('render-modal-msg').innerHTML = `<span style="color:var(--primary); font-weight:700;">✨ Video rendered successfully!</span><br><span style="font-size:0.8rem; color:#94A3B8;">Saved to: ${escapeHtml(result.videoPath)}</span>`;
                document.getElementById('render-modal-success-actions').style.display = 'flex';
                if (window.lucide) window.lucide.createIcons();
            } else {
                this.showRenderError(result ? result.error : 'Unknown error');
            }
        } catch (err) {
            if (bg) bg.style.display = 'none';
            if (this.renderBackground) return this.notify('Render stopped: ' + err.message, 'error');
            this.showRenderError(err.message);
        }
    },

    /** Close the render window; the render keeps going in the app (Active Jobs) */
    renderInBackground() {
        this.renderBackground = true;
        this.closeRenderModal();
        this.notify('Rendering in the background. You can keep editing or go to Active Jobs; you get a notification when it is ready.');
    },

    /**
     * Voice clips made while this page was closed (Retry voice runs in the app, not in the page):
     * copy them from the saved project into the one open here
     */
    async syncVoiceFromDisk() {
        if (!window.electronAPI || !window.electronAPI.getJobProject || !this.project.projectId) return false;
        let disk = null;
        try { disk = await window.electronAPI.getJobProject(this.project.projectId); } catch (e) { return false; }
        if (!disk || !Array.isArray(disk.scenes)) return false;
        let changed = 0;
        this.project.scenes.forEach((scene, i) => {
            const d = disk.scenes[i];
            if (!d || scene.localAudioPath || !d.localAudioPath) return;
            if ((d.narration || d.text || '') !== (scene.narration || scene.text || '')) return;
            ['localAudioPath', 'duration', 'audio_duration', 'speechDuration', 'wordTimestamps', 'wordTimesSource', 'voiceDone', 'voiceEngine'].forEach(k => { if (k in d) scene[k] = d[k]; });
            delete scene.voiceError;
            changed++;
        });
        if (changed) {
            this.save();
            this.renderTimeline();
            this.selectScene(this.currentSceneIndex);
        }
        this.updateVoiceRetryBar();
        return changed;
    },

    /** Follow a voice retry that runs in the background (from here or from Active Jobs) */
    watchVoiceJob() {
        if (!window.electronAPI || !window.electronAPI.onJobsUpdate) return;
        window.electronAPI.onJobsUpdate((jobs) => {
            const job = (jobs || []).find(j => j.id === this.project.projectId);
            if (!job) return;
            const btn = document.getElementById('voice-retry-btn');
            if (job.voiceRetrying) {
                this.voiceJobRunning = true;
                if (btn && !btn.disabled) { btn.disabled = true; btn.innerHTML = '<span class="vs-spinner"></span> Making voice in the background...'; }
            } else if (this.voiceJobRunning) {
                this.voiceJobRunning = false;
                if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="rotate-ccw" class="icon-xs"></i> Retry voice'; }
                this.syncVoiceFromDisk().then((n) => { if (n) this.notify(`Voice ready for ${n} scene(s).`); });
            }
        });
    },

    handleRenderProgress(data) {
        document.getElementById('render-modal-bar').style.width = `${data.percent}%`;
        document.getElementById('render-modal-percent').textContent = `${data.percent}%`;
        if (data.message) document.getElementById('render-modal-msg').textContent = data.message;
    },

    openOutputFolder() {
        if (window.electronAPI && window.electronAPI.openFolder) window.electronAPI.openFolder();
    },

    playFinalVideo() {
        if (this.renderedVideoPath && window.electronAPI && window.electronAPI.openFile) window.electronAPI.openFile(this.renderedVideoPath);
    },

    downloadVideo() {
        this.playFinalVideo();
    }
};

/**
 * Local Windows path -> file:/// URL (a raw "C:\..." path is read as a URL with scheme "c:")
 */
function toFileUrl(filePath) {
    if (!filePath) return '';
    if (/^(https?|file|data|blob):/i.test(filePath)) return filePath;
    const encoded = filePath.replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/');
    return 'file:///' + encoded.replace(/^([A-Za-z])%3A/, '$1:');
}

function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

document.addEventListener('DOMContentLoaded', () => {
    Editor.init();
});
