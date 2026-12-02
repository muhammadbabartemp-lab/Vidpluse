/**
 * VidPulse AI - LOCAL-ONLY analytics stub.
 *
 * Google Tag Manager / gtag.js injection and the remote public-settings fetch
 * are disabled. The globals and helper names are kept as no-ops so no caller
 * crashes, but nothing is ever sent off this device.
 */
(function () {
    'use strict';

    window.__vidpulse_analytics_disabled = true;

    // Keep the usual globals available; they simply do nothing now.
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () {};

    window.VidPulseAnalytics = {
        init: function () {},
        initGoogleAnalytics: function () {},
        applyPublicSettings: function () {},
        track: function () {},
        pageView: function () {},
        loadPublicSettings: async function () { return null; }
    };
})();
