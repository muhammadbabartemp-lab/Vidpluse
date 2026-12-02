/**
 * VidPulse desktop: global video quality settings pane.
 * Talks to the main process only through window.electronAPI (video-settings-get /
 * video-settings-save). No IPC is sent when local validation fails.
 */
(function () {
    'use strict';

    const RESOLUTIONS = ['1080p', '720p', '480p'];
    const FPS_OPTIONS = ['30', '29.97', '24', '23.976', '23'];
    const DEFAULT_SETTINGS = { resolution: '1080p', fps: 30, kbps: 6000, gpuEnabled: true };
    const NO_IPC_MESSAGE = 'Video settings are only available in the desktop app. Changes here will not be saved.';

    const el = (id) => document.getElementById(id);

    function setStatus(message, kind) {
        const box = el('video-settings-status');
        if (!box) return;
        box.textContent = message || '';
        box.classList.remove('is-error', 'is-ok');
        if (kind) box.classList.add(kind);
    }

    function describe(settings) {
        return `${settings.resolution} · ${settings.fps} fps · ${settings.kbps} kbps`;
    }

    function apply(settings) {
        if (!settings) return;
        const resolution = el('video-settings-resolution');
        const fps = el('video-settings-fps');
        const kbps = el('video-settings-kbps');
        if (resolution && RESOLUTIONS.includes(String(settings.resolution))) {
            resolution.value = String(settings.resolution);
        }
        if (fps && FPS_OPTIONS.includes(String(settings.fps))) {
            fps.value = String(settings.fps);
        }
        if (kbps) {
            kbps.value = String(settings.kbps);
        }
        const gpu = el('video-gpu-enabled');
        if (gpu) {
            gpu.checked = settings.gpuEnabled !== false;
        }
    }

    /** Read + validate the controls. Returns { settings } or { error }. */
    function readControls() {
        const resolution = el('video-settings-resolution');
        const fps = el('video-settings-fps');
        const kbps = el('video-settings-kbps');
        if (!resolution || !fps || !kbps) {
            return { error: 'Settings controls are not available yet.' };
        }
        const resolutionValue = resolution.value;
        if (!RESOLUTIONS.includes(resolutionValue)) {
            return { error: 'Choose a resolution: 1080p, 720p or 480p.' };
        }
        const fpsValue = fps.value;
        if (!FPS_OPTIONS.includes(fpsValue)) {
            return { error: 'Choose a supported frame rate (30, 29.97, 24, 23.976 or 23).' };
        }
        const kbpsRaw = String(kbps.value || '').trim();
        const kbpsValue = Number(kbpsRaw);
        if (!kbpsRaw || !Number.isInteger(kbpsValue) || kbpsValue < 200 || kbpsValue > 10000) {
            return { error: 'Bitrate must be a whole number between 200 and 10000 kbps.' };
        }
        const gpu = el('video-gpu-enabled');
        return {
            settings: {
                resolution: resolutionValue,
                fps: Number(fpsValue),
                kbps: kbpsValue,
                gpuEnabled: gpu ? gpu.checked : true
            }
        };
    }

    async function load() {
        setStatus('');
        if (!window.electronAPI || typeof window.electronAPI.videoSettingsGet !== 'function') {
            apply(DEFAULT_SETTINGS);
            setStatus(NO_IPC_MESSAGE, 'is-error');
            return null;
        }
        try {
            const result = await window.electronAPI.videoSettingsGet();
            if (!result || result.ok === false) {
                const reason = result && result.error ? ` ${result.error}` : '';
                setStatus(`Could not load video settings.${reason}`, 'is-error');
                return null;
            }
            apply(result.settings || result.defaults || DEFAULT_SETTINGS);
            setStatus('');
            return result.settings || null;
        } catch (e) {
            apply(DEFAULT_SETTINGS);
            setStatus(`Could not load video settings. ${(e && e.message) || e}`, 'is-error');
            return null;
        }
    }

    async function save() {
        const parsed = readControls();
        if (parsed.error) {
            setStatus(parsed.error, 'is-error');
            return { ok: false, error: parsed.error };
        }
        if (!window.electronAPI || typeof window.electronAPI.videoSettingsSave !== 'function') {
            setStatus(NO_IPC_MESSAGE, 'is-error');
            return { ok: false, error: NO_IPC_MESSAGE };
        }
        setStatus('Saving…');
        try {
            const result = await window.electronAPI.videoSettingsSave(parsed.settings);
            if (!result || result.ok === false) {
                const reason = result && result.error ? ` ${result.error}` : '';
                setStatus(`Could not save video settings.${reason}`, 'is-error');
                return result || { ok: false, error: 'Could not save video settings.' };
            }
            const saved = result.settings || parsed.settings;
            apply(saved);
            setStatus(`Saved: ${describe(saved)}`, 'is-ok');
            return { ok: true, settings: saved };
        } catch (e) {
            setStatus(`Could not save video settings. ${(e && e.message) || e}`, 'is-error');
            return { ok: false, error: (e && e.message) || String(e) };
        }
    }

    function init() {
        const wire = () => {
            const kbps = el('video-settings-kbps');
            if (!kbps || kbps.__vpSettingsWired) return;
            kbps.__vpSettingsWired = true;
            kbps.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    (window.VideoSettingsUI || { save }).save();
                }
            });
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', wire);
        } else {
            wire();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.VideoSettingsUI = { init, load, save };
})();
