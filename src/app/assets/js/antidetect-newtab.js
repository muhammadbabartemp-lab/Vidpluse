/**
 * VidPulse anti-detect New Tab page controller.
 * Standalone local page: no Node, no fetch, no bridge required. The only
 * navigation performed is window.location.assign() to an http(s) URL, which
 * the engine's navigation guard permits for this page.
 */
(function () {
    'use strict';

    var byId = function (id) { return document.getElementById(id); };
    var form = byId('ant-newtab-form');
    var input = byId('ant-newtab-url');
    var hint = byId('ant-newtab-hint');

    var normalizeUrl = function (value) {
        var raw = String(value || '').trim();
        if (!raw || /\s/.test(raw)) return '';
        // Reject EVERY explicit scheme except http(s) — not just schemes
        // written with a '//' suffix (javascript:, data:, about: ...).
        var hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
        if (hasScheme && !/^https?:\/\//i.test(raw)) return '';
        var target = hasScheme ? raw : ('https://' + raw);
        try {
            var parsed = new URL(target);
            if (!/^https?:$/i.test(parsed.protocol) || !parsed.hostname) return '';
            // A typed address never carries credentials.
            if (parsed.username || parsed.password) return '';
        } catch (err) { return ''; }
        return target;
    };

    var setHint = function (message) {
        if (!hint) return;
        hint.textContent = message || 'Enter a web address to get started.';
        hint.classList.toggle('is-error', !!message);
    };

    // Profile/location chips are optional: the engine may expose a bootstrap
    // through the chrome bridge, or pass the same values as URL parameters.
    var bootstrap = {};
    try {
        if (window.adBrowserChrome && typeof window.adBrowserChrome.getBootstrap === 'function') {
            bootstrap = window.adBrowserChrome.getBootstrap() || {};
        }
    } catch (err) { bootstrap = {}; }

    var params = {};
    try {
        var search = String(window.location.search || '').replace(/^\?/, '');
        search.split('&').forEach(function (pair) {
            var idx = pair.indexOf('=');
            if (idx < 0) return;
            try {
                params[decodeURIComponent(pair.slice(0, idx))] = decodeURIComponent(pair.slice(idx + 1));
            } catch (err) { /* ignore malformed parameter */ }
        });
    } catch (err) { params = {}; }

    var profileChip = byId('ant-newtab-profile');
    if (profileChip) {
        var profileName = String(bootstrap.profileName || params.profile || '');
        profileChip.textContent = profileName;
        profileChip.hidden = !profileName;
    }

    var locationChip = byId('ant-newtab-location');
    if (locationChip) {
        var place = bootstrap.location || {};
        var country = String(place.country || params.country || '');
        var city = String(place.city || params.city || '');
        var locationLabel = (city && country) ? (city + ', ' + country) : (city || country || '');
        locationChip.textContent = locationLabel;
        locationChip.hidden = !locationLabel;
    }

    if (form) {
        form.addEventListener('submit', function (event) {
            event.preventDefault();
            var target = normalizeUrl(input ? input.value : '');
            if (!target) {
                setHint('Enter a valid http(s) address, for example example.com');
                if (input) input.focus();
                return;
            }
            setHint('');
            if (input) input.value = target;
            try {
                window.location.assign(target);
            } catch (err) {
                setHint('That address could not be opened.');
            }
        });
    }

    if (input) {
        input.addEventListener('input', function () {
            if (hint && hint.classList.contains('is-error')) setHint('');
        });
        try { input.focus(); } catch (err) { /* focus is best-effort */ }
    }
})();
