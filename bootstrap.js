/**
 * VidPulse AI Desktop - start-up loader (ships inside the installer and never changes by update).
 *
 * Picks which copy of the app's code to run: the newest signed quick update downloaded into the
 * user's data folder, or the code that came with the installer. Updates that fail to start are
 * rolled back automatically (see ota/updater.js).
 */
const { app } = require('electron');
const path = require('path');
const Module = require('module');
const updater = require('./ota/updater');
// Master license keys (activate/check answered locally; legacy site traffic blocked).
// Lives in ota/ -> never replaced by quick updates, so master keys survive every update.
require('./ota/master-keys').hook(app);
// Image Studio start policy: with a connected Google Flow account the batch
// starts automatically; the manual Start Rendering button is a fallback only.
// Lives in ota/ -> never replaced by quick updates, so it survives every update.
require('./ota/image-studio-patch').hook(app);

const BUNDLED = __dirname;

// Updated code lives outside the installed app, but uses the installed app's libraries
const NODE_MODULES = path.join(BUNDLED, 'node_modules');
const originalPaths = Module._nodeModulePaths;
Module._nodeModulePaths = function (from) {
    const paths = originalPaths.call(this, from);
    if (!paths.includes(NODE_MODULES)) paths.push(NODE_MODULES);
    return paths;
};

const root = updater.pickCodeRoot(BUNDLED);
global.VIDPULSE_OTA = updater.api(root, BUNDLED);

try {
    require(path.join(root, 'main.js'));
} catch (err) {
    if (root === BUNDLED) throw err;
    // The update itself is broken: forget it and start again on the last working code
    console.error('[Updates] Update failed to start, rolling back:', err);
    updater.markBad(err);
    app.relaunch();
    app.exit(0);
}
