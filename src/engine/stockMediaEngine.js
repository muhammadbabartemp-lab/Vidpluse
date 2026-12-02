/**
 * VidPulse ROUND 24 — stock media facade.
 *
 * The previous implementation stored Pexels/Pixabay API keys in userData.
 * Stock and web media are now keyless network-only operations; see
 * keylessMediaEngine.js for the real providers. This module keeps the stable
 * function names used by main.js and localPipelineWorker so no caller or
 * data shape needs to change. Existing key files are deliberately ignored and
 * never deleted — no user data is destroyed by the upgrade.
 */
'use strict';

const Keyless = require('./keylessMediaEngine');

module.exports = {
    search: (options) => Keyless.searchStock(options),
    fetchSceneAssets: (options) => Keyless.fetchSceneAssets(options),
    download: (options) => Keyless.download(options),
    getProviderPrefs: () => Keyless.getProviderPrefs(),
    saveProviderPrefs: (payload) => Keyless.saveProviderPrefs(payload)
};
