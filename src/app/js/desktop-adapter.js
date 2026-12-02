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
        // Support all audio file pickers on dashboard
        const pickers = ['btn-upload-audio', 'audio-upload-btn', 'btn-select-audio', 'audio-dropzone'];
        pickers.forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.onclick = async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const filePath = await window.electronAPI.selectAudioFile();
                    if (filePath) {
                        window.customAudioFilePath = filePath;
                        if (window.Dashboard) {
                            window.Dashboard.uploadedAudioPath = filePath;
                        }
                        const fileName = filePath.split(/[\\/]/).pop();
                        const labelEl = document.getElementById('audio-file-name') || document.getElementById('custom-audio-filename') || document.getElementById('audio-upload-label');
                        if (labelEl) labelEl.textContent = `Attached: ${fileName}`;
                        if (window.Toast) Toast.success(`Audio attached: ${fileName}`);
                    }
                };
            }
        });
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

    async startLocalVideoGeneration() {
        if (!Auth.isLoggedIn()) {
            if (window.Toast) Toast.warning('Please sign in or activate with a license key.');
            return;
        }

        // Free Trial quota enforcement
        if (window.trialConsumed) {
            const trialModal = document.getElementById('modal-trial-ended');
            if (trialModal) {
                trialModal.style.display = 'flex';
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
            if (window.Toast) Toast.warning('Your 1-video free trial has ended. Please activate a key or sign in.');
            return;
        }

        // AI images picked: the Google Flow account must be connected first
        if (window.AiImages && !(await window.AiImages.readyToGenerate())) return;

        const scriptInput = document.getElementById('script-input') || document.getElementById('script-text');
        const topicInput = document.getElementById('topic-input');
        const audioTranscript = document.getElementById('audio-transcribed-script');
        const voiceSelect = document.getElementById('voice-select');
        const templateSelect = document.getElementById('template-select');
        const animSelect = document.getElementById('animation-select');

        const activeRatioBtn = document.querySelector('.aspect-ratio-selector .ratio-btn.active, .ratio-btn.active');
        const chosenRatio = activeRatioBtn?.dataset?.ratio || '16:9';

        const scriptType = window.Dashboard ? window.Dashboard.scriptType : 'topic';
        const isAudio = scriptType === 'audio';
        const isAvatar = scriptType === 'avatar';   // own avatar video: its voice is the voiceover
        // Your own voiceover needs no script: the app transcribes it. Text left in the hidden script or
        // topic boxes from another mode is not sent with it (it would replace the transcript)
        const userScript = (isAvatar || scriptType === 'topic') ? '' : isAudio
            ? (audioTranscript ? audioTranscript.value.trim() : '')
            : (scriptInput ? scriptInput.value.trim() : '');
        const topic = (!isAudio && !isAvatar && topicInput) ? topicInput.value.trim() : '';
        const customAudio = isAudio ? (window.customAudioFilePath || (window.Dashboard ? window.Dashboard.uploadedAudioPath : null)) : null;

        let calculatedLength = 60;
        if (scriptType === 'topic') {
            const topicMins = parseFloat(document.getElementById('topic-mins-input')?.value || '1');
            calculatedLength = (!isNaN(topicMins) && topicMins > 0) ? Math.round(topicMins * 60) : (parseInt(document.getElementById('length-select')?.value) || 60);
        } else {
            calculatedLength = parseInt(document.getElementById('length-select')?.value) || 60;
        }

        const payload = {
            script_type: scriptType,
            user_script: userScript,
            topic: scriptType === 'topic' ? topic : (topic || (userScript ? userScript.substring(0, 80) + '...' : '')),
            video_length: calculatedLength,
            voice_id: voiceSelect ? voiceSelect.value : 'voice-107',
            aspect_ratio: chosenRatio,
            caption_template: templateSelect ? templateSelect.value : 'mrbeast',
            animation_effect: animSelect ? animSelect.value : 'random',
            ai_motion_enabled: !!document.getElementById('ai-motion-enabled')?.checked,
            caption_animation: document.getElementById('caption-animation-select')?.value || '',
            caption_font: document.getElementById('caption-font-select')?.value || '',
            voice_speed: parseFloat(document.getElementById('voice-speed-select')?.value) || 1,
            voice_providers: (window.Dashboard && window.Dashboard.voiceProviders) || null,
            custom_audio_path: customAudio || null,
            image_source: document.getElementById('image-source-select')?.value || 'web',
            image_duration: parseInt(document.getElementById('image-duration-select')?.value) || 0,
            image_pacing: document.getElementById('image-duration-select')?.value || '0',
            // ROUND 23: both keys were previously dropped by this overriding generate method (BUG-401).
            shot_templates_enabled: document.getElementById('shot-templates-enabled')?.checked === true,
            shot_direction: document.getElementById('shot-templates-enabled')?.checked
                ? (document.getElementById('shot-direction-input')?.value || '').trim() : '',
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

        if (payload.long_form_pacing_enabled) {
            const sources = String(payload.image_source || '').split(',').map(v => v.trim()).filter(Boolean);
            if (sources.length === 1 && sources[0] === 'videos') {
                Toast.error('Add Web images, Stock images or AI images for the part after 25 minutes.');
                return;
            }
        }

        if (!payload.user_script && !payload.topic && !payload.custom_audio_path && !payload.avatar_video_path) {
            Toast.error('Please enter a topic, script, or attach a voiceover audio file.');
            return;
        }

        try {
            // The engine charges credits with this session's token; sessions from
            // older builds only exist in page storage, so hand it over first
            if (Auth.token && window.electronAPI.saveAuth) {
                await window.electronAPI.saveAuth(Auth.token, Auth.user);
            }

            // Runs in the background (prepare + render); progress shows in My Jobs
            const job = await window.electronAPI.enqueueJob(payload);
            this.knownStatus[job.id] = job.status;
            if (window.Toast) Toast.success('Video added to My Jobs. Voiceover, visuals and captions are being prepared; you can edit before rendering.');
            if (typeof window.showView === 'function') window.showView('jobs');
        } catch (err) {
            Toast.error('Could not start the video: ' + err.message);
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
        authorizing: 'Checking credits & plan',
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
                        // Local-only build: record the consumed trial on this PC, never POST to a server
                        try { localStorage.setItem('vidpulse_local_trial_consumed', '1'); } catch (e) {}
                        setTimeout(() => {
                            const trialModal = document.getElementById('modal-trial-ended');
                            if (trialModal) {
                                trialModal.style.display = 'flex';
                                if (typeof lucide !== 'undefined') lucide.createIcons();
                            }
                        }, 1200);
                        if (window.Dashboard && window.Dashboard.updateUserUI) {
                            window.Dashboard.updateUserUI();
                        }
                    }
                }
                if (job.status === 'failed') Toast.error(`Video failed: ${job.error || 'Unknown error'}`);
                if (job.status === 'paused' && job.needs_flow_cookies) {
                    Toast.warn('Shared Google Flow limit reached. Please connect your cookies to continue.');
                    if (window.AiImages && AiImages.openModalForResume) {
                        AiImages.openModalForResume(job.id);
                    }
                }
            }
            this.knownStatus[job.id] = job.status;

            // Credits are deducted once the job is authorized; refresh the balance once
            if (job.desktopJobId && !this.creditsSynced[job.id] && window.Auth && Auth.sync) {
                this.creditsSynced[job.id] = true;
                Auth.sync().then(() => window.Dashboard && Dashboard.updateUserUI && Dashboard.updateUserUI()).catch(() => {});
            }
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

    renderJobsView() {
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

        let actions = `<button class="btn btn-secondary btn-sm" title="View logs" onclick="DesktopAdapter.showLogs('${id}')"><i data-lucide="terminal" class="icon-xs"></i>${working ? ' View Logs' : ''}</button>`;
        if (ready) {
            actions = `<button class="btn btn-primary btn-sm" style="flex:1 1 100%; justify-content:center;" onclick="DesktopAdapter.openInEditor('${id}')"><i data-lucide="edit-3" class="icon-xs"></i> Open Editor</button>
                ${j.silentScenes > 0 ? `<button class="btn btn-secondary btn-sm" style="flex:1 1 100%; justify-content:center; border-color:rgba(251,191,36,0.5); color:#FBBF24;" ${j.voiceRetrying ? 'disabled' : ''} title="Make the missing voice clips again, with the same voice" onclick="DesktopAdapter.retryVoice('${id}')"><i data-lucide="rotate-ccw" class="icon-xs"></i> ${j.voiceRetrying ? 'Making voice...' : `Retry voice (${j.silentScenes} silent)`}</button>` : ''}
                <button class="btn btn-secondary btn-sm" style="flex:1; justify-content:center;" title="Render as prepared, without editing" onclick="DesktopAdapter.renderNow('${id}')"><i data-lucide="film" class="icon-xs"></i> Render</button>
                ${actions}
                <button class="btn btn-danger btn-sm" title="Remove from list (files are kept)" onclick="DesktopAdapter.removeJob('${id}')"><i data-lucide="trash-2" class="icon-xs"></i></button>`;
        } else if (failed) {
            actions = `${j.projectPath ? '' : `<button class="btn btn-primary btn-sm" style="flex:1; justify-content:center;" onclick="DesktopAdapter.retryJob('${id}')"><i data-lucide="rotate-ccw" class="icon-xs"></i> Retry</button>`}
                ${j.projectPath ? `<button class="btn btn-secondary btn-sm" style="flex:1; justify-content:center;" onclick="DesktopAdapter.openInEditor('${id}')"><i data-lucide="edit-3" class="icon-xs"></i> Open Editor</button>` : ''}
                ${actions}
                <button class="btn btn-danger btn-sm" title="Remove" onclick="DesktopAdapter.removeJob('${id}')"><i data-lucide="trash-2" class="icon-xs"></i></button>`;
        } else if (paused) {
            if (j.needs_flow_cookies) {
                actions = `<button class="btn btn-primary btn-sm" style="flex:1 1 100%; justify-content:center; background:#BEFF00; color:#0B0E17; font-weight:700;" onclick="AiImages.openModalForResume('${id}')"><i data-lucide="key" class="icon-xs"></i> Add Cookies & Resume</button>
                    <button class="btn btn-secondary btn-sm" title="View logs" onclick="DesktopAdapter.showLogs('${id}')"><i data-lucide="terminal" class="icon-xs"></i></button>
                    <button class="btn btn-danger btn-sm" title="Cancel this video" onclick="DesktopAdapter.cancelJob('${id}')"><i data-lucide="x" class="icon-xs"></i> Cancel</button>`;
            } else {
                actions = `<button class="btn btn-primary btn-sm" style="flex:1; justify-content:center;" onclick="DesktopAdapter.resumeJob('${id}')"><i data-lucide="play" class="icon-xs"></i> Resume</button>
                    <button class="btn btn-secondary btn-sm" title="View logs" onclick="DesktopAdapter.showLogs('${id}')"><i data-lucide="terminal" class="icon-xs"></i></button>
                    <button class="btn btn-danger btn-sm" title="Cancel this video" onclick="DesktopAdapter.cancelJob('${id}')"><i data-lucide="x" class="icon-xs"></i> Cancel</button>`;
            }
        } else {
            // Running or waiting: pause (keeps progress) or cancel; a render can only be stopped
            actions = `<button class="btn btn-secondary btn-sm" style="flex:1; justify-content:center;" ${stopping ? 'disabled' : ''} onclick="DesktopAdapter.pauseJob('${id}')"><i data-lucide="${rendering ? 'square' : 'pause'}" class="icon-xs"></i> ${rendering ? 'Stop' : 'Pause'}</button>
                <button class="btn btn-secondary btn-sm" title="View logs" onclick="DesktopAdapter.showLogs('${id}')"><i data-lucide="terminal" class="icon-xs"></i></button>
                ${rendering ? '' : `<button class="btn btn-danger btn-sm" title="Cancel this video" ${stopping ? 'disabled' : ''} onclick="DesktopAdapter.cancelJob('${id}')"><i data-lucide="x" class="icon-xs"></i> Cancel</button>`}`;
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
                <div class="video-meta"><span>${esc(this.formatWhen(j.createdAt))}</span><span>${esc(j.aspectRatio || '16:9')}${j.sceneCount ? ` · ${j.sceneCount} scenes` : ''}</span></div>
                <div style="font-size:0.72rem; color:${failed ? '#F87171' : 'var(--text-secondary)'}; margin-top:6px; min-height:2.2em; overflow:hidden;">${esc(note)}</div>
                ${working ? `<div class="progress-bar-wrapper" style="margin-top:0.5rem; height:6px;"><div class="progress-bar-fill" style="width:${j.percent || 0}%; transition:width 0.4s ease;"></div></div>` : ''}
                <div class="video-actions" style="margin-top:0.75rem; display:flex; flex-wrap:wrap; gap:6px;">${actions}</div>
            </div>
        </div>`;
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
        // Same rule as the server: at or below the admin's limit (default 50%) the credits come back
        const limit = Number.isFinite(window.cancelRefundMaxPercent) ? window.cancelRefundMaxPercent : 50;
        const refundsOn = window.refundFailedJobs !== false;
        const percent = Math.round((job && job.percent) || 0);
        const isReady = job && ['ready', 'completed'].includes(job.status);
        const refundable = refundsOn && !isReady && percent <= limit;
        let text, warning = null, title = 'Cancel this video?';
        if (refundable) {
            text = `"${name}" is ${percent}% done. It will be stopped and removed from the list, and its credits will be refunded to your account.`;
        } else {
            title = 'Credits will not be refunded';
            text = `"${name}" is ${isReady ? 'already prepared' : `${percent}% done`}. If you cancel now it is stopped and removed from the list.`;
            warning = !refundsOn
                ? 'Refunds for cancelled videos are turned off for this account, so the credits for this video are not returned.'
                : `Credits are refunded only when a video is cancelled at ${limit}% or less. This one is past ${limit}%: its voiceover and pictures were already made, and that work is paid for, so the credits stay used.`;
        }
        const ok = window.VideoLibrary && window.VideoLibrary.confirmBox
            ? await window.VideoLibrary.confirmBox(text, { title, warning, yes: refundable ? 'Cancel & refund' : 'Cancel anyway', no: 'Keep making it' })
            : window.confirm(`${text}${warning ? '\n\n' + warning : ''}`);
        if (!ok) return;
        await window.electronAPI.cancelJob(id);
        if (window.Toast) Toast.info(refundable ? 'Video cancelled. Your credits are being refunded.' : 'Video cancelled. No credits were refunded.');
        if (refundable && window.Auth && typeof Auth.sync === 'function') setTimeout(() => Auth.sync().then(() => window.Dashboard && Dashboard.updateUserUI && Dashboard.updateUserUI()).catch(() => {}), 2500);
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
        return `
        <div class="video-card">
            <div class="video-thumb" style="height:165px; position:relative; cursor:pointer; background:#06070B;" onclick="DesktopAdapter.playVideo('${esc(j.id)}')">
                ${thumb ? `<img src="${esc(thumb)}" style="position:absolute; inset:0; width:100%; height:100%; object-fit:cover;" alt="">` : ''}
                <span class="video-status-badge status-completed">completed</span>
                ${length ? `<span style="position:absolute; right:8px; bottom:8px; background:rgba(0,0,0,0.75); color:#fff; font-size:0.7rem; font-family:var(--font-mono); padding:2px 6px; border-radius:4px;">${length}</span>` : ''}
            </div>
            <div class="video-info">
                <div class="vl-title-row"><div class="video-title truncate" title="${esc(j.title)}">${esc(j.title)}</div>${window.VideoLibrary ? window.VideoLibrary.cardTools(j.id) : ''}</div>
                <div class="video-meta"><span>${esc(this.formatWhen(j.updatedAt || j.createdAt))}</span><span>${esc(j.aspectRatio || '16:9')}</span></div>
                <div class="video-actions" style="margin-top:0.75rem; display:flex; flex-wrap:wrap; gap:6px;">
                    <button class="btn btn-primary btn-sm" style="flex:1; justify-content:center;" onclick="DesktopAdapter.playVideo('${esc(j.id)}')"><i data-lucide="play" class="icon-xs"></i> Play</button>
                    <button class="btn btn-secondary btn-sm" title="Show in folder" onclick="DesktopAdapter.showInFolder('${esc(j.id)}')"><i data-lucide="folder" class="icon-xs"></i></button>
                    <button class="btn btn-secondary btn-sm" title="View logs" onclick="DesktopAdapter.showLogs('${esc(j.id)}')"><i data-lucide="terminal" class="icon-xs"></i></button>
                    ${j.projectPath ? `<button class="btn btn-secondary btn-sm" title="Edit & re-render" onclick="DesktopAdapter.openInEditor('${esc(j.id)}')"><i data-lucide="edit-3" class="icon-xs"></i></button>` : ''}
                    <button class="btn btn-danger btn-sm" title="Remove from list (file is kept)" onclick="DesktopAdapter.removeJob('${esc(j.id)}')"><i data-lucide="trash-2" class="icon-xs"></i></button>
                </div>
            </div>
        </div>`;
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
        if (!body || !job) return;
        const esc = window.escapeHtml;
        const colors = { info: '#CBD5E1', warn: '#FBBF24', error: '#F87171' };
        const lines = await window.electronAPI.getJobLogs(id);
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
        const modal = document.getElementById('desktop-logs-modal');
        if (modal) modal.style.display = 'none';
    }
};

// Initialize desktop adapter on DOM ready
document.addEventListener('DOMContentLoaded', () => {
    DesktopAdapter.init();
});
