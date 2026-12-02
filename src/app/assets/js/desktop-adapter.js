/**
 * VidPulse AI Desktop - Live Client Adapter
 * Seamlessly integrates web UI with local hardware-accelerated video rendering engine.
 * 100% Local Engine: Zero VPS dispatch, local transcription, local asset fetching, and controlled editor rendering.
 */

window.isDesktopApp = (typeof window.electronAPI !== 'undefined');

const DesktopAdapter = {
    async init() {
        if (!window.isDesktopApp) return;

        console.log('[DesktopAdapter] Running in VidPulse Desktop App Mode (100% Local Engine Active)...');

        // 2. Hook native file picker for audio uploads
        this.hookNativeFilePickers();

        // 3. Override video generation trigger to use local engine instead of VPS
        this.hookVideoGeneration();

        // 4. Route external links (Blogs, Guides, Docs) to OS browser
        this.hookExternalLinks();

        // 5. My Jobs / My Videos from the local background queue (dashboard page only)
        const hookJobs = () => { if (window.Dashboard && !this._jobsHooked) { this._jobsHooked = true; this.hookLocalJobs(); } };
        hookJobs();
        setTimeout(hookJobs, 800);

        // 6. GPU status pill (top bar) + the global policy used by job cards
        this.hookGpuStatus();
    },

    hookExternalLinks() {
        document.addEventListener('click', (e) => {
            const target = e.target.closest('a');
            if (target && target.href) {
                const href = target.getAttribute('href') || '';
                if (href.startsWith('http') && (href.includes('/blog') || href.includes('/guide') || href.includes('/affiliate') || href.includes('/docs') || (!href.includes(window.location.host) && !href.includes('127.0.0.1')))) {
                    e.preventDefault();
                    if (window.electronAPI && window.electronAPI.openExternal) {
                        window.electronAPI.openExternal(href);
                    }
                }
            }
        });
    },

    hookNativeFilePickers() {
        if (!window.electronAPI || typeof window.electronAPI.selectAudioFile !== 'function') return;
        // Support all audio file pickers on dashboard
        const pickers = ['btn-upload-audio', 'audio-upload-btn', 'btn-select-audio', 'audio-dropzone'];
        pickers.forEach(id => {
            const el = document.getElementById(id);
            if (!el || el._vpNativePicker) return;
            el._vpNativePicker = true;
            // Capture phase + stopImmediatePropagation: only the native picker opens (not the web file box too)
            el.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.stopImmediatePropagation) e.stopImmediatePropagation();
                let filePath = null;
                try {
                    filePath = await window.electronAPI.selectAudioFile();
                } catch (err) {
                    console.warn('[DesktopAdapter] Audio picker failed:', err);
                }
                if (filePath) this.attachLocalAudio(filePath);
            }, true);
        });
    },

    /** Shows a voiceover picked from this PC the same way as an uploaded one */
    attachLocalAudio(filePath) {
        window.customAudioFilePath = filePath;
        if (window.Dashboard) {
            window.Dashboard.uploadedAudioPath = filePath;
            window.Dashboard.selectedAudioFile = null;
            window.Dashboard.preSplitScenes = [];
        }
        const fileName = String(filePath).split(/[\\/]/).pop();
        const nameEl = document.getElementById('audio-file-name');
        if (nameEl) nameEl.textContent = fileName;
        const metaEl = document.getElementById('audio-file-meta');
        if (metaEl) metaEl.textContent = 'From this PC';
        const player = document.getElementById('audio-player-element');
        if (player) {
            try {
                player.src = this.fileUrl(filePath);
                player.onloadedmetadata = () => {
                    const dur = player.duration;
                    if (!isFinite(dur) || dur <= 0) return;
                    if (window.Dashboard) window.Dashboard.uploadedAudioDuration = dur;
                    if (metaEl) metaEl.textContent = `Duration: ${Math.floor(dur / 60)}:${String(Math.round(dur % 60)).padStart(2, '0')} • From this PC`;
                };
            } catch (e) {}
        }
        const resultBox = document.getElementById('audio-result-container');
        if (resultBox) resultBox.classList.remove('hidden');
        const labelEl = document.getElementById('custom-audio-filename') || document.getElementById('audio-upload-label');
        if (labelEl) labelEl.textContent = `Attached: ${fileName}`;
        if (window.Toast) Toast.success(`Audio attached: ${window.escapeHtml ? escapeHtml(fileName) : fileName}`);
    },

    hookVideoGeneration() {
        // Override Dashboard.generateVideo directly to guarantee NO VPS dispatching
        const attachOverride = () => {
            if (window.Dashboard && !window.Dashboard._desktopHooked) {
                const originalGenerate = window.Dashboard.generateVideo.bind(window.Dashboard);
                window.Dashboard.generateVideo = async () => {
                    if (window.isDesktopApp) {
                        await this.startLocalVideoGeneration();
                    } else {
                        await originalGenerate();
                    }
                };
                window.Dashboard._desktopHooked = true;
            }

            const generateBtn = document.getElementById('generate-btn') || document.getElementById('btn-generate');
            if (generateBtn && !generateBtn._desktopBound) {
                generateBtn.onclick = async (e) => {
                    if (window.isDesktopApp) {
                        e.preventDefault();
                        e.stopPropagation();
                        await this.startLocalVideoGeneration();
                    }
                };
                generateBtn._desktopBound = true;
            }
        };

        attachOverride();
        setTimeout(attachOverride, 500);
        setTimeout(attachOverride, 1500);
    },

    // ------------------------------------------------------------------
    // Free trial: one video per PC. It counts as used as soon as it is queued;
    // it is given back only if that video fails or is removed before it finishes.
    // ------------------------------------------------------------------
    trialJobId() {
        if (this._trialJobId === undefined) {
            try { this._trialJobId = localStorage.getItem('vp_trial_job_id') || null; } catch (e) { this._trialJobId = null; }
        }
        return this._trialJobId;
    },

    setTrialJobId(id) {
        this._trialJobId = id || null;
        this._trialJobSeen = false;
        try {
            if (id) localStorage.setItem('vp_trial_job_id', id);
            else localStorage.removeItem('vp_trial_job_id');
        } catch (e) {}
    },

    /** The trial video still on its way (or done): null when none, or it failed / was removed */
    activeTrialJob() {
        const id = this.trialJobId();
        if (!id) return null;
        const job = this.findJob(id);
        if (!job || ['failed', 'cancelled'].includes(job.status)) return null;
        return job;
    },

    isTrialUser() {
        const user = (window.Auth && Auth.user) || {};
        return !!window.isTrialMode || String(user.email || '').startsWith('trial_');
    },

    /** Who may start a video: a local offline session, a license, a signed-in account, or an unused trial */
    generateGate() {
        // Local-only build: the unlimited local offline session is fully licensed
        if (window.vidpulseLocalSession || window.vidpulseLocalOnly) return 'ok';
        if (window.activeLicense && window.activeLicense.key_code) return 'ok';
        if (Auth.isLoggedIn() && !this.isTrialUser()) return 'ok';
        if (window.isTrialMode) {
            if (this.activeTrialJob()) return 'trial-busy';
            if (!window.trialConsumed && (window.trialVideosRemaining ?? 1) > 0) return 'ok';
        }
        return 'trial-ended';
    },

    /** The server refused to start a video because this account has no active license (HTTP 402) */
    isLicenseError(text) {
        return /license_required|plan has ended|activate a license key/i.test(String(text || ''));
    },

    /** "Your plan has ended — activate a license key" with a button to the license screen */
    showLicenseRequired(message) {
        const msg = message || 'Your plan has ended. Please activate a license key to keep creating videos.';
        if (window.Dashboard && typeof window.Dashboard.openLicenseEndedModal === 'function') {
            window.Dashboard.openLicenseEndedModal(msg);
        } else if (window.DesktopAuth && typeof window.DesktopAuth.openLicenseScreen === 'function') {
            window.DesktopAuth.openLicenseScreen({ message: msg, allowBack: true });
        } else if (window.Toast) {
            Toast.error(msg);
        }
    },

    showTrialEnded() {
        const trialModal = document.getElementById('modal-trial-ended');
        if (trialModal) {
            trialModal.style.display = 'flex';
            if (window.lucide && typeof lucide.createIcons === 'function') lucide.createIcons();
        } else if (window.DesktopAuth) {
            DesktopAuth.openLicenseFromTrial();
        }
    },

    async startLocalVideoGeneration() {
        // One click = one video: ignore repeat clicks while this one is being added
        if (this._generating) return;
        this._generating = true;
        const btn = document.getElementById('generate-btn') || document.getElementById('btn-generate');
        if (btn) btn.disabled = true;
        try {
            await this.queueLocalVideo();
        } catch (err) {
            console.error('[DesktopAdapter] Generate failed:', err);
            if (window.Toast) Toast.error('We could not start your video. Please try again — if it keeps happening, restart VidPulse Studio.');
        } finally {
            this._generating = false;
            if (btn) btn.disabled = false;
        }
    },

    async queueLocalVideo() {
        if (!Auth.isLoggedIn()) {
            if (window.Toast) Toast.warning('Please sign in or activate with a license key.');
            return;
        }

        // License, signed-in account or free trial
        const gate = this.generateGate();
        if (gate === 'trial-busy') {
            if (window.Toast) Toast.info('Your free trial video is already in My Jobs. Activate a license key to make more videos.');
            return;
        }
        if (gate !== 'ok') {
            this.showTrialEnded();
            if (window.Toast) Toast.warning('Your 1-video free trial has ended. Please activate a hardware license key to continue.');
            return;
        }

        // Every wizard step filled in (jumps to the first unfinished step with a message)
        if (window.Dashboard && typeof window.Dashboard.validateBeforeGenerate === 'function' && !window.Dashboard.validateBeforeGenerate()) return;

        // AI images picked: the Google Flow account must be connected first
        if (window.AiImages && !(await window.AiImages.readyToGenerate())) return;

        const scriptInput = document.getElementById('script-input') || document.getElementById('script-text');
        const topicInput = document.getElementById('topic-input');
        const jsonInput = document.getElementById('json-input');
        const voiceSelect = document.getElementById('voice-select');
        const templateSelect = document.getElementById('template-select');
        const animSelect = document.getElementById('animation-select');

        const activeRatioBtn = document.querySelector('.aspect-ratio-selector .ratio-btn.active, .ratio-btn.active');
        const chosenRatio = activeRatioBtn?.dataset?.ratio ||
            document.getElementById('selected-aspect-ratio-input')?.value ||
            (window.Dashboard && window.Dashboard.selectedRatio) || '16:9';

        const scriptType = window.Dashboard ? (window.Dashboard.scriptType || 'topic') : 'topic';
        const isAudio = scriptType === 'audio';
        const isAvatar = scriptType === 'avatar';   // own avatar video: its voice is the voiceover
        const isJson = scriptType === 'json';
        // Only the box of the chosen mode is read: text left in another mode's box is never sent.
        // Your own voiceover needs no script: the app transcribes it.
        let userScript = scriptType === 'script' && scriptInput ? scriptInput.value.trim() : '';
        let topic = scriptType === 'topic' && topicInput ? topicInput.value.trim() : '';
        let preSplitScenes = null;
        let jsonLength = 0;

        // Scenes from pasted JSON (JSON mode, or JSON pasted into the script box) - same rules as the website
        const parseScenes = (raw) => {
            if (!window.Dashboard || typeof window.Dashboard.parseJsonPayload !== 'function') return null;
            const result = window.Dashboard.parseJsonPayload(raw);
            return (result && Array.isArray(result.scenes) && result.scenes.length) ? result : null;
        };
        const sceneLength = (scenes) => scenes.reduce((sum, s) => sum + (parseFloat(s.duration) || 0), 0);

        if (isJson) {
            let result = null;
            try {
                result = parseScenes(jsonInput ? jsonInput.value : '');
            } catch (err) {
                console.warn('[DesktopAdapter] JSON parse error:', err);
                if (window.Toast) Toast.error('Your JSON could not be read. Please check it and try again.');
                return;
            }
            if (!result) {
                if (window.Toast) Toast.error('JSON must contain a non-empty "scenes" array.');
                return;
            }
            for (let i = 0; i < result.scenes.length; i++) {
                const s = result.scenes[i];
                if (s.scene_number === undefined || s.narration === undefined || s.narration === '') {
                    if (window.Toast) Toast.error(`Scene ${i + 1} must contain "scene_number" and "narration".`);
                    return;
                }
            }
            userScript = result.script || result.scenes.map(s => s.narration).join(' ');
            const titleInput = document.getElementById('json-title-input')?.value?.trim();
            topic = titleInput || (userScript.substring(0, 80) + '...');
            preSplitScenes = result.scenes;
            const total = sceneLength(result.scenes);
            if (total > 0) {
                jsonLength = Math.min(3600, Math.max(15, Math.round(total)));
            } else {
                const jsonMins = parseFloat(document.getElementById('json-mins-input')?.value || '1');
                if (!isNaN(jsonMins) && jsonMins > 0) jsonLength = Math.min(3600, Math.max(15, Math.round(jsonMins * 60)));
            }
        } else if (scriptType === 'script' && userScript && /^[\s]*[\[{]/.test(userScript)) {
            // JSON pasted into the script box: use its scenes like the website does
            let auto = null;
            try { auto = parseScenes(userScript); } catch (e) { auto = null; }
            if (auto) {
                userScript = auto.script || auto.scenes.map(s => s.narration || '').join(' ');
                preSplitScenes = auto.scenes;
                const total = sceneLength(auto.scenes);
                if (total > 0) jsonLength = Math.round(total);
            }
        }

        let customAudio = null;
        if (isAudio) {
            customAudio = window.customAudioFilePath || null;
            // A file dropped onto the box: use it from this PC when the app can tell where it is
            const dropped = window.Dashboard && window.Dashboard.selectedAudioFile;
            if (!customAudio && dropped && window.electronAPI && typeof window.electronAPI.getPathForFile === 'function') {
                try { customAudio = window.electronAPI.getPathForFile(dropped) || null; } catch (e) { customAudio = null; }
            }
            if (!customAudio && window.Dashboard) customAudio = window.Dashboard.uploadedAudioPath || null;
        }

        let calculatedLength = 60;
        if (scriptType === 'topic') {
            const topicMins = parseFloat(document.getElementById('topic-mins-input')?.value || '1');
            calculatedLength = (!isNaN(topicMins) && topicMins > 0) ? Math.round(topicMins * 60) : (parseInt(document.getElementById('length-select')?.value) || 60);
        } else if (jsonLength > 0) {
            calculatedLength = jsonLength;
        } else {
            calculatedLength = parseInt(document.getElementById('length-select')?.value) || 60;
        }

        // Voices did not load: use the website's default voice rather than sending none
        const DEFAULT_VOICE = 'en-US-CoraNeural';
        const voiceId = (voiceSelect && voiceSelect.value) ? voiceSelect.value : DEFAULT_VOICE;

        const payload = {
            script_type: isJson ? 'script' : scriptType,
            user_script: userScript,
            topic: scriptType === 'topic' ? topic : (topic || (userScript ? userScript.substring(0, 80) + '...' : '')),
            video_length: calculatedLength,
            voice_id: voiceId,
            aspect_ratio: chosenRatio,
            caption_template: templateSelect ? templateSelect.value : 'mrbeast',
            animation_effect: animSelect ? animSelect.value : 'random',
            ai_motion_enabled: !!document.getElementById('ai-motion-enabled')?.checked,
            caption_animation: document.getElementById('caption-animation-select')?.value || '',
            caption_font: document.getElementById('caption-font-select')?.value || '',
            voice_speed: parseFloat(document.getElementById('voice-speed-select')?.value) || 1,
            voice_providers: (window.Dashboard && window.Dashboard.voiceProviders) || null,
            custom_audio_path: customAudio || null,
            image_source: document.getElementById('image-source-select')?.value || 'ai_images',
            image_duration: parseInt(document.getElementById('image-duration-select')?.value) || 0,
            image_pacing: document.getElementById('image-duration-select')?.value || '0',
            // ROUND 39 BUG-717: this is the adapter index.html actually loads. The
            // shot-template keys were only present in src/app/js/desktop-adapter.js,
            // so templates never reached the worker from desktop generation.
            shot_templates_enabled: document.getElementById('shot-templates-enabled')?.checked === true,
            shot_direction: document.getElementById('shot-templates-enabled')?.checked
                ? (document.getElementById('shot-direction-input')?.value || '').trim() : '',
            template_style: document.getElementById('template-style-input')?.value || 'auto',
            template_strength: document.getElementById('template-strength-input')?.value || 'medium',
            template_favorites: (document.getElementById('template-favorites-input')?.value || '').split(',').filter(Boolean),
            retention_templates_enabled: document.getElementById('retention-templates-enabled')?.checked === true,
            // BUG-708: mirror the long-form pacing keys from src/app/js/desktop-adapter.js.
            long_form_pacing_enabled: document.getElementById('long-form-pacing-enabled')?.checked === true &&
                (window.Dashboard && typeof window.Dashboard.effectiveVideoMinutes === 'function'
                    ? window.Dashboard.effectiveVideoMinutes() > 25 : false),
            long_form_threshold_minutes: 25,
            long_form_visuals_per_minute: 4,
            // AI images: the picture style added to every prompt
            ...(window.AiImages ? window.AiImages.payloadFields() : {}),
            // Background music picked on the create page (downloaded when the video renders)
            bg_music_url: document.getElementById('bg-music-url')?.value || '',
            bg_music_title: document.getElementById('bg-music-title')?.value || '',
            bg_music_volume: parseFloat(document.getElementById('bg-music-volume')?.value) || 0.15
        };
        // Scenes already split (JSON): the local engine uses them as they are
        if (preSplitScenes && preSplitScenes.length) payload.pre_split_scenes = preSplitScenes;

        // Website caption presets (fonts/colors) so the local renderer matches the chosen style
        const presets = (window.Dashboard && Array.isArray(window.Dashboard.captionPresets)) ? window.Dashboard.captionPresets : [];
        const pickStyle = (p) => ({
            name: p.name, font_family: p.font_family, font_size: p.font_size, font_weight: p.font_weight,
            font_color: p.font_color, stroke_color: p.stroke_color, stroke_width: p.stroke_width, shadow_blur: p.shadow_blur,
            highlight_color: p.highlight_color, highlight_stroke: p.highlight_stroke, position: p.position, uppercase: p.uppercase,
            animation: p.animation, shadow_color: p.shadow_color, border_style: p.border_style, back_color: p.back_color,
            back_alpha: p.back_alpha, box_color: p.box_color
        });
        payload.caption_presets = presets.map(pickStyle);
        payload.caption_preset = payload.caption_presets.find(p => p.name === payload.caption_template) || null;

        // Presenter avatar (own video, an admin clip downloaded once, or the user's own loop)
        if (window.AvatarPicker) {
            try {
                Object.assign(payload, await window.AvatarPicker.payloadFields());
            } catch (e) {
                Toast.error(e.message);
                return;
            }
        }

        if (!payload.user_script && !payload.topic && !payload.custom_audio_path && !payload.avatar_video_path) {
            Toast.error('Please enter a topic, script, or attach a voiceover audio file.');
            return;
        }

        const trialRun = this.generateGate() === 'ok' && !(window.activeLicense && window.activeLicense.key_code) && this.isTrialUser();

        try {
            // The engine starts the video with this session's token; sessions from
            // older builds only exist in page storage, so hand it over first
            if (Auth.token && window.electronAPI.saveAuth) {
                await window.electronAPI.saveAuth(Auth.token, Auth.user);
            }

            // Runs in the background (prepare + render); progress shows in My Jobs
            const job = await window.electronAPI.enqueueJob(payload);
            if (job && job.id) this.knownStatus[job.id] = job.status;
            if (trialRun && job && job.id) {
                // The free video is used from the moment it is queued
                this.setTrialJobId(job.id);
                window.trialVideosRemaining = 0;
                if (window.Dashboard && typeof window.Dashboard.updateUserUI === 'function') window.Dashboard.updateUserUI();
            }
            if (window.Toast) Toast.success('Video added to My Jobs. Voiceover, visuals and captions are being prepared; you can edit before rendering.');
            if (typeof window.showView === 'function') window.showView('jobs');
        } catch (err) {
            console.error('[DesktopAdapter] Could not queue the video:', err);
            Toast.error('We could not start your video. Please try again — if it keeps happening, restart VidPulse Studio.');
        }
    },

    // ------------------------------------------------------------------
    // Local jobs: "My Jobs" (queued/running/failed) and "My Videos" (completed)
    // ------------------------------------------------------------------

    jobs: [],
    knownStatus: {},
    creditsSynced: {},

    STAGE_LABELS: {
        queued: 'Waiting in queue',
        resume: 'Resuming',
        planning: 'AI planning scenes & visuals',
        segmentation: 'Splitting script into scenes',
        authorizing: 'Checking your license',
        voice_synthesis: 'Generating voiceover',
        transcription: 'Transcribing voiceover',
        searching_assets: 'Finding matching footage',
        downloading_assets: 'Downloading footage',
        generating_subtitles: 'Preparing captions',
        ready_for_editor: 'Storyboard ready',
        ready: 'Ready to edit',
        encoding_scenes: 'Rendering scenes',
        concatenating: 'Joining scenes',
        caption_sync: 'Syncing captions to voice',
        burn_subtitles: 'Burning captions & mastering',
        finished: 'Finishing',
        completed: 'Completed'
    },

    hookLocalJobs() {
        if (!window.electronAPI.listJobs || !window.Dashboard) return;

        // Replace the server-backed views with the local job queue
        window.Dashboard.loadJobs = () => this.renderJobsView();
        window.Dashboard.loadHistory = () => this.renderVideosView();
        window.Dashboard.clearCompletedVideos = () => this.clearCompletedVideos();
        if (window.VideoLibrary) {
            // My Videos live on this PC: folder names in local storage, names/folders on the jobs
            const readFolders = () => { try { return JSON.parse(localStorage.getItem('vp_desktop_folders') || '[]'); } catch (e) { return []; } };
            const writeFolders = (list) => { try { localStorage.setItem('vp_desktop_folders', JSON.stringify(list)); } catch (e) {} };
            window.VideoLibrary.backend = {
                listFolders: async () => readFolders().map(f => ({ ...f, video_count: this.jobs.filter(j => j.status === 'completed' && j.folderId === f.id).length })),
                createFolder: async (name) => { const f = { id: 'f' + Date.now().toString(36), name }; writeFolders([...readFolders(), f]); return f; },
                renameFolder: async (id, name) => writeFolders(readFolders().map(f => f.id === id ? { ...f, name } : f)),
                deleteFolder: async (id) => {
                    writeFolders(readFolders().filter(f => f.id !== id));
                    for (const j of this.jobs.filter(j => j.folderId === id)) await window.electronAPI.updateJob(j.id, { folderId: null });
                },
                renameVideo: async (id, title) => window.electronAPI.updateJob(id, { title }),
                moveVideo: async (id, folderId) => window.electronAPI.updateJob(id, { folderId: folderId || null }),
                titleOf: (id) => (this.findJob(id) || {}).title || '',
                folderOf: (id) => (this.findJob(id) || {}).folderId || '',
                reload: () => this.renderVideosView(),
            };
        }
        window.Dashboard.refreshActiveJobCount = () => this.updateBadge();

        window.electronAPI.onJobsUpdate((jobs) => this.onJobsChanged(jobs));
        window.electronAPI.listJobs().then((jobs) => {
            jobs.forEach(j => { this.knownStatus[j.id] = j.status; });
            this.onJobsChanged(jobs);
        });
    },

    onJobsChanged(jobs) {
        this.jobs = jobs || [];

        for (const job of this.jobs) {
            const before = this.knownStatus[job.id];
            if (before && before !== job.status && window.Toast) {
                if (job.status === 'ready' && before === 'running') Toast.success(`Ready to edit: ${job.title}. Open it in the editor, then render.`);
                if (job.status === 'completed') {
                    Toast.success(`Video rendered: ${job.title}`);
                    if (window.isTrialMode) {
                        window.isTrialMode = false;
                        window.trialConsumed = true;
                        window.trialVideosRemaining = 0;
                        // Local-only build: record the consumed trial on this PC, never POST to a server
                        try { localStorage.setItem('vidpulse_local_trial_consumed', '1'); } catch (e) {}
                        // Wipe trial auth so trial virtual user cannot generate any more videos
                        Auth.clearSession({ keepLicense: true });
                        if (window.electronAPI && window.electronAPI.clearAuth) {
                            window.electronAPI.clearAuth().catch(() => {});
                        }
                        setTimeout(() => {
                            this.showTrialEnded();
                        }, 1200);
                        if (window.Dashboard && window.Dashboard.updateUserUI) {
                            window.Dashboard.updateUserUI();
                        }
                    }
                }
                if (job.status === 'failed' && this.isLicenseError(job.error)) {
                    console.warn('[DesktopAdapter] Video needs a license:', job.id, job.error || '');
                    this.showLicenseRequired(job.error);
                } else if (job.status === 'failed') {
                    console.warn('[DesktopAdapter] Video failed:', job.id, job.error || '');
                    Toast.error(`"${window.escapeHtml ? escapeHtml(job.title || 'Your video') : (job.title || 'Your video')}" could not be finished. Open My Jobs to see what happened and retry.`);
                }
                if (job.status === 'paused' && job.needs_flow_cookies) {
                    Toast.warn('Shared Google Flow limit reached. Please connect your cookies to continue.');
                    if (window.AiImages && AiImages.openModalForResume) {
                        AiImages.openModalForResume(job.id);
                    }
                }
            }
            this.knownStatus[job.id] = job.status;

            // The job was authorized by the server: refresh the account (license status) once
            if (job.desktopJobId && !this.creditsSynced[job.id] && window.Auth && Auth.sync) {
                this.creditsSynced[job.id] = true;
                Auth.sync().then(() => window.Dashboard && Dashboard.updateUserUI && Dashboard.updateUserUI()).catch(() => {});
            }
        }

        // The trial video failed or was removed before it finished: the free video is available again
        const trialId = this.trialJobId();
        if (trialId && this.findJob(trialId)) this._trialJobSeen = true;
        if (trialId && this._trialJobSeen && !this.activeTrialJob() && window.isTrialMode && !window.trialConsumed) {
            this.setTrialJobId(null);
            window.trialVideosRemaining = 1;
        }

        this.updateBadge();
        const visible = (id) => { const el = document.getElementById(id); return el && el.style.display !== 'none'; };
        if (visible('view-jobs')) this.renderJobsView();
        if (visible('view-history')) this.renderVideosView();
    },

    updateBadge() {
        // Working jobs plus storyboards waiting to be edited & rendered
        const active = this.jobs.filter(j => ['queued', 'running', 'ready', 'paused'].includes(j.status)).length;
        const badge = document.getElementById('jobs-badge');
        if (badge) {
            badge.textContent = active;
            badge.style.display = active > 0 ? 'inline-flex' : 'none';
        }
    },

    // ------------------------------------------------------------------
    // GPU / CPU status display. The label rule is kept identical to the
    // main-process hardwarePolicy helper (GPU off wins; otherwise "GPU on"
    // only when a hardware encoder works, else "GPU unavailable"). The
    // renderer cannot require that main-process module, so only this tiny
    // derivation is repeated here; no new IPC channel is involved.
    // ------------------------------------------------------------------
    GPU_ENCODERS: ['h264_nvenc', 'h264_amf', 'h264_qsv'],
    _gpuEncoders: null,        // null until get-system-info resolves
    _gpuEnabledGlobal: true,   // global videoSettings.gpuEnabled (default true)
    _gpuStatusRequested: false,

    gpuStatus(gpuEnabled) {
        const enabled = (gpuEnabled === undefined || gpuEnabled === null)
            ? this._gpuEnabledGlobal : Boolean(gpuEnabled);
        if (!enabled) return { label: 'GPU off', state: 'off' };
        // Before the info call returns, assume the default "on" state; it is
        // corrected as soon as loadGpuStatus() resolves (local IPC, no polling).
        if (this._gpuEncoders === null) return { label: 'GPU on', state: 'on' };
        const hasGpu = this._gpuEncoders.some(e => this.GPU_ENCODERS.includes(e));
        return hasGpu ? { label: 'GPU on', state: 'on' } : { label: 'GPU unavailable', state: 'unavailable' };
    },

    /** One-shot read of the two existing bridges; never starts a timer. */
    async loadGpuStatus() {
        const api = window.electronAPI || {};
        let info = null;
        let settings = null;
        try {
            if (typeof api.getSystemInfo === 'function') info = await api.getSystemInfo();
        } catch (e) { info = null; }
        try {
            if (typeof api.videoSettingsGet === 'function') {
                const res = await api.videoSettingsGet();
                if (res && res.ok !== false) settings = res.settings || null;
            }
        } catch (e) { settings = null; }
        if (info && Array.isArray(info.availableEncoders)) this._gpuEncoders = info.availableEncoders;
        if (settings && typeof settings.gpuEnabled === 'boolean') this._gpuEnabledGlobal = settings.gpuEnabled;
        this.renderGpuPill();
        const jobsView = document.getElementById('view-jobs');
        if (jobsView && jobsView.style.display !== 'none') this.renderJobsView();
    },

    ensureGpuStatus() {
        if (this._gpuStatusRequested || !window.isDesktopApp) return;
        this._gpuStatusRequested = true;
        this.loadGpuStatus();
    },

    /** Refresh when global video settings are saved (the GPU switch lives there). */
    hookGpuStatus() {
        this.ensureGpuStatus();
        const ui = window.VideoSettingsUI;
        if (ui && typeof ui.save === 'function' && !ui.__vpGpuHooked) {
            const original = ui.save.bind(ui);
            ui.save = async (...args) => {
                const result = await original(...args);
                if (!result || result.ok !== false) this.loadGpuStatus();
                return result;
            };
            ui.__vpGpuHooked = true;
        }
    },

    renderGpuPill() {
        const pill = document.getElementById('gpu-status-pill');
        if (!pill) return;
        const status = this.gpuStatus();
        // Keep any icon/nodes added around the label by the top-bar markup.
        let label = pill.querySelector('.vp-gpu-label');
        if (!label) {
            pill.textContent = '';
            label = document.createElement('span');
            label.className = 'vp-gpu-label';
            pill.appendChild(label);
        }
        label.textContent = status.label;
        pill.dataset.gpu = status.state;
        pill.setAttribute('aria-label', status.label);
    },

    renderJobsView() {
        this.ensureGpuStatus();
        const grid = document.getElementById('jobs-grid');
        const empty = document.getElementById('jobs-empty');
        if (!grid) return;
        const jobs = this.jobs.filter(j => j.status !== 'completed');
        if (empty) empty.classList.toggle('hidden', jobs.length > 0);
        grid.innerHTML = jobs.map(j => this.jobCard(j)).join('');
        if (window.lucide) window.lucide.createIcons();
    },

    renderVideosView() {
        const grid = document.getElementById('history-grid');
        const empty = document.getElementById('history-empty');
        const pager = document.getElementById('history-pagination');
        if (!grid) return;
        if (pager) pager.innerHTML = '';

        const query = (document.getElementById('history-search-input')?.value || '').trim().toLowerCase();
        const folder = window.VideoLibrary ? window.VideoLibrary.active : '';
        const inFolder = (j) => !folder || (folder === 'none' ? !j.folderId : j.folderId === folder);
        const videos = this.jobs.filter(j => j.status === 'completed' && inFolder(j) && (!query || j.title.toLowerCase().includes(query)));
        const clearBtn = document.getElementById('history-clear-completed');
        if (clearBtn) {
            const totalCompleted = this.jobs.filter(j => j.status === 'completed').length;
            clearBtn.disabled = totalCompleted === 0;
            clearBtn.title = totalCompleted
                ? `Remove ${totalCompleted} completed video${totalCompleted === 1 ? '' : 's'} from My Videos (rendered files stay on this PC)`
                : 'No completed videos to clear';
        }
        if (window.VideoLibrary) window.VideoLibrary.refreshFolders();
        if (empty) empty.classList.toggle('hidden', videos.length > 0);
        grid.innerHTML = videos.map(j => this.videoCard(j)).join('');
        if (window.lucide) window.lucide.createIcons();
    },

    formatWhen(iso) {
        const d = new Date(iso);
        return isNaN(d) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    },

    jobCard(j) {
        const esc = window.escapeHtml;
        const id = esc(j.id);
        const failed = j.status === 'failed';
        const ready = j.status === 'ready';
        const paused = j.status === 'paused';
        const working = j.status === 'queued' || j.status === 'running';
        const rendering = j.task === 'render' && working;
        const stopping = j.status === 'running' && /^(Pausing|Cancelling)/.test(j.message || '');
        const stage = failed ? 'Failed' : ready ? 'Ready to edit' : paused ? 'Paused' : (rendering && j.status === 'queued' ? 'Waiting to render' : (this.STAGE_LABELS[j.stage] || 'Working'));
        const badge = failed ? ['status-failed', 'failed'] : ready ? ['status-completed', 'ready'] : paused ? ['status-pending', 'paused'] : [j.status === 'queued' ? 'status-pending' : 'status-rendering', rendering ? 'rendering' : j.status];
        const thumb = j.thumbnailPath ? this.fileUrl(j.thumbnailPath) : '';
        const icon = failed ? '<i data-lucide="alert-triangle" style="width:30px; height:30px; color:#F87171;"></i>'
            : ready ? '<i data-lucide="clapperboard" style="width:30px; height:30px; color:var(--primary);"></i>'
            : paused ? '<i data-lucide="pause-circle" style="width:30px; height:30px; color:#FBBF24;"></i>'
            : '<div class="spinner" style="width:30px; height:30px; border-width:3px; border-top-color:var(--primary);"></div>';
        const note = failed ? (j.error || 'Unknown error') : (j.message || '');
        const quality = j.videoSettings ? `${j.videoSettings.resolution} · ${j.videoSettings.fps} fps · ${j.videoSettings.kbps} kbps` : '';
        // Older jobs have no stored gpuEnabled: fall back to the global setting.
        const gpu = this.gpuStatus(j.videoSettings ? j.videoSettings.gpuEnabled : undefined);

        let actions = `<button class="btn btn-secondary btn-sm" title="View logs" onclick="DesktopAdapter.showLogs('${id}')"><i data-lucide="terminal" class="icon-xs"></i>${working ? ' View Logs' : ''}</button>`;
        if (ready) {
            // One row: Open Editor + Render, YouTube details, and everything else in the "more" menu
            actions = `<button class="btn btn-primary btn-sm" style="flex:1 1 0; min-width:0; justify-content:center; white-space:nowrap;" onclick="DesktopAdapter.openInEditor('${id}')"><i data-lucide="edit-3" class="icon-xs"></i> Editor</button>
                <button class="btn btn-secondary btn-sm" style="flex:1 1 0; min-width:0; justify-content:center; white-space:nowrap;" title="Render as prepared, without editing" onclick="DesktopAdapter.renderNow('${id}')"><i data-lucide="film" class="icon-xs"></i> Render</button>
                ${this.youtubeButton(j)}
                ${this.moreButton(j.id, 'ready')}`;
        } else if (failed) {
            actions = `${j.projectPath ? '' : `<button class="btn btn-primary btn-sm" style="flex:1; justify-content:center;" onclick="DesktopAdapter.retryJob('${id}')"><i data-lucide="rotate-ccw" class="icon-xs"></i> Retry</button>`}
                ${j.projectPath ? `<button class="btn btn-secondary btn-sm" style="flex:1; justify-content:center;" onclick="DesktopAdapter.openInEditor('${id}')"><i data-lucide="edit-3" class="icon-xs"></i> Open Editor</button>` : ''}
                ${actions}
                <button class="btn btn-danger btn-sm" title="Remove" onclick="DesktopAdapter.removeJob('${id}')"><i data-lucide="trash-2" class="icon-xs"></i></button>
                ${this.moreButton(j.id, 'ready')}`;
        } else if (paused) {
            if (j.needs_flow_cookies) {
                actions = `<button class="btn btn-primary btn-sm" style="flex:1 1 100%; justify-content:center; background:#BEFF00; color:#0B0E17; font-weight:700;" onclick="AiImages.openModalForResume('${id}')"><i data-lucide="key" class="icon-xs"></i> Add Cookies & Resume</button>
                    <button class="btn btn-secondary btn-sm" title="View logs" onclick="DesktopAdapter.showLogs('${id}')"><i data-lucide="terminal" class="icon-xs"></i></button>
                    <button class="btn btn-danger btn-sm" title="Cancel this video" onclick="DesktopAdapter.cancelJob('${id}')"><i data-lucide="x" class="icon-xs"></i> Cancel</button>
                    ${this.moreButton(j.id, 'ready')}`;
            } else {
                actions = `<button class="btn btn-primary btn-sm" style="flex:1; justify-content:center;" onclick="DesktopAdapter.resumeJob('${id}')"><i data-lucide="play" class="icon-xs"></i> Resume</button>
                    <button class="btn btn-secondary btn-sm" title="View logs" onclick="DesktopAdapter.showLogs('${id}')"><i data-lucide="terminal" class="icon-xs"></i></button>
                    <button class="btn btn-danger btn-sm" title="Cancel this video" onclick="DesktopAdapter.cancelJob('${id}')"><i data-lucide="x" class="icon-xs"></i> Cancel</button>
                    ${this.moreButton(j.id, 'ready')}`;
            }
        } else {
            // Running or waiting: pause (keeps progress) or cancel; a render can only be stopped
            actions = `<button class="btn btn-secondary btn-sm" style="flex:1; justify-content:center;" ${stopping ? 'disabled' : ''} onclick="DesktopAdapter.pauseJob('${id}')"><i data-lucide="${rendering ? 'square' : 'pause'}" class="icon-xs"></i> ${rendering ? 'Stop' : 'Pause'}</button>
                <button class="btn btn-secondary btn-sm" title="View logs" onclick="DesktopAdapter.showLogs('${id}')"><i data-lucide="terminal" class="icon-xs"></i></button>
                ${rendering ? '' : `<button class="btn btn-danger btn-sm" title="Cancel this video" ${stopping ? 'disabled' : ''} onclick="DesktopAdapter.cancelJob('${id}')"><i data-lucide="x" class="icon-xs"></i> Cancel</button>`}
                ${this.moreButton(j.id, 'ready')}`;
        }

        return `
        <div class="video-card job-card-active">
            <div class="video-thumb" style="height:150px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; background:linear-gradient(135deg, #0E1118 0%, #06070B 100%); position:relative; overflow:hidden;">
                ${thumb ? `<img src="${esc(thumb)}" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0.28;" alt="">` : ''}
                <span class="video-status-badge ${badge[0]}">${esc(badge[1])}</span>
                <div style="position:relative; display:flex; flex-direction:column; align-items:center; gap:8px;">
                    ${icon}
                    <div style="font-size:0.75rem; font-weight:700; color:#F1F5F9;">${esc(stage)}</div>
                    ${working ? `<div style="font-size:0.7rem; font-family:var(--font-mono); color:var(--primary); font-weight:700;">${j.percent || 0}%</div>` : ''}
                </div>
            </div>
            <div class="video-info">
                <div class="video-title truncate" title="${esc(j.title)}">${esc(j.title)}</div>
                <div class="video-meta"><span>${esc(this.formatWhen(j.createdAt))}</span><span>${esc(j.aspectRatio || '16:9')}${j.sceneCount ? ` · ${j.sceneCount} scenes` : ''}${quality ? ` · ${esc(quality)}` : ''}</span><span class="vp-job-gpu" data-gpu="${gpu.state}">${esc(gpu.label)}</span></div>
                <div style="font-size:0.72rem; color:${failed ? '#F87171' : 'var(--text-secondary)'}; margin-top:6px; min-height:2.2em; overflow:hidden;">${esc(note)}</div>
                ${working ? `<div class="progress-bar-wrapper" style="margin-top:0.5rem; height:6px;"><div class="progress-bar-fill" style="width:${j.percent || 0}%; transition:width 0.4s ease;"></div></div>` : ''}
                <div class="video-actions" style="margin-top:0.75rem; display:flex; flex-wrap:${ready ? 'nowrap' : 'wrap'}; gap:6px;">${actions}</div>
            </div>
        </div>`;
    },

    /** Multi-language dubbing: pick languages; each becomes a new translated + re-voiced video */
    dubPicker(id) {
        const langs = [['en', 'English'], ['de', 'German'], ['es', 'Spanish'], ['it', 'Italian'], ['fr', 'French'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['pl', 'Polish'], ['tr', 'Turkish'], ['ru', 'Russian'], ['ar', 'Arabic'], ['ur', 'Urdu'], ['hi', 'Hindi'], ['bn', 'Bengali'], ['id', 'Indonesian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']];
        document.getElementById('vp-dub-modal')?.remove();
        const m = document.createElement('div');
        m.id = 'vp-dub-modal';
        m.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px;';
        const options = langs.map(([c, n]) => `<label style="display:flex;gap:6px;align-items:center;font-size:.82rem;padding:7px 9px;border:1px solid rgba(255,255,255,.1);border-radius:8px;cursor:pointer;"><input type="checkbox" value="${c}">${n}</label>`).join('');
        m.innerHTML = `<div style="background:var(--bg-card,#14161c);border:1px solid rgba(255,255,255,.1);border-radius:14px;max-width:520px;width:100%;padding:20px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;"><b style="font-size:1rem;">Dub this video</b><button class="btn btn-secondary btn-sm" data-close>✕</button></div>
            <p style="font-size:.8rem;color:var(--text-muted,#A3A8B1);margin:0 0 12px;">Pick one or more languages. Each one becomes a new video with translated narration, a native voice and matching captions. Visuals stay the same.</p>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:6px;max-height:260px;overflow:auto;">${options}</div>
            <button class="btn btn-primary" data-go style="width:100%;justify-content:center;margin-top:14px;"><i data-lucide="languages" class="icon-xs"></i> Start dubbing</button>
        </div>`;
        document.body.appendChild(m);
        if (window.lucide) lucide.createIcons();
        m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); });
        m.querySelector('[data-go]').addEventListener('click', async () => {
            const picked = [...m.querySelectorAll('input:checked')].map(i => i.value);
            if (!picked.length) { if (window.Toast) Toast.error('Pick at least one language.'); return; }
            m.remove();
            for (const lang of picked) {
                const res = await window.electronAPI.dubVideo(id, lang);
                if (!res || !res.ok) { if (window.Toast) Toast.error('Dub failed: ' + ((res && res.message) || 'unknown error')); return; }
            }
            if (window.Toast) Toast.success(`Dubbing started for ${picked.length} language(s). Follow it in My Jobs.`);
        });
    },

    async retryVoice(id) {
        if (Auth.token && window.electronAPI.saveAuth) await window.electronAPI.saveAuth(Auth.token, Auth.user);
        const res = await window.electronAPI.retryVoice({ id });
        if (!window.Toast) return;
        if (!res || !res.ok) Toast.error('Could not make the voice: ' + ((res && res.message) || 'unknown error'));
        else if (res.failed) Toast.error(`${res.fixed} fixed, ${res.failed} still without a voice. Try again in a minute.`);
        else Toast.success(`Voice ready for ${res.fixed} scene(s).`);
    },

    async pauseJob(id) {
        await window.electronAPI.pauseJob(id);
    },

    async resumeJob(id) {
        if (Auth.token && window.electronAPI.saveAuth) await window.electronAPI.saveAuth(Auth.token, Auth.user);
        await window.electronAPI.resumeJob(id);
    },

    async cancelJob(id) {
        const job = this.findJob(id);
        const name = job ? job.title : 'this video';
        const percent = Math.round((job && job.percent) || 0);
        const isReady = job && ['ready', 'completed'].includes(job.status);
        const title = 'Cancel this video?';
        const text = `"${name}" is ${isReady ? 'already prepared' : `${percent}% done`}. If you cancel now it is stopped and removed from the list.`;
        const ok = window.VideoLibrary && window.VideoLibrary.confirmBox
            ? await window.VideoLibrary.confirmBox(text, { title, warning: null, yes: 'Cancel video', no: 'Keep making it' })
            : window.confirm(text);
        if (!ok) return;
        await window.electronAPI.cancelJob(id);
        if (window.Toast) Toast.info('Video cancelled.');
        if (window.Auth && typeof Auth.sync === 'function') setTimeout(() => Auth.sync().then(() => window.Dashboard && Dashboard.updateUserUI && Dashboard.updateUserUI()).catch(() => {}), 2500);
    },

    async retryJob(id) {
        if (Auth.token && window.electronAPI.saveAuth) await window.electronAPI.saveAuth(Auth.token, Auth.user);
        await window.electronAPI.retryJob(id);
    },

    async renderNow(id) {
        if (window.Toast) Toast.success('Rendering in the background. It will appear in My Videos when done.');
        const res = await window.electronAPI.renderJob(id);
        if (res && !res.success && window.Toast) Toast.error('Render failed: ' + res.error);
    },

    videoCard(j) {
        const esc = window.escapeHtml;
        const thumb = j.thumbnailPath ? this.fileUrl(j.thumbnailPath) : '';
        const secs = Math.round(j.duration || 0);
        const length = secs ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : '';
        const quality = j.videoSettings ? `${j.videoSettings.resolution} · ${j.videoSettings.fps} fps · ${j.videoSettings.kbps} kbps` : '';
        return `
        <div class="video-card">
            <div class="video-thumb" style="height:165px; position:relative; cursor:pointer; background:#06070B;" onclick="DesktopAdapter.playVideo('${esc(j.id)}')">
                ${thumb ? `<img src="${esc(thumb)}" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover;" alt="">` : ''}
                <span class="video-status-badge status-completed">completed</span>
                ${length ? `<span style="position:absolute; right:8px; bottom:8px; background:rgba(0,0,0,0.75); color:#fff; font-size:0.7rem; font-family:var(--font-mono); padding:2px 6px; border-radius:4px;">${length}</span>` : ''}
            </div>
            <div class="video-info">
                <div class="vl-title-row"><div class="video-title truncate" title="${esc(j.title)}">${esc(j.title)}</div>${window.VideoLibrary ? window.VideoLibrary.cardTools(j.id) : ''}</div>
                <div class="video-meta"><span>${esc(this.formatWhen(j.updatedAt || j.createdAt))}</span><span>${esc(j.aspectRatio || '16:9')}${quality ? ` · ${esc(quality)}` : ''}</span></div>
                <div class="video-actions" style="margin-top:0.75rem; display:flex; flex-wrap:nowrap; gap:6px;">
                    <button class="btn btn-primary btn-sm" style="flex:1 1 0; min-width:0; justify-content:center;" onclick="DesktopAdapter.playVideo('${esc(j.id)}')"><i data-lucide="play" class="icon-xs"></i> Play</button>
                    ${this.youtubeButton(j)}
                    ${this.moreButton(j.id, 'video')}
                </div>
            </div>
        </div>`;
    },

    /** "More" (⋯) button: the card's less used actions in a small menu */
    moreButton(id, kind) {
        return `<button class="btn btn-secondary btn-sm" style="flex:0 0 auto;" title="More actions" onclick="event.stopPropagation(); DesktopAdapter.openMore(this, '${window.escapeHtml(id)}', '${kind}')"><i data-lucide="more-horizontal" class="icon-xs"></i></button>`;
    },

    openMore(btn, id, kind) {
        const old = document.getElementById('vp-more-menu');
        const sameBtn = old && old._btn === btn;
        if (old) old.remove();
        if (sameBtn) return;   // second click closes it
        const j = this.findJob(id);
        if (!j) return;
        const items = [];
        if (kind === 'video') {
            items.push(['folder', 'Show in folder', () => this.showInFolder(id)]);
            items.push(['terminal', 'View logs', () => this.showLogs(id)]);
            if (j.projectPath) items.push(['edit-3', 'Edit & re-render', () => this.openInEditor(id)]);
            items.push(['sliders-horizontal', 'Change quality…', () => this.openQuality(id), false]);
            items.push(['trash-2', 'Remove from list', () => this.removeJob(id), true]);
        } else {
            if (j.silentScenes > 0 && !j.voiceRetrying) items.push(['rotate-ccw', `Retry voice (${j.silentScenes} silent)`, () => this.retryVoice(id)]);
            items.push(['terminal', 'View logs', () => this.showLogs(id)]);
            items.push(['sliders-horizontal', 'Change quality…', () => this.openQuality(id), false]);
            items.push(['trash-2', 'Remove from list', () => this.removeJob(id), true]);
        }
        const m = document.createElement('div');
        m.id = 'vp-more-menu';
        m._btn = btn;
        m.style.cssText = 'position:fixed;z-index:100001;min-width:190px;padding:4px;border-radius:10px;background:var(--bg-card,#14161c);border:1px solid rgba(255,255,255,.12);box-shadow:0 10px 30px rgba(0,0,0,.5);';
        m.innerHTML = items.map((it, i) => `<button data-i="${i}" style="display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;border:0;border-radius:7px;background:none;cursor:pointer;font-size:.8rem;text-align:left;color:${it[3] ? '#F87171' : 'inherit'};" onmouseover="this.style.background='rgba(255,255,255,.06)'" onmouseout="this.style.background='none'"><i data-lucide="${it[0]}" class="icon-xs"></i>${window.escapeHtml(it[1])}</button>`).join('');
        document.body.appendChild(m);
        if (window.lucide) lucide.createIcons();
        // Under the button, kept inside the window (above it when there is no room below)
        const r = btn.getBoundingClientRect();
        const mw = m.offsetWidth, mh = m.offsetHeight;
        m.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw)) + 'px';
        m.style.top = (r.bottom + 4 + mh > window.innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4) + 'px';
        const close = () => { m.remove(); document.removeEventListener('click', outside, true); window.removeEventListener('scroll', close, true); };
        const outside = (e) => { if (!m.contains(e.target) && e.target.closest('button') !== btn) close(); };
        setTimeout(() => { document.addEventListener('click', outside, true); window.addEventListener('scroll', close, true); }, 0);
        m.addEventListener('click', (e) => {
            const b = e.target.closest('[data-i]');
            if (!b) return;
            close();
            items[+b.getAttribute('data-i')][2]();
        });
    },

    /** Per-item quality override: resolution, FPS and bitrate for one video or job */
    async openQuality(id) {
        const previous = document.getElementById('vp-quality-modal');
        if (previous) {
            if (typeof previous._closeQuality === 'function') previous._closeQuality();
            else previous.remove();
        }
        const job = this.findJob(id);
        if (!job) {
            if (window.Toast) Toast.error('This video is no longer available.');
            return;
        }
        const token = String(id) + ':' + Date.now() + ':' + Math.random();
        this._qualityToken = token;
        let settings = job.videoSettings;
        if (!settings) {
            try {
                const res = window.electronAPI && typeof window.electronAPI.videoSettingsGet === 'function'
                    ? await window.electronAPI.videoSettingsGet() : null;
                if (res && res.ok && res.settings) settings = res.settings;
            } catch (e) {
                // The local fallback below keeps the modal usable without IPC
            }
        }
        if (this._qualityToken !== token) return;   // a newer modal request won
        settings = settings || { resolution: '1080p', fps: 30, kbps: 6000 };
        const esc = window.escapeHtml;
        const resolutions = ['1080p', '720p', '480p'];
        const fpsList = [30, 29.97, 24, 23.976, 23];
        const currentResolution = resolutions.includes(settings.resolution) ? settings.resolution : resolutions[0];
        const currentFps = fpsList.map(String).includes(String(settings.fps)) ? String(settings.fps) : '30';
        const currentKbps = Number.isInteger(Number(settings.kbps)) ? Number(settings.kbps) : 6000;
        const safeKbps = Math.min(10000, Math.max(200, currentKbps));
        const resolutionOptions = resolutions.map(r => `<option value="${esc(r)}"${r === currentResolution ? ' selected' : ''}>${esc(r)}</option>`).join('');
        const fpsOptions = fpsList.map(f => `<option value="${esc(String(f))}"${String(f) === currentFps ? ' selected' : ''}>${esc(String(f))} fps</option>`).join('');
        const m = document.createElement('div');
        m.id = 'vp-quality-modal';
        m.className = 'vp-quality-modal';
        m.style.cssText = 'position:fixed;inset:0;z-index:100002;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:16px;';
        m.innerHTML = `<div class="vp-quality-card" style="background:var(--bg-card,#14161c);border:1px solid rgba(255,255,255,.1);border-radius:14px;width:100%;max-width:460px;max-height:calc(100vh - 32px);overflow:auto;padding:20px;box-sizing:border-box;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <b style="font-size:1rem;">Change quality</b>
                <button type="button" class="btn btn-secondary btn-sm" data-close title="Close"><i data-lucide="x" class="icon-xs"></i></button>
            </div>
            <p style="font-size:.8rem;color:var(--text-muted,#A3A8B1);margin:6px 0 14px;">For “${esc(job.title || 'this video')}” only. Changes are saved with this video.</p>
            <div class="vp-quality-field" style="margin-top:10px;">
                <label for="vp-quality-resolution" style="display:block;font-size:.78rem;font-weight:600;margin-bottom:4px;">Resolution</label>
                <select id="vp-quality-resolution" data-field="resolution" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(0,0,0,.25);color:inherit;font:inherit;">${resolutionOptions}</select>
            </div>
            <div class="vp-quality-field" style="margin-top:10px;">
                <label for="vp-quality-fps" style="display:block;font-size:.78rem;font-weight:600;margin-bottom:4px;">Frame rate</label>
                <select id="vp-quality-fps" data-field="fps" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(0,0,0,.25);color:inherit;font:inherit;">${fpsOptions}</select>
            </div>
            <div class="vp-quality-field" style="margin-top:10px;">
                <label for="vp-quality-kbps" style="display:block;font-size:.78rem;font-weight:600;margin-bottom:4px;">Bitrate (kbps)</label>
                <input id="vp-quality-kbps" data-field="kbps" type="number" min="200" max="10000" step="1" value="${esc(String(safeKbps))}" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(0,0,0,.25);color:inherit;font:inherit;">
            </div>
            <div class="vp-quality-error" style="display:none;color:#F87171;font-size:.78rem;margin-top:10px;"></div>
            <div class="vp-quality-actions" style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
                <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                <button type="button" class="btn btn-primary" data-save><i data-lucide="check" class="icon-xs"></i> Save quality</button>
            </div>
        </div>`;
        document.body.appendChild(m);
        if (window.lucide) lucide.createIcons();
        const errorEl = m.querySelector('.vp-quality-error');
        const showError = (message) => { errorEl.textContent = String(message || 'Could not change quality.'); errorEl.style.display = 'block'; };
        const clearError = () => { errorEl.textContent = ''; errorEl.style.display = 'none'; };
        const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
        const onDocClick = (e) => { if (!m.contains(e.target)) close(); };
        const close = () => {
            if (!document.body.contains(m)) return;
            m.remove();
            document.removeEventListener('keydown', onKey, true);
            document.removeEventListener('click', onDocClick, true);
        };
        m._closeQuality = close;
        document.addEventListener('keydown', onKey, true);
        setTimeout(() => { if (document.body.contains(m)) document.addEventListener('click', onDocClick, true); }, 0);
        m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) close(); });
        m.querySelector('[data-save]').addEventListener('click', async () => {
            clearError();
            const resolution = m.querySelector('[data-field="resolution"]').value;
            const fpsRaw = m.querySelector('[data-field="fps"]').value;
            const kbpsRaw = m.querySelector('[data-field="kbps"]').value.trim();
            if (!resolutions.includes(resolution)) { showError('Resolution must be 1080p, 720p or 480p.'); return; }
            const fps = fpsList.find(f => String(f) === fpsRaw);
            if (fps === undefined) { showError('Frame rate must be 30, 29.97, 24, 23.976 or 23 fps.'); return; }
            if (!/^\d+$/.test(kbpsRaw)) { showError('Bitrate must be a whole number between 200 and 10000 kbps.'); return; }
            const kbps = Number(kbpsRaw);
            if (!Number.isInteger(kbps) || kbps < 200 || kbps > 10000) { showError('Bitrate must be a whole number between 200 and 10000 kbps.'); return; }
            const chosen = { resolution: resolution, fps: fps, kbps: kbps };
            let res;
            try {
                res = window.electronAPI && typeof window.electronAPI.applyJobSettings === 'function'
                    ? await window.electronAPI.applyJobSettings(id, chosen) : null;
            } catch (e) {
                showError('Could not change quality: ' + ((e && e.message) || 'unknown error'));
                return;
            }
            if (!res || res.ok === false) {
                showError((res && res.error) || 'Could not change quality.');
                return;
            }
            const applied = (res.job && res.job.videoSettings) ? res.job.videoSettings : chosen;
            const local = this.findJob(id);
            if (local) local.videoSettings = applied;
            const refresh = () => {
                const current = this.findJob(id) || local;
                if (current) current.videoSettings = applied;
                if (current && current.status === 'completed') this.renderVideosView();
                else this.renderJobsView();
            };
            close();
            refresh();
            if (window.Toast) Toast.success(res.reRenderStarted
                ? 'Quality updated. Rendering again with the new settings.'
                : 'Quality updated. It will apply the next time this video renders.');
            if (window.electronAPI && typeof window.electronAPI.listJobs === 'function') {
                window.electronAPI.listJobs().then((jobs) => { this.onJobsChanged(jobs || []); refresh(); }).catch(() => {});
            }
        });
    },

    /** "YouTube details" button; only for videos that have AI-written details */
    youtubeButton(j) {
        if (!j || !j.youtube || !j.youtube.title) return '';
        return `<button class="btn btn-secondary btn-sm" style="flex:0 0 auto;" title="YouTube details: title, description, tags, thumbnail" onclick="DesktopAdapter.youtubeDetails('${window.escapeHtml(j.id)}')"><i data-lucide="youtube" class="icon-xs"></i></button>`;
    },

    /** Modal with the thumbnail, title, description and tags, each with its own Copy button */
    youtubeDetails(id) {
        const job = this.findJob(id);
        const yt = job && job.youtube;
        if (!yt) return;
        const esc = window.escapeHtml;
        const tags = Array.isArray(yt.tags) ? yt.tags.join(', ') : String(yt.tagsText || yt.tags || '');
        const fields = [
            ['Title', String(yt.title || ''), 100, 1],
            ['Description', String(yt.description || ''), 5000, 7],
            ['Tags', tags, 500, 3]
        ];
        const thumb = yt.thumbnailPath || job.thumbnailPath || '';
        document.getElementById('vp-yt-modal')?.remove();
        const m = document.createElement('div');
        m.id = 'vp-yt-modal';
        m.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:16px;';
        const box = (f, i) => `<div style="margin-top:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                    <b style="font-size:.82rem;">${f[0]} <span style="font-weight:400;color:${f[1].length > f[2] ? '#F87171' : 'var(--text-muted,#A3A8B1)'};font-size:.72rem;">${f[1].length}/${f[2]}</span></b>
                    <button class="btn btn-secondary btn-sm" data-copy="${i}"><i data-lucide="copy" class="icon-xs"></i> Copy</button>
                </div>
                <textarea readonly rows="${f[3]}" style="width:100%;box-sizing:border-box;resize:vertical;font-size:.8rem;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(0,0,0,.25);color:inherit;font-family:inherit;">${esc(f[1])}</textarea>
            </div>`;
        m.innerHTML = `<div style="background:var(--bg-card,#14161c);border:1px solid rgba(255,255,255,.1);border-radius:14px;max-width:640px;width:100%;max-height:92vh;overflow:auto;padding:20px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <b style="font-size:1rem;display:flex;align-items:center;gap:6px;"><i data-lucide="youtube" class="icon-xs"></i> YouTube details</b>
                <div style="display:flex;gap:6px;"><button class="btn btn-primary btn-sm" data-copy="all"><i data-lucide="copy" class="icon-xs"></i> Copy all</button><button class="btn btn-secondary btn-sm" data-close>✕</button></div>
            </div>
            ${thumb ? `<div style="margin-top:12px;">
                <img src="${esc(this.fileUrl(thumb))}" alt="Thumbnail" style="width:100%;max-height:300px;object-fit:contain;border-radius:10px;background:#000;">
                <div style="display:flex;gap:6px;margin-top:6px;">
                    <button class="btn btn-secondary btn-sm" data-open><i data-lucide="image" class="icon-xs"></i> Open file</button>
                    <button class="btn btn-secondary btn-sm" data-folder><i data-lucide="folder" class="icon-xs"></i> Show in folder</button>
                </div>
            </div>` : ''}
            ${fields.map(box).join('')}
        </div>`;
        document.body.appendChild(m);
        if (window.lucide) lucide.createIcons();
        const copy = async (text, what) => {
            try {
                await navigator.clipboard.writeText(text);
                if (window.Toast) Toast.success(`${what} copied.`);
            } catch (e) {
                if (window.Toast) Toast.error('Could not copy to the clipboard.');
            }
        };
        m.addEventListener('click', (e) => {
            if (e.target === m || e.target.closest('[data-close]')) { m.remove(); return; }
            const c = e.target.closest('[data-copy]');
            if (c) {
                const k = c.getAttribute('data-copy');
                if (k === 'all') copy(fields.map(f => `${f[0]}:\n${f[1]}`).join('\n\n'), 'All details');
                else copy(fields[+k][1], fields[+k][0]);
                return;
            }
            if (e.target.closest('[data-open]') && thumb) window.electronAPI.openFile(thumb);
            if (e.target.closest('[data-folder]') && thumb) window.electronAPI.openFolder(thumb.replace(/[\\/][^\\/]+$/, ''));
        });
    },

    fileUrl(filePath) {
        const encoded = String(filePath).replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/');
        return 'file:///' + encoded.replace(/^([A-Za-z])%3A/, '$1:');
    },

    findJob(id) {
        return this.jobs.find(j => j.id === id);
    },

    playVideo(id) {
        const job = this.findJob(id);
        if (job && job.videoPath) window.electronAPI.openFile(job.videoPath);
    },

    showInFolder(id) {
        const job = this.findJob(id);
        if (job && job.videoPath) window.electronAPI.openFolder(job.videoPath.replace(/[\\/][^\\/]+$/, ''));
    },

    async openInEditor(id) {
        const project = await window.electronAPI.getJobProject(id);
        if (!project) {
            Toast.error('The project files for this video were not found.');
            return;
        }
        localStorage.setItem('current_project', JSON.stringify(project));
        window.location.href = `editor.html?project_id=${encodeURIComponent(project.projectId || id)}`;
    },

    async removeJob(id) {
        await window.electronAPI.removeJob(id);
    },

    /** Clear every completed video from My Videos in one go; rendered files are kept. */
    async clearCompletedVideos() {
        const completed = this.jobs.filter(j => j.status === 'completed');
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
            const removed = await window.electronAPI.removeCompletedJobs();
            const ids = new Set(Array.isArray(removed) && removed.length ? removed : completed.map(j => j.id));
            this.jobs = this.jobs.filter(j => !ids.has(j.id));
            ids.forEach(id => { delete this.knownStatus[id]; });
            this.updateBadge();
            Toast.success(`${ids.size} completed video${ids.size === 1 ? '' : 's'} cleared from My Videos.`);
        } catch (e) {
            Toast.error(e.message || 'Could not clear completed videos.');
        } finally {
            if (btn && btn.dataset.clearOriginal) {
                btn.innerHTML = btn.dataset.clearOriginal;
                delete btn.dataset.clearOriginal;
            }
            if (window.lucide) lucide.createIcons();
            this.renderVideosView();
        }
    },

    /**
     * Log window for one job; refreshes while the job is running
     */
    async showLogs(id) {
        let modal = document.getElementById('desktop-logs-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'desktop-logs-modal';
            modal.style.cssText = 'position:fixed; inset:0; z-index:99999; background:rgba(6,6,8,0.85); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; padding:1.5rem;';
            modal.innerHTML = `
                <div style="width:100%; max-width:860px; max-height:85vh; display:flex; flex-direction:column; background:#0B0E14; border:1px solid var(--border); border-radius:16px; overflow:hidden;">
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:0.9rem 1.2rem; border-bottom:1px solid var(--border);">
                        <div>
                            <div id="desktop-logs-title" style="font-weight:800; color:#fff; font-size:0.95rem;"></div>
                            <div id="desktop-logs-status" style="font-size:0.75rem; color:var(--text-secondary); margin-top:2px;"></div>
                        </div>
                        <button class="btn btn-secondary btn-sm" onclick="DesktopAdapter.closeLogs()"><i data-lucide="x" class="icon-xs"></i> Close</button>
                    </div>
                    <div id="desktop-logs-body" style="flex:1; overflow:auto; padding:0.9rem 1.2rem; font-family:var(--font-mono, monospace); font-size:0.75rem; line-height:1.6; white-space:pre-wrap;"></div>
                </div>`;
            modal.addEventListener('click', (e) => { if (e.target === modal) this.closeLogs(); });
            document.body.appendChild(modal);
        }
        modal.style.display = 'flex';
        this.logsJobId = id;
        await this.refreshLogs(true);
        clearInterval(this.logsTimer);
        this.logsTimer = setInterval(() => this.refreshLogs(false), 1500);
        if (window.lucide) window.lucide.createIcons();
    },

    async refreshLogs(scrollToEnd) {
        const id = this.logsJobId;
        const job = this.findJob(id);
        const body = document.getElementById('desktop-logs-body');
        const modal = document.getElementById('desktop-logs-modal');
        // Log window closed, or the job is gone: stop refreshing
        if (!body || !modal || modal.style.display === 'none') {
            clearInterval(this.logsTimer);
            return;
        }
        if (!job) {
            clearInterval(this.logsTimer);
            const statusEl = document.getElementById('desktop-logs-status');
            if (statusEl) statusEl.textContent = 'This video is no longer in My Jobs.';
            return;
        }
        const esc = window.escapeHtml;
        const colors = { info: '#CBD5E1', warn: '#FBBF24', error: '#F87171' };
        let lines = [];
        try {
            lines = await window.electronAPI.getJobLogs(id);
        } catch (e) {
            lines = [];
        }
        if (!Array.isArray(lines)) lines = [];
        if (this.logsJobId !== id) return;
        const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 20;

        document.getElementById('desktop-logs-title').textContent = job.title;
        document.getElementById('desktop-logs-status').textContent = `${job.status.toUpperCase()} · ${job.percent || 0}% · ${this.STAGE_LABELS[job.stage] || job.stage || ''}`;
        body.innerHTML = lines.length
            ? lines.map(l => `<div style="color:${colors[l.level] || colors.info}"><span style="color:#64748B">${esc(new Date(l.at).toLocaleTimeString())}</span>  ${esc(l.text)}</div>`).join('')
            : '<div style="color:#64748B">No log entries yet.</div>';
        if (scrollToEnd || atBottom) body.scrollTop = body.scrollHeight;
        if (job.status !== 'running' && job.status !== 'queued') clearInterval(this.logsTimer);
    },

    closeLogs() {
        clearInterval(this.logsTimer);
        this.logsJobId = null;
        const modal = document.getElementById('desktop-logs-modal');
        if (modal) modal.style.display = 'none';
    }
};

// Initialize desktop adapter on DOM ready
document.addEventListener('DOMContentLoaded', () => {
    DesktopAdapter.init();
});
