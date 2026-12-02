/**
 * VidPulse AI Desktop - Preload & Secure Context Bridge
 * Safely exposes local hardware, file operations, auth bridges, external URL routing, and two-phase video pipeline.
 */

const { contextBridge, ipcRenderer, webUtils } = require('electron');

// ROUND 17: AntiDetectUI passes either a bare profile id or an { id } object. Normalize to
// the object shape the engine expects; leave full payload objects untouched.
const adArg = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : { id: value });

// Anti Detect Browser proxy test: project to the five supported proxy fields only.
// Credentials are passed from password inputs to the main-process validator and
// never written to disk, argv, logs or renderer-visible status text.
const cleanProxyArg = (value) => {
    const payload = (value && typeof value === 'object' && !Array.isArray(value)) ? value : {};
    const cleaned = { type: payload.type, host: payload.host, port: payload.port };
    ['username', 'password', 'user', 'pass'].forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(payload, key)) cleaned[key] = payload[key];
    });
    return cleaned;
};

contextBridge.exposeInMainWorld('electronAPI', {
    // Hardware & App Info
    getSystemInfo: () => ipcRenderer.invoke('get-system-info'),
    getConfig: () => ipcRenderer.invoke('get-config'),
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),
    getInstallInfo: () => ipcRenderer.invoke('get-install-info'),

    // Quick updates (no reinstall)
    otaStatus: () => ipcRenderer.invoke('ota-status'),
    otaCheck: () => ipcRenderer.invoke('ota-check'),
    // Resolves { ok:false, reason:'busy' } while a video is being made (pass true to restart anyway)
    otaRestart: (force) => ipcRenderer.invoke('ota-restart', !!force),
    onOtaReady: (callback) => {
        const subscription = (event, info) => callback(info);
        ipcRenderer.on('ota-ready', subscription);
        return () => ipcRenderer.removeListener('ota-ready', subscription);
    },
    setConfig: (config) => ipcRenderer.invoke('set-config', config),

    // Two-Phase Video Pipeline
    prepareStoryboard: (payload) => ipcRenderer.invoke('prepare-storyboard', payload),
    renderStoryboard: (payload) => ipcRenderer.invoke('render-storyboard', payload),
    renderVideo: (payload) => ipcRenderer.invoke('render-video', payload),
    onRenderProgress: (callback) => {
        const subscription = (event, data) => callback(data);
        ipcRenderer.on('render-progress', subscription);
        return () => ipcRenderer.removeListener('render-progress', subscription);
    },

    // Background job queue
    enqueueJob: (payload) => ipcRenderer.invoke('jobs-enqueue', payload),
    listJobs: () => ipcRenderer.invoke('jobs-list'),
    removeJob: (id) => ipcRenderer.invoke('jobs-remove', id),
    removeCompletedJobs: () => ipcRenderer.invoke('jobs-remove-completed'),
    updateJob: (id, changes) => ipcRenderer.invoke('jobs-update', id, changes),
    getJobProject: (id) => ipcRenderer.invoke('jobs-project', id),
    getJobLogs: (id) => ipcRenderer.invoke('jobs-logs', id),
    retryJob: (id) => ipcRenderer.invoke('jobs-retry', id),
    pauseJob: (id) => ipcRenderer.invoke('jobs-pause', id),
    resumeJob: (id) => ipcRenderer.invoke('jobs-resume', id),
    cancelJob: (id) => ipcRenderer.invoke('jobs-cancel', id),
    // Global video quality settings & per-job overrides (ROUND 7)
    videoSettingsGet: () => ipcRenderer.invoke('video-settings-get'),
    videoSettingsSave: (settings) => ipcRenderer.invoke('video-settings-save', settings),
    applyJobSettings: (id, settings) => ipcRenderer.invoke('jobs-apply-settings', id, settings),
    // ROUND 29 - Groq key: status only; the raw key is never returned to the renderer.
    groqKeyStatus: () => ipcRenderer.invoke('groq-key-status'),
    groqKeySave: (payload) => ipcRenderer.invoke('groq-key-save', payload),
    groqKeyTest: () => ipcRenderer.invoke('groq-key-test'),
    // ROUND 40 - YouTube Data API key: status only; the raw key never crosses IPC.
    ytDataKeyStatus: () => ipcRenderer.invoke('yt-data-key-status'),
    ytDataKeySave: (payload) => ipcRenderer.invoke('yt-data-key-save', payload),
    ytDataKeyTest: () => ipcRenderer.invoke('yt-data-key-test'),
    ytDataChannelLookup: (payload) => ipcRenderer.invoke('yt-data-channel-lookup', payload),
    retryVoice: (args) => ipcRenderer.invoke('voice-retry', args),
    dubVideo: (id, lang, voiceId) => ipcRenderer.invoke('jobs-dub', { id, lang, voiceId }),
    dubExternal: (args) => ipcRenderer.invoke('jobs-dub-external', args),
    youtubeInfo: (url) => ipcRenderer.invoke('youtube-info', url),
    voiceStudioGenerate: (args) => ipcRenderer.invoke('voice-studio-generate', args),
    onVoiceStudioProgress: (cb) => { const h = (e, d) => cb(d); ipcRenderer.on('voice-studio-progress', h); return () => ipcRenderer.removeListener('voice-studio-progress', h); },
    nicheAnalyze: (url, opts) => ipcRenderer.invoke('niche-analyze', url, opts),
    onNicheProgress: (cb) => {
        const subscription = (e, data) => cb(data);
        ipcRenderer.on('niche-progress', subscription);
        return () => ipcRenderer.removeListener('niche-progress', subscription);
    },
    nichesList: () => ipcRenderer.invoke('niches-list'),
    nicheSave: (data) => ipcRenderer.invoke('niche-save', data),
    nicheDelete: (id) => ipcRenderer.invoke('niche-delete', id),
    nicheScript: (args) => ipcRenderer.invoke('niche-script', args),
    getCaptionStylePreviews: (args) => ipcRenderer.invoke('caption-style-previews', args),
    imagePresetsList: () => ipcRenderer.invoke('image-presets-list'),
    aiImageGenerate: (args) => ipcRenderer.invoke('ai-image-generate', args),
    // ROUND 22 — batch image generation (Tools Hub Image Generator)
    aiImageGenerateBatch: (args) => ipcRenderer.invoke('ai-image-generate-batch', args),
    onAiImageBatchProgress: (cb) => { const listener = (_e, data) => { if (typeof cb === 'function') cb(data); }; ipcRenderer.on('ai-image-batch-progress', listener); return () => ipcRenderer.removeListener('ai-image-batch-progress', listener); },
    onVoiceRetryProgress: (cb) => ipcRenderer.on('voice-retry-progress', (e, data) => cb(data)),
    renderJob: (id) => ipcRenderer.invoke('jobs-render', id),
    getCaptionStyle: (params) => ipcRenderer.invoke('caption-style', params),
    listEdgeVoices: (locale) => ipcRenderer.invoke('edge-voices', locale),
    // AI images with the user's Google Flow account (cookies stay in the app's own browser storage)
    flowStatus: (force) => ipcRenderer.invoke('flow-status', !!force),
    flowConnect: (cookies) => ipcRenderer.invoke('flow-connect', String(cookies || '')),
    flowDisconnect: () => ipcRenderer.invoke('flow-disconnect'),
    flowAccountsList: () => ipcRenderer.invoke('flow-accounts-list'),
    flowAccountsSetActive: (id) => ipcRenderer.invoke('flow-accounts-set-active', id),
    flowAccountsRemove: (id) => ipcRenderer.invoke('flow-accounts-remove', id),
    flowLoginWindow: (id) => ipcRenderer.invoke('flow-login-window', id),
    flowOpenBrowser: (id) => ipcRenderer.invoke('flow-open-browser', id),
    flowImportCookies: (cookies, email) => ipcRenderer.invoke('flow-import-cookies', cookies, email),
    onFlowAccountUpdated: (cb) => {
        if (typeof cb === 'function') ipcRenderer.on('flow:account-updated', (_e, data) => cb(data));
    },
    // TikTok voice accounts & TTS
    tiktokAccountsList: () => ipcRenderer.invoke('tiktok-accounts-list'),
    tiktokAddAccount: () => ipcRenderer.invoke('tiktok-accounts-add'),
    tiktokRemoveAccount: (id) => ipcRenderer.invoke('tiktok-accounts-remove', id),
    tiktokSetActiveAccount: (id) => ipcRenderer.invoke('tiktok-accounts-set-active', id),
    tiktokOpenStudio: () => ipcRenderer.invoke('tiktok-open-studio'),
    tiktokVoices: () => ipcRenderer.invoke('tiktok-voices'),
    tiktokGenerate: (args) => ipcRenderer.invoke('tiktok-generate', args),
    tiktokPreview: (args) => ipcRenderer.invoke('tiktok-preview', args),
    onTiktokAccountUpdated: (cb) => {
        if (typeof cb === 'function') ipcRenderer.on('tiktok:account-updated', (_e, data) => cb(data));
    },
    // Google Vids voice accounts & TTS
    gvidsAccountsList: () => ipcRenderer.invoke('gvids-accounts-list'),
    gvidsAddAccount: () => ipcRenderer.invoke('gvids-accounts-add'),
    gvidsRemoveAccount: (id) => ipcRenderer.invoke('gvids-accounts-remove', id),
    gvidsSetActiveAccount: (id) => ipcRenderer.invoke('gvids-accounts-set-active', id),
    gvidsOpenStudio: () => ipcRenderer.invoke('gvids-open-studio'),
    gvidsVoices: () => ipcRenderer.invoke('gvids-voices'),
    gvidsGenerate: (args) => ipcRenderer.invoke('gvids-generate', args),
    gvidsPreview: (args) => ipcRenderer.invoke('gvids-preview', args),
    onGvidsAccountUpdated: (cb) => {
        if (typeof cb === 'function') ipcRenderer.on('gvids:account-updated', (_e, data) => cb(data));
    },
    previewVoice: (voiceId, name) => ipcRenderer.invoke('voice-preview', voiceId, name),

    // Antigravity & LLM Proxy
    antigravityStatus: () => ipcRenderer.invoke('antigravity-status'),
    antigravityAccounts: () => ipcRenderer.invoke('antigravity-accounts'),
    antigravityGetSettings: () => ipcRenderer.invoke('antigravity-settings-get'),
    antigravitySaveSettings: (settings) => ipcRenderer.invoke('antigravity-settings-save', settings),
    antigravityRemoveAccount: (file) => ipcRenderer.invoke('antigravity-remove-account', file),
    antigravityLoginStart: (provider) => ipcRenderer.invoke('antigravity-login-start', provider),
    antigravityLoginCancel: () => ipcRenderer.invoke('antigravity-login-cancel'),
    antigravityLoginStatus: () => ipcRenderer.invoke('antigravity-login-status'),
    // ROUND 50
    antigravityTestAccount: (payload) => ipcRenderer.invoke('antigravity-test-account', payload),
    // ROUND 57: per-account / per-model quota + automatic account switching
    antigravityQuota: (payload) => ipcRenderer.invoke('antigravity-quota', payload),
    antigravityQuotaRoute: (model) => ipcRenderer.invoke('antigravity-quota-route', model),
    // ROUND 5
    antigravityRestartProxy: () => ipcRenderer.invoke('antigravity-proxy-restart'),

    // Editor media search & download
    searchMedia: (params) => ipcRenderer.invoke('media-search', params),
    downloadMedia: (params) => ipcRenderer.invoke('media-download', params),

    // Anti Detect Browser — one-click proxy test (generic channel, not antidetect-*).
    proxyTest(payload) { return ipcRenderer.invoke('proxy-test', cleanProxyArg(payload)); },
    // Generic clipboard read for the New-profile Paste proxy button.
    clipboardReadText() { return ipcRenderer.invoke('clipboard-read-text'); },

    onJobsUpdate: (callback) => {
        const subscription = (event, jobs) => callback(jobs);
        ipcRenderer.on('jobs-update', subscription);
        return () => ipcRenderer.removeListener('jobs-update', subscription);
    },

    // ROUND 9 — Autopilot Control Room
    autopilotState: () => ipcRenderer.invoke('autopilot-state'),
    autopilotAction: (action, payload) => ipcRenderer.invoke('autopilot-action', action, payload),
    // ROUND 55 - one generic subscription for all Autopilot events. Flat
    // {type:'stage', ...} events are forwarded as-is; no filtering and no new
    // IPC channel is needed for the Analyze tracker.
    onAutopilotEvent: (callback) => {
        const subscription = (event, data) => {
            if (typeof callback === 'function') callback(data);
        };
        ipcRenderer.on('autopilot-event', subscription);
        return () => ipcRenderer.removeListener('autopilot-event', subscription);
    },

    // ROUND 9 — YouTube Publishing
    youtubeStatus: () => ipcRenderer.invoke('youtube-status'),
    youtubeSaveClient: (payload) => ipcRenderer.invoke('youtube-save-client', payload),
    youtubeOAuthStart: (payload) => ipcRenderer.invoke('youtube-oauth-start', payload),
    youtubeOAuthComplete: (payload) => ipcRenderer.invoke('youtube-oauth-complete', payload),
    youtubeSaveDestination: (payload) => ipcRenderer.invoke('youtube-save-destination', payload),
    youtubeDisconnect: (payload) => ipcRenderer.invoke('youtube-disconnect', payload),
    youtubeTestUpload: (payload) => ipcRenderer.invoke('youtube-test-upload', payload),
    youtubePublish: (payload) => ipcRenderer.invoke('youtube-publish', payload),
    youtubeQueueAction: (payload) => ipcRenderer.invoke('youtube-queue-action', payload),
    youtubeQueue: () => ipcRenderer.invoke('youtube-queue'),
    onYoutubeProgress: (callback) => {
        const subscription = (event, data) => callback(data);
        ipcRenderer.on('youtube-progress', subscription);
        return () => ipcRenderer.removeListener('youtube-progress', subscription);
    },

    // ROUND 13 — Multi-Gmail YouTube Channels
    ytcAccounts: () => ipcRenderer.invoke('ytc-accounts-get'),
    ytcNetworkConnect: () => ipcRenderer.invoke('ytc-network-connect'),
    ytcNetworkOpenGmail: (payload) => ipcRenderer.invoke('ytc-network-open-gmail', payload || {}),
    ytcNetworkOpenYouTube: (payload) => ipcRenderer.invoke('ytc-network-open-youtube', payload || {}),
    ytcNetworkOpenChannel: (payload) => ipcRenderer.invoke('ytc-network-open-channel', payload || {}),
    ytcNetworkRecover: () => ipcRenderer.invoke('ytc-network-recover'),
    ytcRenameAccount: (payload) => ipcRenderer.invoke('ytc-rename-account', payload || {}),
    ytcNetworkDisconnect: (payload) => ipcRenderer.invoke('ytc-network-disconnect', payload || {}),
    ytcIdentityRefresh: (payload) => ipcRenderer.invoke('ytc-identity-refresh', payload),
    ytcInfo: (payload) => ipcRenderer.invoke('ytc-info-get', payload),
    ytcChannels: (payload) => ipcRenderer.invoke('ytc-channels-get', payload),
    ytcUploads: (payload) => ipcRenderer.invoke('ytc-uploads-get', payload),
    ytcUpload: (payload) => ipcRenderer.invoke('ytc-upload', payload),
    ytcChannelForget: (payload) => ipcRenderer.invoke('ytc-channel-forget', payload),
    ytcSessionStatus: (payload) => ipcRenderer.invoke('ytc-session-status', payload),
    ytcSessionConnect: (payload) => ipcRenderer.invoke('ytc-session-connect', payload),
    ytcSessionDisconnect: (payload) => ipcRenderer.invoke('ytc-session-disconnect', payload),
    ytcCreationForm: (payload) => ipcRenderer.invoke('ytc-creation-form', payload),
    ytcValidateHandle: (payload) => ipcRenderer.invoke('ytc-handle-validate', payload),
    ytcCreateChannel: (payload) => ipcRenderer.invoke('ytc-channel-create', payload),
    ytcNetworkCreateChannels: (payload) => ipcRenderer.invoke('ytc-network-create-channels', payload || {}),
    ytcNetworkUpload: (payload) => ipcRenderer.invoke('ytc-network-upload', payload || {}),
    // ROUND 66 — YouTube channel source clips
    ytcClipsState: () => ipcRenderer.invoke('ytc-clips-state'),
    ytcClipsSourceSave: (payload) => ipcRenderer.invoke('ytc-clips-source-save', payload || {}),
    ytcClipsPick: () => ipcRenderer.invoke('ytc-clips-pick'),
    ytcClipsPrefsSave: (payload) => ipcRenderer.invoke('ytc-clips-prefs-save', payload || {}),
    onYtcEvent: (callback) => {
        const subscription = (event, data) => callback(data);
        ipcRenderer.on('ytc-event', subscription);
        return () => ipcRenderer.removeListener('ytc-event', subscription);
    },

    // ROUND 24 — keyless visual sources: provider switches, search and downloads
    visualProviderPrefsGet: () => ipcRenderer.invoke('visual-provider-prefs-get'),
    visualProviderPrefsSave: (payload) => ipcRenderer.invoke('visual-provider-prefs-save', payload),
    stockMediaSearch: (payload) => ipcRenderer.invoke('stock-media-search', payload),
    stockMediaFetchScenes: (payload) => ipcRenderer.invoke('stock-media-fetch-scenes', payload),
    stockMediaDownload: (payload) => ipcRenderer.invoke('stock-media-download', payload),

    // Native Dialogs & System Explorer
    selectAudioFile: () => ipcRenderer.invoke('select-audio-file'),
    selectVideoFile: () => ipcRenderer.invoke('select-video-file'),
    avatarsList: () => ipcRenderer.invoke('avatars-list'),
    avatarLocal: (avatar) => ipcRenderer.invoke('avatar-local', avatar),
    avatarProbe: (file) => ipcRenderer.invoke('avatar-probe', file),
    // ROUND 26 — Character lock reference portrait
    characterLockImageSave: (payload) => ipcRenderer.invoke('character-lock-image-save', payload),
    characterLockImageGet: () => ipcRenderer.invoke('character-lock-image-get'),
    characterLockImageClear: () => ipcRenderer.invoke('character-lock-image-clear'),
    saveChannelAvatar: (payload) => ipcRenderer.invoke('avatar-save-channel', payload),
    selectImageFile: () => ipcRenderer.invoke('select-image-file'),
    openFolder: (folderPath) => ipcRenderer.invoke('open-folder', folderPath),
    openFile: (filePath) => ipcRenderer.invoke('open-file', filePath),
    openExternal: (url) => ipcRenderer.invoke('open-external', url),

    // ROUND 17 — canonical Anti-detect bridge: fourteen allowlisted invoke methods only.
    // Only named invoke/on calls are exposed; ipcRenderer and raw events never escape.
    antidetectState() { return ipcRenderer.invoke('antidetect-state'); },
    antidetectStoragePick(payload) { return ipcRenderer.invoke('antidetect-storage-pick', adArg(payload || { copyExisting: true })); },
    antidetectStorageReveal() { return ipcRenderer.invoke('antidetect-storage-reveal'); },
    antidetectProfileCreate(payload) { return ipcRenderer.invoke('antidetect-profile-create', adArg(payload)); },
    antidetectProfileRemove(payload) { return ipcRenderer.invoke('antidetect-profile-remove', adArg(payload)); },
    antidetectProfileOpen(payload) { return ipcRenderer.invoke('antidetect-profile-open', adArg(payload)); },
    antidetectProfileExtensions(payload) { return ipcRenderer.invoke('antidetect-profile-extensions', adArg(payload)); },
    antidetectCookiesExport(id, format) { return ipcRenderer.invoke('antidetect-cookies-export', { ...adArg(id), format }); },
    antidetectCookiesImport(payload) { return ipcRenderer.invoke('antidetect-cookies-import', adArg(payload)); },
    antidetectProfileDetail(payload) { return ipcRenderer.invoke('antidetect-profile-detail', adArg(payload)); },
    antidetectProfileUpdate(payload) { return ipcRenderer.invoke('antidetect-profile-update', adArg(payload)); },
    antidetectProfileClone(payload) { return ipcRenderer.invoke('antidetect-profile-clone', adArg(payload)); },
    antidetectProxyFilePick() { return ipcRenderer.invoke('antidetect-proxy-file-pick'); },
    onAntidetectProfileEvent(callback) {
        const subscription = (event, data) => callback(data);
        ipcRenderer.on('antidetect-profile-event', subscription);
        return () => ipcRenderer.removeListener('antidetect-profile-event', subscription);
    },
    // Auth & Persistent Storage Bridge
    login: (email, password) => ipcRenderer.invoke('auth-login', { email, password }),
    register: (name, email, password) => ipcRenderer.invoke('auth-register', { name, email, password }),
    saveAuth: (token, user) => ipcRenderer.invoke('save-auth', { token, user }),
    getAuth: () => ipcRenderer.invoke('get-auth'),
    clearAuth: () => ipcRenderer.invoke('clear-auth'),

    // Hardware Identity & License Management
    getDeviceId: () => ipcRenderer.invoke('get-device-id'),
    saveLicense: (lease) => ipcRenderer.invoke('save-license', lease),
    getLicense: () => ipcRenderer.invoke('get-license'),
    clearLicense: () => ipcRenderer.invoke('clear-license'),

    // LOCAL-ONLY license helpers (no server, no network)
    localLicenseActivate: (keyCode, deviceId) => ipcRenderer.invoke('local-license-activate', keyCode, deviceId),
    localLicenseCheck: (lease, deviceId) => ipcRenderer.invoke('local-license-check', lease, deviceId),
    localOfflineSession: (deviceId) => ipcRenderer.invoke('local-offline-session', deviceId),

    // Local path of a dropped/picked File (Electron removed File.path); '' when unavailable
    getPathForFile: (file) => {
        try { return (webUtils && typeof webUtils.getPathForFile === 'function') ? (webUtils.getPathForFile(file) || '') : ''; }
        catch (_) { return ''; }
    },

    // Window Controls
    minimize: () => ipcRenderer.send('window-minimize'),
    maximize: () => ipcRenderer.send('window-maximize'),
    close: () => ipcRenderer.send('window-close')
});
