/* ROUND 65 retention / sound template picker. Plain DOM, no framework, no network.
 * Reads window.VPRetentionTemplates (retention-templates.data.js) and renders the
 * four additive families. Existing source gallery stays byte-for-byte unchanged. */
(function (global) {
    'use strict';
    var API = {};
    var STYLE = 'rg-scope';

    function data() {
        var d = global && global.VPRetentionTemplates;
        return d && Array.isArray(d.order) && d.families ? d : null;
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
    }

    function label(d, id) { return (d.labels && d.labels[id]) || id; }

    function badge(compat) {
        var cls = compat === 'needs-renderer-work' ? 'rg-badge-warn'
            : compat === 'prompt-only' ? 'rg-badge-prompt' : 'rg-badge-native';
        var text = compat === 'needs-renderer-work' ? 'Needs renderer work'
            : compat === 'prompt-only' ? 'Prompt intent' : 'Native';
        return '<span class="rg-badge ' + cls + '">' + esc(text) + '</span>';
    }

    function render(host, options) {
        var d = data();
        if (!host || !d) return false;
        var opts = options || {};
        var active = opts.family || d.order[0];
        if (!d.families[active]) active = d.order[0];
        var templates = d.families[active] || [];
        var tabs = d.order.map(function (id) {
            return '<button type="button" role="tab" class="rg-tab' + (id === active ? ' active' : '') +
                '" data-rg-family="' + esc(id) + '" aria-selected="' + (id === active ? 'true' : 'false') + '">' +
                esc(label(d, id)) + ' <span class="rg-count">' + ((d.families[id] || []).length) + '</span></button>';
        }).join('');
        var cards = templates.map(function (t) {
            var m = (d.meta && d.meta[t.base]) || {};
            return '<button type="button" class="rg-card" data-rg-id="' + esc(t.id) + '" data-rg-family="' + esc(active) + '">' +
                '<span class="rg-card-title">' + esc(t.name) + '</span>' +
                '<span class="rg-card-job">' + esc(m.retention_job || '') + '</span>' +
                '<span class="rg-card-slots">' + esc((m.slots || []).slice(0, 4).join(' · ')) + '</span>' +
                badge(m.compatibility || 'prompt-only') + '</button>';
        }).join('');
        host.innerHTML = '<div class="rg-head"><h3 class="rg-title">Retention &amp; sound templates</h3>' +
            '<p class="rg-hint">First-30-second hooks, open loops and sound-design slots. ' + d.total +
            ' additive recipes; no media is baked in.</p></div>' +
            '<div class="rg-tabs" role="tablist">' + tabs + '</div>' +
            '<div class="rg-grid">' + cards + '</div>';
        host.dataset.rgFamily = active;
        return true;
    }

    function mount(host, options) {
        if (!host) return false;
        if (host.dataset.rgBound === '1') return render(host, options);
        host.dataset.rgBound = '1';
        var opts = options || {};
        host.addEventListener('click', function (event) {
            var target = event.target;
            var tab = target && target.closest ? target.closest('[data-rg-family]') : null;
            if (!tab) return;
            var family = tab.getAttribute('data-rg-family');
            var card = target.closest('[data-rg-id]');
            if (card && family && data() && data().families[family]) {
                var id = card.getAttribute('data-rg-id');
                if (typeof opts.onPick === 'function') opts.onPick(family, id);
                return;
            }
            if (family && data() && data().families[family]) {
                render(host, Object.assign({}, opts, { family: family }));
                if (typeof opts.onFamily === 'function') opts.onFamily(family);
            }
        });
        return render(host, opts);
    }

    API.mount = mount;
    API.render = render;
    API.data = data;
    if (global) global.VPRetentionGallery = API;
})(typeof window !== 'undefined' ? window : null);
