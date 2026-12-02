/**
 * VidPulse AI Desktop - Studio Timeline Editor Controller
 * Handles interactive timeline editing, media previews, caption customization, and local 60FPS render.
 */

const Editor = {
    project: null,
    currentSceneIndex: 0,
    isPlaying: false,
    renderedVideoPath: null,

    async init() {
        console.log('[Editor] Initializing Desktop Studio Editor...');

        // 1. Load project data from localStorage or query params
        const urlParams = new URLSearchParams(window.location.search);
        const projectId = urlParams.get('project_id');

        let rawData = localStorage.getItem('current_project');
        if (rawData) {
            try {
                this.project = JSON.parse(rawData);
            } catch(e) {}
        }

        // Fallback demo project if opened directly
        if (!this.project || !this.project.scenes || this.project.scenes.length === 0) {
            this.project = {
                projectId: projectId || 'demo_project',
                aspectRatio: '16:9',
                captionTemplate: 'mrbeast',
                animationEffect: 'random',
                scenes: [
                    {
                        scene_number: 1,
                        narration: "Welcome to VidPulse AI Studio, the ultimate desktop video engine.",
                        text: "Welcome to VidPulse AI Studio, the ultimate desktop video engine.",
                        duration: 3.5,
                        localAssetPath: null
                    },
                    {
                        scene_number: 2,
                        narration: "Edit every single scene, customize animated subtitles, and render in 60FPS.",
                        text: "Edit every single scene, customize animated subtitles, and render in 60FPS.",
                        duration: 4.0,
                        localAssetPath: null
                    }
                ]
            };
        }

        // Update UI displays
        const titleEl = document.getElementById('project-title-display');
        if (titleEl && this.project.projectId) {
            titleEl.textContent = `Project: ${this.project.projectId}`;
        }

        // ROUND 67: make the preparation/editor stage honest about when templates render.
        const templateNote = document.getElementById('template-render-note');
        if (templateNote) {
            const hasTemplates = this.project.shotTemplatesEnabled === true
                || this.project.retentionTemplatesEnabled === true
                || this.project.templateOverlaysEnabled === true;
            templateNote.style.display = hasTemplates ? 'flex' : 'none';
        }

        this.setAspectRatio(this.project.aspectRatio || '16:9');
        this.renderTimeline();
        this.selectScene(0);

        // Listen for render telemetry
        if (window.electronAPI && window.electronAPI.onRenderProgress) {
            window.electronAPI.onRenderProgress((data) => {
                this.handleRenderProgress(data);
            });
        }

        if (window.lucide) window.lucide.createIcons();
    },

    setAspectRatio(ratio) {
        if (!this.project) return;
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
        if (viewport) {
            viewport.className = `canvas-container ratio-${ratio.replace(':', '-')}`;
        }
    },

    renderTimeline() {
        const track = document.getElementById('timeline-scene-track');
        if (!track || !this.project) return;

        const scenes = this.project.scenes || [];
        const badge = document.getElementById('scene-counter-badge');
        if (badge) badge.textContent = `${scenes.length} Scenes`;

        track.innerHTML = '';
        scenes.forEach((scene, index) => {
            const block = document.createElement('div');
            block.className = `scene-block ${index === this.currentSceneIndex ? 'active' : ''}`;
            const dur = parseFloat(scene.duration || 3.0).toFixed(1);
            const textPreview = scene.narration || scene.text || `Scene ${index + 1}`;
            
            // Calculate proportional width
            const widthPx = Math.max(120, Math.round(dur * 35));
            block.style.width = `${widthPx}px`;

            block.innerHTML = `
                <div style="display:flex; flex-direction:column; justify-content:center; width:100%;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                        <span style="font-size:0.7rem; font-weight:800; color:var(--primary);">#${index + 1}</span>
                        <span style="font-size:0.65rem; color:var(--text-secondary); font-family:var(--font-mono);">${dur}s</span>
                    </div>
                    <span class="scene-block-title">${escapeHtml(textPreview)}</span>
                </div>
            `;
            block.onclick = () => this.selectScene(index);
            track.appendChild(block);
        });
    },

    selectScene(index) {
        if (!this.project || !this.project.scenes[index]) return;
        this.currentSceneIndex = index;
        const scene = this.project.scenes[index];

        // Highlight active block
        document.querySelectorAll('.scene-block').forEach((b, i) => {
            if (i === index) b.classList.add('active');
            else b.classList.remove('active');
        });

        // Update Media Viewport
        const imgEl = document.getElementById('player-media-img');
        const vidEl = document.getElementById('player-media-vid');
        const capEl = document.getElementById('player-caption');

        const assetPath = scene.localAssetPath;
        const isVideo = assetPath && assetPath.toLowerCase().endsWith('.mp4');

        if (assetPath) {
            if (isVideo) {
                vidEl.src = assetPath;
                vidEl.style.display = 'block';
                imgEl.style.display = 'none';
            } else {
                imgEl.src = assetPath;
                imgEl.style.display = 'block';
                vidEl.style.display = 'none';
            }
        } else {
            imgEl.src = 'assets/img/icon-512.png';
            imgEl.style.display = 'block';
            vidEl.style.display = 'none';
        }

        // Subtitle Overlay
        if (capEl) {
            const text = scene.narration || scene.text || '';
            capEl.innerHTML = `<span class="caption-highlight">${escapeHtml(text)}</span>`;
        }

        // Inspector Controls
        const textInput = document.getElementById('edit-scene-text');
        if (textInput) textInput.value = scene.narration || scene.text || '';

        const styleSelect = document.getElementById('edit-caption-style');
        if (styleSelect) styleSelect.value = this.project.captionTemplate || 'mrbeast';

        const motionSelect = document.getElementById('edit-motion-effect');
        if (motionSelect) motionSelect.value = this.project.animationEffect || 'random';
    },

    onTextChange(newText) {
        if (!this.project || !this.project.scenes[this.currentSceneIndex]) return;
        const scene = this.project.scenes[this.currentSceneIndex];
        scene.narration = newText;
        scene.text = newText;

        const capEl = document.getElementById('player-caption');
        if (capEl) capEl.innerHTML = `<span class="caption-highlight">${escapeHtml(newText)}</span>`;

        this.renderTimeline();
        localStorage.setItem('current_project', JSON.stringify(this.project));
    },

    onStyleChange(newStyle) {
        if (!this.project) return;
        this.project.captionTemplate = newStyle;
        localStorage.setItem('current_project', JSON.stringify(this.project));
    },

    onMotionChange(newMotion) {
        if (!this.project) return;
        this.project.animationEffect = newMotion;
        localStorage.setItem('current_project', JSON.stringify(this.project));
    },

    async replaceAsset() {
        if (!window.electronAPI || !window.electronAPI.selectImageFile) return;
        const filePath = await window.electronAPI.selectImageFile();
        if (filePath && this.project && this.project.scenes[this.currentSceneIndex]) {
            this.project.scenes[this.currentSceneIndex].localAssetPath = filePath;
            this.selectScene(this.currentSceneIndex);
            localStorage.setItem('current_project', JSON.stringify(this.project));
        }
    },

    addScene() {
        if (!this.project) return;
        const newNum = (this.project.scenes.length || 0) + 1;
        this.project.scenes.push({
            scene_number: newNum,
            narration: `New scene narration text for scene ${newNum}`,
            text: `New scene narration text for scene ${newNum}`,
            duration: 3.5,
            localAssetPath: null
        });
        this.renderTimeline();
        this.selectScene(this.project.scenes.length - 1);
        localStorage.setItem('current_project', JSON.stringify(this.project));
    },

    prevScene() {
        if (this.currentSceneIndex > 0) {
            this.selectScene(this.currentSceneIndex - 1);
        }
    },

    nextScene() {
        if (this.project && this.currentSceneIndex < this.project.scenes.length - 1) {
            this.selectScene(this.currentSceneIndex + 1);
        }
    },

    togglePlay() {
        const audioEl = document.getElementById('player-audio');
        const playIcon = document.getElementById('play-icon');
        const scene = this.project.scenes[this.currentSceneIndex];

        if (!scene) return;

        if (this.isPlaying) {
            if (audioEl) audioEl.pause();
            this.isPlaying = false;
            if (playIcon) playIcon.setAttribute('data-lucide', 'play');
        } else {
            if (scene.localAudioPath && audioEl) {
                audioEl.src = scene.localAudioPath;
                audioEl.play().catch(() => {});
            }
            this.isPlaying = true;
            if (playIcon) playIcon.setAttribute('data-lucide', 'pause');
        }
        if (window.lucide) window.lucide.createIcons();
    },

    async startRender() {
        if (!this.project || !this.project.scenes || this.project.scenes.length === 0) {
            alert('No scenes to render!');
            return;
        }

        const modal = document.getElementById('render-modal');
        const actions = document.getElementById('render-modal-success-actions');
        if (modal) modal.style.display = 'flex';
        if (actions) actions.style.display = 'none';

        try {
            let result;
            if (window.electronAPI && window.electronAPI.renderStoryboard) {
                result = await window.electronAPI.renderStoryboard(this.project);
            } else if (window.electronAPI && window.electronAPI.renderVideo) {
                result = await window.electronAPI.renderVideo(this.project);
            }

            if (result && result.success) {
                this.renderedVideoPath = result.videoPath;
                
                // Enable Download Video Button in top bar
                const downloadBtn = document.getElementById('btn-download-video');
                if (downloadBtn) {
                    downloadBtn.style.display = 'inline-flex';
                    downloadBtn.innerHTML = `<i data-lucide="play" class="icon-xs"></i> Open Video`;
                }

                const msgEl = document.getElementById('render-modal-msg');
                if (msgEl) msgEl.innerHTML = `<span style="color:var(--primary); font-weight:700;">✨ 60FPS Video Successfully Rendered!</span><br><span style="font-size:0.8rem; color:#94A3B8;">Saved to: ${result.videoPath}</span>`;
                
                if (actions) actions.style.display = 'flex';
                if (window.lucide) window.lucide.createIcons();
            } else {
                alert('Render error: ' + (result ? result.error : 'Unknown error'));
            }
        } catch(err) {
            alert('Failed to render video: ' + err.message);
        }
    },

    handleRenderProgress(data) {
        const bar = document.getElementById('render-modal-bar');
        const percentEl = document.getElementById('render-modal-percent');
        const msgEl = document.getElementById('render-modal-msg');

        if (bar) bar.style.width = `${data.percent}%`;
        if (percentEl) percentEl.textContent = `${data.percent}%`;
        if (msgEl && data.message) msgEl.textContent = data.message;
    },

    openOutputFolder() {
        if (window.electronAPI && window.electronAPI.openFolder) {
            window.electronAPI.openFolder();
        }
    },

    playFinalVideo() {
        if (this.renderedVideoPath && window.electronAPI && window.electronAPI.openFile) {
            window.electronAPI.openFile(this.renderedVideoPath);
        }
    },

    downloadVideo() {
        this.playFinalVideo();
    }
};

function escapeHtml(text) {
    if (!text) return '';
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

document.addEventListener('DOMContentLoaded', () => {
    Editor.init();
});
