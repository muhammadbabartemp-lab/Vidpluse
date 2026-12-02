/**
 * VidPulse AI Desktop - anti-detect browser document-start preload (ROUND 17).
 * ===========================================================================
 * Self-contained, dependency-free IIFE. It reads the base64 fingerprint passed
 * via --antidetect-profile= in process.argv and applies a small, idempotent set
 * of main-world patches before any page script runs.
 *
 * SCOPE / KNOWN LIMITS (these are NOT spoofed and must not be claimed as such):
 *   - Web Workers: patches below apply to the main frame's global objects only.
 *     Dedicated workers created by a page get their own global scope.
 *   - TLS / JA3 / HTTP2 fingerprints: handled by the Chromium network stack,
 *     untouched here.
 *   - OS-level identifiers (hostname, MAC, hardware UUID): not exposed to pages
 *     by modern Chrome, and not touched here.
 *   - canvas noise is a tiny deterministic one-pixel delta on toDataURL only;
 *     it is a consistency signal, not a full canvas reimplementation.
 *
 * No network calls. No Electron bridge, require, process or Buffer is assigned
 * to the page: Node handles are consumed locally and removed from the shared world
 * at the end (this window runs with contextIsolation:false by design).
 */
(function () {
    'use strict';

    var PRELOAD_VERSION = '1.0.0';
    var GUARD_KEY = '__vpAntidetectFingerprintInstalled';
    var ARG_PREFIX = '--antidetect-profile=';

    try {
        if (globalThis[GUARD_KEY] === PRELOAD_VERSION) return;
    } catch (e) { return; }

    var fp = null;
    try {
        var argv = (typeof process !== 'undefined' && process.argv) ? process.argv : [];
        for (var i = 0; i < argv.length; i++) {
            var arg = argv[i];
            if (typeof arg === 'string' && arg.indexOf(ARG_PREFIX) === 0) {
                fp = JSON.parse(Buffer.from(arg.slice(ARG_PREFIX.length), 'base64').toString('utf8'));
                break;
            }
        }
    } catch (e) { fp = null; }
    if (!fp || typeof fp !== 'object') return;

    // Mark before patching so a second injection is a strict no-op.
    try { globalThis[GUARD_KEY] = PRELOAD_VERSION; } catch (e) { /* ignore */ }

    function define(obj, key, value) {
        try {
            Object.defineProperty(obj, key, {
                get: function () { return value; },
                configurable: true,
                enumerable: true
            });
        } catch (e) { /* read-only in this context */ }
    }

    /* navigator: language / languages / platform / cores / memory */
    try {
        var nav = globalThis.navigator;
        if (nav) {
            var lang = fp.language || {};
            var tags = Array.isArray(lang.languages) && lang.languages.length
                ? lang.languages.slice() : [lang.tag || 'en-US'];
            define(nav, 'language', lang.tag || 'en-US');
            define(nav, 'languages', Object.freeze(tags));
            define(nav, 'platform', (fp.ua && fp.ua.platform) || 'Win32');
            define(nav, 'hardwareConcurrency', (fp.hardware && fp.hardware.concurrency) || 4);
            define(nav, 'deviceMemory', (fp.hardware && fp.hardware.deviceMemoryGb) || 8);
        }
    } catch (e) { /* per-field failures are ignored */ }

    /* screen dimensions */
    try {
        var scr = globalThis.screen;
        if (scr) {
            define(scr, 'width', (fp.screen && fp.screen.width) || 1920);
            define(scr, 'height', (fp.screen && fp.screen.height) || 1080);
        }
    } catch (e) { /* ignore */ }

    /* Intl.DateTimeFormat: apply the profile's configured IANA timezone as the
     * default so format() and resolvedOptions() agree. An explicit timeZone
     * option from page code is honoured (a real browser honours it too). When
     * no valid IANA name is configured the host timezone is left untouched. */
    try {
        var IntlCtor = globalThis.Intl;
        var configuredTz = fp.timezone && fp.timezone.iana;
        var tz = null;
        if (typeof configuredTz === 'string' && configuredTz && IntlCtor && typeof IntlCtor.DateTimeFormat === 'function') {
            try {
                // Intl throws RangeError for an unknown IANA name; the value it
                // reports back is the canonical spelling installed below.
                tz = new IntlCtor.DateTimeFormat('en-US', { timeZone: configuredTz }).resolvedOptions().timeZone;
            } catch (e) { tz = null; }
        }
        if (tz) {
            var NativeDTF = IntlCtor.DateTimeFormat;
            var PatchedDTF = function (locale, options) {
                var opts = options;
                if (opts === undefined || opts === null) {
                    opts = { timeZone: tz };
                } else if (typeof opts === 'object' && opts.timeZone === undefined) {
                    opts = Object.assign({}, opts);
                    opts.timeZone = tz;
                }
                return new NativeDTF(locale, opts);
            };
            PatchedDTF.prototype = NativeDTF.prototype;
            try { Object.setPrototypeOf(PatchedDTF, NativeDTF); } catch (e) { /* ignore */ }
            try {
                Object.defineProperty(PatchedDTF, 'name', { value: 'DateTimeFormat', configurable: true });
                PatchedDTF.toString = function () { return 'function DateTimeFormat() { [native code] }'; };
            } catch (e) { /* cosmetic only */ }
            if (typeof NativeDTF.supportedLocalesOf === 'function') {
                PatchedDTF.supportedLocalesOf = NativeDTF.supportedLocalesOf;
            }
            IntlCtor.DateTimeFormat = PatchedDTF;
        }
    } catch (e) { /* ignore */ }

    /* WebGL VENDOR / RENDERER, both WebGL1 and WebGL2 */
    try {
        var gl = fp.webgl || {};
        var VENDOR = 0x1F00;
        var RENDERER = 0x1F01;
        var ctors = [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext];
        for (var c = 0; c < ctors.length; c++) {
            var Ctor = ctors[c];
            if (!Ctor || !Ctor.prototype || typeof Ctor.prototype.getParameter !== 'function') continue;
            (function (ContextCtor) {
                var originalGetParameter = ContextCtor.prototype.getParameter;
                ContextCtor.prototype.getParameter = function (parameter) {
                    if (parameter === VENDOR) return gl.vendor || 'Intel';
                    if (parameter === RENDERER) return gl.renderer || 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)';
                    return originalGetParameter.apply(this, arguments);
                };
            })(Ctor);
        }
    } catch (e) { /* ignore */ }

    /* Tiny deterministic canvas noise, applied and immediately reverted. */
    try {
        if (fp.webgl && fp.webgl.imageNoise !== false) {
            var canvasSeed = (fp.noise && Number(fp.noise.canvasSeed)) || 1;
            var canvasProto = globalThis.HTMLCanvasElement && globalThis.HTMLCanvasElement.prototype;
            if (canvasProto && typeof canvasProto.toDataURL === 'function') {
                var originalToDataURL = canvasProto.toDataURL;
                canvasProto.toDataURL = function () {
                    var saved = null;
                    var ctx = null;
                    var x = 0;
                    var y = 0;
                    try {
                        ctx = this.getContext('2d');
                        if (ctx && this.width > 0 && this.height > 0) {
                            x = canvasSeed % this.width;
                            y = Math.floor(canvasSeed / this.width) % this.height;
                            saved = ctx.getImageData(x, y, 1, 1);
                            var noisy = ctx.createImageData(1, 1);
                            noisy.data[0] = (saved.data[0] + (canvasSeed & 7)) & 255;
                            noisy.data[1] = saved.data[1];
                            noisy.data[2] = saved.data[2];
                            noisy.data[3] = saved.data[3];
                            ctx.putImageData(noisy, x, y);
                        }
                    } catch (e) { saved = null; }
                    var result;
                    try {
                        result = originalToDataURL.apply(this, arguments);
                    } finally {
                        try { if (saved && ctx) ctx.putImageData(saved, x, y); } catch (e) { /* ignore */ }
                    }
                    return result;
                };
            }
        }
    } catch (e) { /* ignore */ }

    /* Do not leave Node handles in the page's shared global. */
    try {
        var world = globalThis;
        var handles = ['require', 'process', 'Buffer', 'module', 'exports', '__dirname', '__filename', 'global'];
        for (var h = 0; h < handles.length; h++) {
            try { delete world[handles[h]]; } catch (e) { /* ignore */ }
        }
    } catch (e) { /* ignore */ }
})();
