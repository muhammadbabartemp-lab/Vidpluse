/**
 * VidPulse AI Desktop - Extensions manager preload.
 * ==================================================
 * Only bridge for the local extension-manager HTML. It can invoke the single
 * 'ad-extension-command' channel and receive 'ad-extension-state' pushes. It
 * has no fetch, no filesystem access and never sees proxy credentials, cookie
 * values or any other secret.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const COMMAND_CHANNEL = 'ad-extension-command';
const STATE_CHANNEL = 'ad-extension-state';
const WINDOW_PREFIX = '--ad-extension-window=';

/** The owner chrome windowId is injected by main at window creation. */
function readWindowId() {
    try {
        const argv = (typeof process !== 'undefined' && process.argv) ? process.argv : [];
        for (const arg of argv) {
            if (typeof arg === 'string' && arg.indexOf(WINDOW_PREFIX) === 0) {
                const id = Number(arg.slice(WINDOW_PREFIX.length));
                if (Number.isInteger(id) && id > 0) return id;
            }
        }
    } catch (err) { /* a missing argument leaves a safe, rejected windowId */ }
    return 0;
}

const windowId = readWindowId();

contextBridge.exposeInMainWorld('adExtensionManager', {
    send(action, payload) {
        const body = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : {};
        return ipcRenderer.invoke(COMMAND_CHANNEL, {
            windowId,
            action: String(action || ''),
            payload: body
        });
    },
    onState(callback) {
        const listener = (_event, state) => {
            const data = state && typeof state === 'object' ? state : {};
            if (typeof callback === 'function') callback(data);
        };
        ipcRenderer.on(STATE_CHANNEL, listener);
        return () => ipcRenderer.removeListener(STATE_CHANNEL, listener);
    },
    getWindowId() {
        return windowId;
    }
});
