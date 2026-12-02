/**
 * VidPulse desktop: LOCAL-ONLY update monitor.
 *
 * Updates, OTA patches, the full-installer check and the anonymous stats ping
 * are all disabled. Nothing in this file touches the network or IPC update
 * APIs. The public names and UI hooks are kept so index.html keeps working.
 */
(function () {
    'use strict';

    // Local status advertised to the Software Updates view / debugging.
    const LOCAL_UPDATE_STATUS = { offline: true, updatesDisabled: true, reason: 'Local-only mode' };

    // Preserve the old shape so anything reading `state` keeps working.
    const state = { fullUpdate: null, lastStatus: null, lastError: null };
    Object.assign(state, LOCAL_UPDATE_STATUS);

    const HEADLINE = 'Software updates disabled';
    const DESC = 'Local-only mode: this Studio does not check for updates or send statistics.';

    function setBadge(on) {
        const badge = document.getElementById('sidebar-updates-badge');
        if (badge) badge.style.display = 'none';
    }

    /** Write local-only wording into the Software Updates view when it is on screen. */
    function writeLocalStatus() {
        setBadge(false);
        const head = document.getElementById('updates-status-headline');
        if (head) {
            head.textContent = HEADLINE;
            head.style.color = '';
        }
        const desc = document.getElementById('updates-status-desc');
        if (desc) {
            desc.textContent = DESC;
            if (desc.dataset) delete desc.dataset.vpErr;
        }
    }

    /**
     * UpdatesManager lives in index.html. Replace its network/IPC methods with
     * local-only no-ops before the user can click "Check for updates".
     */
    function neutralizeManager() {
        const M = window.UpdatesManager;
        if (!M || M.__vpLocalOnly) return;
        M.__vpLocalOnly = true;
        M.check = async function () {
            writeLocalStatus();
            return LOCAL_UPDATE_STATUS;
        };
        M.load = async function () {
            writeLocalStatus();
            return LOCAL_UPDATE_STATUS;
        };
        M.applyRestart = async function () {
            if (window.Toast) window.Toast.info('Local-only mode: no update to apply.');
            return { ok: true, localOnly: true };
        };
    }

    // No OTA check, no remote update or statistics endpoints, no fetch.
    async function check() {
        writeLocalStatus();
        return LOCAL_UPDATE_STATUS;
    }

    async function ping() {
        return LOCAL_UPDATE_STATUS;
    }

    async function versions() {
        return { running: '', base: '' };
    }

    function show() {
        writeLocalStatus();
    }

    function refreshView() {
        neutralizeManager();
        writeLocalStatus();
    }

    function showOtaReady() { /* disabled in local-only mode */ }
    function startOta() { /* disabled in local-only mode */ }

    function start() {
        neutralizeManager();
        writeLocalStatus();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }

    // Keep the public surface used elsewhere.
    window.VidPulseUpdates = {
        check,
        ping,
        show,
        state,
        refreshView,
        status: LOCAL_UPDATE_STATUS
    };
})();
