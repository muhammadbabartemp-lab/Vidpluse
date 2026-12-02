/**
 * VidPulse AI Desktop - anti-detect chrome shell preload.
 * ======================================================
 * Only bridge for the local chromium-style toolbar HTML. It can send commands
 * to the main process and receive state pushes; it has no network access, no
 * filesystem access and never sees proxy credentials or cookie values.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const BOOTSTRAP_PREFIX = '--ad-chrome-bootstrap=';
const COMMAND_CHANNEL = 'ad-chrome-command';
const STATE_CHANNEL = 'ad-chrome-state';

function readBootstrap() {
    try {
        const argv = (typeof process !== 'undefined' && process.argv) ? process.argv : [];
        for (const arg of argv) {
            if (typeof arg === 'string' && arg.indexOf(BOOTSTRAP_PREFIX) === 0) {
                const packed = decodeURIComponent(arg.slice(BOOTSTRAP_PREFIX.length));
                // atob keeps this bridge safe in a sandboxed preload, where the
                // full Node Buffer global is not guaranteed to be available.
                const bytes = atob(packed);
                let utf8 = '';
                for (let i = 0; i < bytes.length; i++) {
                    utf8 += '%' + ('00' + bytes.charCodeAt(i).toString(16)).slice(-2);
                }
                return JSON.parse(decodeURIComponent(utf8));
            }
        }
    } catch (err) { /* a missing bootstrap leaves a safe, empty shell */ }
    return null;
}

const bootstrap = readBootstrap();
// The real windowId is assigned by Electron after the shell is created; main
// sends it in the first state push. Until then commands are simply rejected.
let windowId = bootstrap && Number(bootstrap.windowId) ? Number(bootstrap.windowId) : 0;

contextBridge.exposeInMainWorld('adBrowserChrome', {
    send(action, payload) {
        const body = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
        return ipcRenderer.invoke(COMMAND_CHANNEL, { windowId, action: String(action || ''), payload: body });
    },
    onState(callback) {
        const listener = (_event, state) => {
            const data = state && typeof state === 'object' ? state : {};
            if (data.windowId) windowId = Number(data.windowId);
            if (typeof callback === 'function') callback(data);
        };
        ipcRenderer.on(STATE_CHANNEL, listener);
        return () => ipcRenderer.removeListener(STATE_CHANNEL, listener);
    },
    getBootstrap() {
        return bootstrap;
    }
});
