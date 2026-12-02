/**
 * VidPulse anti-detect chrome shell controller.
 * Only talks to the main process through window.adBrowserChrome. No fetch,
 * no Node, no secrets: proxy credentials and cookies never reach this page.
 */
(function () {
    'use strict';

    var bridge = window.adBrowserChrome;
    if (!bridge) return;

    var byId = function (id) { return document.getElementById(id); };
    var urlInput = byId('adchrome-url');
    var addressForm = byId('adchrome-address');
    var tabsHost = byId('adchrome-tabs');
    var profileChip = byId('adchrome-profile');
    var proxyChip = byId('adchrome-proxy');
    var locationChip = byId('adchrome-location');

    var current = { tabs: [], activeTabId: null, url: '', title: '', loading: false, error: null };

    var titleOf = function (tab) {
        return tab.title || (tab.url === 'about:blank' ? 'New tab' : tab.url);
    };

    var normalizeUrl = function (value) {
        var raw = String(value || '').trim();
        if (!raw || /\s/.test(raw)) return '';
        // Reject every explicit non-http(s) scheme, including javascript:,
        // data: and about:, which do not contain a '//' suffix.
        var hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
        if (hasScheme && !/^https?:\/\//i.test(raw)) return '';
        var target = hasScheme ? raw : ('https://' + raw);
        try {
            var parsed = new URL(target);
            if (!/^https?:$/i.test(parsed.protocol) || !parsed.hostname) return '';
            if (parsed.username || parsed.password) return '';
        } catch (err) { return ''; }
        return target;
    };

    var send = function (action, payload) {
        try {
            var result = bridge.send(action, payload || {});
            if (result && typeof result.catch === 'function') {
                result.catch(function () { /* the next state push restores the UI */ });
            }
        } catch (err) { /* bridge unavailable: keep the shell usable */ }
    };

    var renderTabs = function () {
        if (!tabsHost) return;
        tabsHost.textContent = '';
        (current.tabs || []).forEach(function (tab) {
            var pill = document.createElement('button');
            pill.type = 'button';
            pill.className = 'adchrome-tab' + (tab.id === current.activeTabId ? ' is-active' : '');
            pill.setAttribute('role', 'tab');
            pill.setAttribute('aria-selected', tab.id === current.activeTabId ? 'true' : 'false');
            pill.title = titleOf(tab);

            var label = document.createElement('span');
            label.className = 'adchrome-tab-title';
            label.textContent = titleOf(tab);
            pill.appendChild(label);

            if ((current.tabs || []).length > 1) {
                var close = document.createElement('span');
                close.className = 'adchrome-tab-close';
                close.setAttribute('role', 'button');
                close.setAttribute('aria-label', 'Close tab');
                close.textContent = 'x';
                close.addEventListener('click', function (event) {
                    event.stopPropagation();
                    send('close-tab', { tabId: tab.id });
                });
                pill.appendChild(close);
            }

            pill.addEventListener('click', function () { send('select-tab', { tabId: tab.id }); });
            tabsHost.appendChild(pill);
        });
    };

    var applyState = function (state) {
        if (!state || typeof state !== 'object') return;
        current = {
            tabs: Array.isArray(state.tabs) ? state.tabs : current.tabs,
            activeTabId: state.activeTabId || current.activeTabId,
            url: typeof state.url === 'string' ? state.url : current.url,
            title: typeof state.title === 'string' ? state.title : current.title,
            loading: !!state.loading,
            error: state.error || null
        };
        if (urlInput && document.activeElement !== urlInput) {
            urlInput.value = current.url === 'about:blank' ? '' : current.url;
        }
        if (urlInput) urlInput.title = current.error || '';
        if (addressForm) addressForm.classList.toggle('is-loading', current.loading);
        // Keep the profile name in the native window/taskbar title so each
        // profile remains identifiable when several browsers are open.
        var profileLabel = (bootstrap && bootstrap.profileName) ? bootstrap.profileName : 'Profile';
        document.title = profileLabel + ' — ' + (current.title ? current.title + ' — ' : '') + 'Anti-detect browser';
        if (byId('adchrome-back')) byId('adchrome-back').disabled = false;
        renderTabs();
    };

    var bootstrap = null;
    try { bootstrap = bridge.getBootstrap() || {}; } catch (err) { bootstrap = {}; }

    if (profileChip) profileChip.textContent = bootstrap.profileName || 'Profile';
    if (proxyChip) {
        var proxy = bootstrap.proxy;
        proxyChip.textContent = (proxy && proxy.enabled && proxy.host && proxy.port)
            ? ('Proxy ON · ' + String(proxy.type || 'http').toUpperCase() + ' · ' + proxy.host + ':' + proxy.port)
            : 'No proxy';
    }
    if (locationChip) {
        var place = bootstrap.location || {};
        var country = String(place.country || '');
        var city = String(place.city || '');
        locationChip.textContent = (city && country) ? (city + ', ' + country) : (city || country || 'Location unavailable');
    }
    if (urlInput && bootstrap.initialUrl && bootstrap.initialUrl !== 'about:blank') {
        urlInput.value = bootstrap.initialUrl;
    }
    if (Array.isArray(bootstrap.tabs)) {
        applyState({ tabs: bootstrap.tabs, activeTabId: bootstrap.tabs[0] && bootstrap.tabs[0].id, url: bootstrap.initialUrl || '' });
    }

    if (byId('adchrome-back')) byId('adchrome-back').addEventListener('click', function () { send('back'); });
    if (byId('adchrome-forward')) byId('adchrome-forward').addEventListener('click', function () { send('forward'); });
    if (byId('adchrome-reload')) byId('adchrome-reload').addEventListener('click', function () { send('reload'); });
    if (byId('adchrome-newtab')) byId('adchrome-newtab').addEventListener('click', function () { send('new-tab'); });
    if (byId('adchrome-extensions')) byId('adchrome-extensions').addEventListener('click', function () { send('manage-extensions'); });
    if (addressForm) {
        addressForm.addEventListener('submit', function (event) {
            event.preventDefault();
            var target = normalizeUrl(urlInput ? urlInput.value : '');
            if (!target) return;
            if (urlInput) urlInput.value = target;
            send('navigate', { url: target });
        });
    }

    document.addEventListener('keydown', function (event) {
        if (!(event.ctrlKey || event.metaKey)) return;
        var key = String(event.key || '').toLowerCase();
        if (key === 'l') {
            event.preventDefault();
            if (urlInput) { urlInput.focus(); urlInput.select(); }
        } else if (key === 'r') {
            event.preventDefault();
            send('reload');
        } else if (key === 't') {
            event.preventDefault();
            send('new-tab');
        } else if (key === 'w') {
            event.preventDefault();
            send('close-tab', { tabId: current.activeTabId });
        }
    });

    try {
        bridge.onState(function (state) { applyState(state); });
    } catch (err) { /* pushes are best-effort */ }
})();
