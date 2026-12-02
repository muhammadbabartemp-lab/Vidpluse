/**
 * VidPulse AI Desktop - LOCAL-ONLY API Client
 * ===========================================
 * The desktop app no longer has a web backend. Every method keeps its old name and
 * return-shape so the existing pipeline/renderer code keeps working, but NO request
 * is ever made:
 *
 *  - job authorization / progress reporting resolve locally with safe dummy values
 *  - AI / cloud / account methods reject with code LOCAL_ONLY so callers fall back
 *    to their local implementations (Antigravity, built-in templates, local assets)
 *
 * Token/user storage and headers are still available for local session handling.
 */
const crypto = require('crypto');
const config = require('../../config');

const LOCAL_ONLY_MESSAGE = 'Local-only mode: online services are disabled';

function localOnlyError() {
    const err = new Error(LOCAL_ONLY_MESSAGE);
    err.code = 'LOCAL_ONLY';
    return err;
}

/** Reject with an unmistakable marker so callers do not mistake this for an AI result. */
const offline = () => Promise.reject(localOnlyError());

/** Fire-and-forget reporting: a local success that cannot be mistaken for real data. */
const noOp = (extra = {}) => Promise.resolve({ success: true, local: true, ...extra });

function localVideoId() {
    let rand;
    try { rand = crypto.randomBytes(4).toString('hex'); }
    catch (e) { rand = Math.random().toString(36).slice(2, 10); }
    return `local_${Date.now().toString(36)}_${rand}`;
}

class ApiClient {
    constructor() {
        this.baseUrl = config.apiBaseUrl;
        this.token = null;
        this.user = null;
    }

    /** Kept for API compatibility; there is no server to switch to. */
    setBaseUrl() {
        this.baseUrl = config.apiBaseUrl;
    }

    setToken(token) {
        this.token = token;
    }

    setUser(user) {
        this.user = user;
    }

    getHeaders() {
        const headers = {
            'Accept': 'application/json',
            'User-Agent': 'VidPulse-Desktop-Client/1.0.0'
        };
        if (this.token) {
            headers['Authorization'] = `Bearer ${this.token}`;
            headers['X-Auth-Token'] = this.token;
        }
        return headers;
    }

    /** Local authorization: unlimited plan, no credits charged. */
    startDesktopJob(details) {
        return noOp({
            video_id: localVideoId(),
            credits_charged: 0,
            credits_remaining: 999999,
            plan: { name: 'Unlimited', daily_video_limit: 0, daily_hours: 0, max_video_mins: 0 }
        });
    }

    completeDesktopJob(videoId, duration, fileSize = null) { return noOp(); }
    failDesktopJob(videoId, error, refund, percent) { return noOp(); }
    markDesktopReady(videoId) { return noOp(); }
    reportDesktopProgress(videoId, progress, stage) { return noOp(); }
    logDesktopEvent(message, details = {}) { return noOp(); }
    reportFlowAccount(accountId, status, error = null, count = 1) { return noOp(); }

    // --- Online-only features: reject, never return empty "valid" results ---
    postJson(endpoint, body, timeoutMs = 30000) { return offline(); }
    login(email, password) { return offline(); }
    register(name, email, password, referralCode = '') { return offline(); }
    getProfile() { return offline(); }
    getHistory(page = 1, limit = 20) { return offline(); }
    splitScript(scriptText, maxScenes = 20) { return offline(); }
    uploadArtifact(videoId, filePath, thumbnailPath = null) { return offline(); }
    planScenes(videoId, script, topic, aspectRatio, visuals = 'search', imageStyle = null, sources = [], context = '') { return offline(); }
    imagePrompts(videoId, scenes, topic, imageStyle = null, context = '') { return offline(); }
    fetchSceneAssets(videoId, scenes, options = {}) { return offline(); }
    searchMedia(videoId, query, source, aspectRatio, page = 1) { return offline(); }
    synthesizeHeyGen(videoId, voiceId, text, speed = 1) { return offline(); }
    aiVideoStatus() { return offline(); }
    startAiVideo(videoId, sceneNumber, prompt, aspectRatio) { return offline(); }
    pollAiVideo(jobId) { return offline(); }
    getFlowAccount() { return offline(); }
}

module.exports = new ApiClient();
