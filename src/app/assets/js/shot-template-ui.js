/* VidPulse — shared shot-template preview + picker.
 * Data comes from window.SHOT_TEMPLATES. No framework, no network, no media assets
 * beyond the existing motion-sample.svg. Previews are rendered from template data,
 * matching the videosprint gallery's "live preview" idea without copying its React code.
 */
(function () {
    'use strict';

    var API = window.ShotTemplateUI || (window.ShotTemplateUI = {});
    var scopes = {};

    function esc(value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/[&<>"']/g, function (c) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
            });
    }
    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function catalog() {
        var data = window.SHOT_TEMPLATES;
        return data && Array.isArray(data.templates) && Array.isArray(data.categories)
            ? data : { categories: [], templates: [] };
    }
    function categories() { return catalog().categories || []; }
    function label(id) {
        var list = categories();
        for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].label || list[i].id;
        return str(id) || 'Templates';
    }
    function templatesFor(category) {
        return (catalog().templates || []).filter(function (t) { return t && t.category === category; });
    }
    /** Catalogue size — the single source of truth for "how many templates". */
    function count() { return (catalog().templates || []).length; }

    /* Round 23: previews are the default. `mode:'select'` is the explicit opt-in
       used by the legacy Create Video picker; callers that still pass a `selected`
       map are treated as that picker so no existing behaviour is silently lost. */
    function renderMode(opts) {
        if (opts.mode === 'select' || opts.mode === 'preview') return opts.mode;
        return opts.selected && typeof opts.selected === 'object' ? 'select' : 'preview';
    }
    function baseOf(t) { return str(t && t.base).toLowerCase().split('|')[0] || 'auto'; }
    function variantIndex(t) {
        var n = Number(t && t.variant);
        return isFinite(n) && n >= 0 ? Math.floor(n) % 5 : 0;
    }
    function motionKind(t) {
        var b = baseOf(t);
        if (/^(zoomout|pull|pullslow|pullfast|pullultra|pullleft|pullright|zoomback|kenburnsrev)/.test(b)) return 'out';
        if (/^(zoomin|push|pushslow|pushfast|pushultra|pushleft|pushright|cranepush|dronepush|rushforward|speedramp|snapzoom|stepzoom|vertigo|kenburns)/.test(b)) return 'in';
        if (/panleft|dollyleft|orbitleft|tracking|reveal|glide|backdolly/.test(b)) return 'left';
        if (/panright|dollyright|orbitright|follow|telepan|whipin/.test(b)) return 'right';
        if (/panup|craneup|lowtiltup|rise/.test(b)) return 'up';
        if (/pandown|cranedown|escalator|sink/.test(b)) return 'down';
        if (/rotate|roll|spiral|nightrotate|dutch|tilt|whiptilt/.test(b)) return 'rotate';
        if (/handheld|walk|quake|wobble|shake/.test(b)) return 'shake';
        if (/punch|heartbeat|settle|rackfocus/.test(b)) return 'punch';
        if (/diag|sweep|skew|corner(tl|tr|bl|br)|aerialorbit|topdown/.test(b)) return 'diag';
        if (/breathe|float|sway|drift|parallax|shoulder|bounce/.test(b)) return 'breathe';
        return 'in';
    }
    function lookKind(t) {
        var b = baseOf(t);
        if (/^(bw|noir|mono)/.test(b)) return 'bw';
        if (/sepia|archive|vhs|faded/.test(b)) return 'sepia';
        if (/cold|winter|clinical|fluoro/.test(b)) return 'cold';
        if (/teal|nightcity|dusk|velvet|goldnight|sunset/.test(b)) return 'teal';
        if (/warm|golden|mediterranean|arid/.test(b)) return 'warm';
        if (/neon|matrix|infrared|vibrant/.test(b)) return 'neon';
        if (/softfocus|pastel|netflix/.test(b)) return 'soft';
        return 'color';
    }
    function shortName(name) {
        var s = str(name);
        return s.length > 30 ? s.slice(0, 29) + '…' : s;
    }
    function chip(text, cls) { return '<span class="stg-chip ' + str(cls || '') + '">' + esc(text) + '</span>'; }

    function overlayFor(t) {
        var cat = str(t && t.category), b = baseOf(t);
        if (cat === 'map_animations') {
            return '<div class="stg-map" aria-hidden="true"><span class="stg-map-route"></span>' +
                chip('FRANCE') + chip('RUSSIA', 'stg-chip-alt') + '</div>';
        }
        if (cat === 'film_looks') return '<div class="stg-look-tag" aria-hidden="true">' + esc(shortName(t.name)) + '</div>';
        if (cat === 'camera_motion') return '<div class="stg-motion-tag" aria-hidden="true">' + esc(b.replace(/[_-]/g, ' ')) + '</div>';
        if (cat === 'titles') {
            var titleClass = /serif|chapter|quote/.test(b) ? 'serif' : /mono|typewriter/.test(b) ? 'mono'
                : /caps|impact|bar/.test(b) ? 'caps' : /outline/.test(b) ? 'outline' : /shadow/.test(b) ? 'shadow' : 'plain';
            return '<div class="stg-title stg-title-' + titleClass + '" aria-hidden="true">A SYSTEM OLDER THAN CANADA</div>';
        }
        if (cat === 'on_screen_text') {
            var captionClass = /lower|subtitle|frost/.test(b) ? 'lower' : /top|kicker|banner/.test(b) ? 'top'
                : /quote/.test(b) ? 'quote' : /side/.test(b) ? 'side' : /pill|highlight/.test(b) ? 'pill' : 'center';
            return '<div class="stg-caption stg-caption-' + captionClass + '" aria-hidden="true">Working at 40 below</div>';
        }
        if (cat === 'transitions') {
            return '<div class="stg-transition stg-transition-' + esc(b) + '" aria-hidden="true"><span></span><span></span></div>';
        }
        if (cat === 'animated_graphics') {
            var g = /vignette|letterbox|scan|grid|progress|particles|rings|confetti|rays|hud|wave/.test(b) ? b : 'grid';
            return '<div class="stg-graphic stg-graphic-' + esc(g) + '" aria-hidden="true"></div>';
        }
        // Shot layouts: distinct composition, not a generic glyph.
        var parts = '<div class="stg-overlay stg-layout-' + esc(b) + '" aria-hidden="true">';
        if (/^full|docfull|minimal/.test(b)) {
            parts += chip('FULL BLEED');
        } else if (/^title|doctitle|bigword|chapter/.test(b)) {
            parts += '<strong>THE LONG NIGHT</strong><span>Northern Ontario</span>';
        } else if (/badge|location|stamp/.test(b)) {
            parts += chip('40° BELOW');
        } else if (/compare|split|window|sidebar/.test(b)) {
            parts += '<span>Compact system</span><span>Septic tank</span>';
        } else if (/timeline|chart|ranking|listicle/.test(b)) {
            parts += chip('1857') + chip('1859') + chip('1860', 'stg-chip-alt');
        } else if (/icons|process/.test(b)) {
            parts += chip('SETTLE') + chip('DRAIN') + chip('SOIL');
        } else if (/stat|redstat|big/.test(b)) {
            parts += '<strong>-40°</strong><span>below zero</span>';
        } else if (/headline|news|headlinebar/.test(b)) {
            parts += chip('BREAKING') + '<span>Ontario approves new standard</span>';
        } else if (/quote|quotecard/.test(b)) {
            parts += '<em>“Built to survive the winter.”</em><span>Lead engineer</span>';
        } else if (/list|numbered/.test(b)) {
            parts += '<span>01 No tank to pump</span><span>02 Smaller footprint</span>';
        } else if (/terminal|code/.test(b)) {
            parts += chip('sensor.log') + '<span>flow: 2.4 L/min</span>';
        } else if (/pip|picture/.test(b)) {
            parts += chip('INSIDE THE SYSTEM');
        } else if (/lowerthird/.test(b)) {
            parts += '<span>Dr. Jean Mouras</span><small>Inventor, 1860</small>';
        } else if (/subtitle|boxcaption/.test(b)) {
            parts += '<span>Inside, the unit grabs the hard minerals out of your water</span>';
        } else if (/kinetic/.test(b)) {
            parts += '<strong>Not a better tank.</strong><strong>A replacement.</strong>';
        } else {
            parts += chip(shortName(t.name).split(' · ')[0]);
        }
        return parts + '</div>';
    }

    /** A truthful, compact 16:9 preview rendered from catalogue data. */
    function renderPreview(template) {
        var t = template || {};
        var cat = str(t.category);
        var b = baseOf(t);
        return '<div class="stg-frame" data-category="' + esc(cat) + '" data-base="' + esc(b) +
            '" data-motion="' + esc(motionKind(t)) + '" data-look="' + esc(lookKind(t)) + '" aria-hidden="true">' +
            '<div class="stg-frame-media"></div>' + overlayFor(t) + '</div>';
    }

    function directionFrom(choices) {
        var chosen = choices || {};
        var out = [];
        categories().forEach(function (cat) {
            var t = chosen[cat.id];
            if (t && (t.name || t.id)) out.push(label(cat.id) + ': ' + str(t.name || t.id));
        });
        return out.join(' · ');
    }

    function stateFor(scope) {
        if (!scopes[scope]) {
            var cats = categories();
            scopes[scope] = {
                category: cats.length ? cats[0].id : '',
                query: '',
                limit: 12,
                selected: {}
            };
        }
        return scopes[scope];
    }
    function setScopeState(scope, patch) {
        var s = stateFor(scope);
        if (!patch) return s;
        Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
        return s;
    }
    function getScopeState(scope) { return stateFor(scope); }

    function filtered(state) {
        var q = str(state.query).toLowerCase().trim();
        return templatesFor(state.category).filter(function (t) {
            if (!q) return true;
            return (str(t.name) + ' ' + str(t.base) + ' ' + str(t.category) + ' ' + label(t.category)).toLowerCase().indexOf(q) >= 0;
        });
    }

    function renderTabs(scope, state) {
        return '<div class="stg-tabs" role="tablist" aria-label="Template categories">' + categories().map(function (cat) {
            var on = cat.id === state.category;
            var count = templatesFor(cat.id).length;
            return '<button type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') +
                '" class="stg-tab' + (on ? ' active' : '') + '" data-stg-action="category" data-category="' + esc(cat.id) + '">' +
                '<span>' + esc(cat.label || cat.id) + '</span><small>' + count + '</small></button>';
        }).join('') + '</div>';
    }

    function renderCard(scope, t, state) {
        var previewOnly = state.mode !== 'select';
        var current = state.selected && state.selected[state.category];
        var picked = !previewOnly && !!current && str(current.id) === str(t.id);
        var name = str(t.name || t.id);
        return '<article class="stg-card stg-v-' + variantIndex(t) + (picked ? ' is-selected' : '') +
            (previewOnly ? ' stg-preview-only' : '') +
            '" data-template="' + esc(t.id) + '" data-category="' + esc(t.category) + '">' +
            '<button type="button" class="stg-preview-toggle" data-stg-action="preview" data-template="' + esc(t.id) +
            '" aria-label="Preview ' + esc(name) + '">' + renderPreview(t) +
            '<span class="stg-play" aria-hidden="true"><i data-lucide="play"></i></span>' +
            '<span class="stg-pause" aria-hidden="true"><i data-lucide="pause"></i></span></button>' +
            '<div class="stg-card-info"><strong title="' + esc(name) + '">' + esc(name) + '</strong>' +
            '<small>' + esc(label(t.category)) + '</small></div>' +
            (previewOnly ? '' : '<button type="button" class="stg-choose" data-stg-action="pick" data-template="' +
                esc(t.id) + '" aria-pressed="' + (picked ? 'true' : 'false') + '">' +
                (picked ? '<i data-lucide="check"></i>Selected' : 'Use') + '</button>') + '</article>';
    }

    function renderBody(root, options, focusSelector) {
        var scope = root.getAttribute('data-stg-scope') || 'default';
        var state = stateFor(scope);
        var list = filtered(state);
        var shown = list.slice(0, state.limit);
        var head = root.querySelector('.stg-head-block');
        if (head) head.innerHTML = renderTabs(scope, state) + renderSearch(scope, state) +
            renderCountLine() + renderStatus(scope, state, list);
        var grid = root.querySelector('.stg-grid');
        if (grid) {
            grid.innerHTML = shown.length ? shown.map(function (t) { return renderCard(scope, t, state); }).join('')
                : '<div class="stg-empty" role="status">No template matches that search. Try a shorter name.</div>';
        }
        var more = root.querySelector('.stg-more-wrap');
        if (more) more.innerHTML = list.length > shown.length
            ? '<button type="button" class="stg-more" data-stg-action="more">Show ' + Math.min(12, list.length - shown.length) +
              ' more templates <i data-lucide="chevron-down"></i></button>' : '';
        if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons({ root: root });
        if (focusSelector) {
            var el = root.querySelector(focusSelector);
            if (el && typeof el.focus === 'function') el.focus();
        }
    }

    function renderSearch(scope, state) {
        return '<label class="stg-search"><span class="stg-label">Search ' + esc(label(state.category)) + '</span>' +
            '<input id="stg-' + esc(scope) + '-search" class="stg-search-input" type="search" value="' + esc(state.query) +
            '" placeholder="Try Full Bleed, Ken Burns, Noir" autocomplete="off" /></label>';
    }
    function renderStatus(scope, state, list) {
        return '<p class="stg-status" role="status">Showing ' + Math.min(state.limit, list.length) + ' of ' +
            list.length + ' ' + esc(label(state.category).toLowerCase()) + '</p>';
    }
    function renderCountLine() {
        return '<p class="stg-count" role="status"><strong>' + count() + '</strong> ready-made templates in the library</p>';
    }

    /**
     * Returns gallery markup. Default mode is 'preview': preview-only cards, a
     * visible catalogue count, and no manual pick affordances. Pass
     * `{ mode: 'select' }` to opt into the legacy Create Video picker.
     */
    function renderGallery(options) {
        var opts = options || {};
        var scope = str(opts.scope || 'default');
        var mode = renderMode(opts);
        var state = setScopeState(scope, opts.state || {});
        state.mode = mode;
        if (opts.selected && typeof opts.selected === 'object') state.selected = opts.selected;
        var list = filtered(state);
        var shown = list.slice(0, state.limit);
        var caption = esc(opts.caption || (mode === 'preview'
            ? 'Preview the catalogue looks. Templates are chosen automatically for each scene.'
            : 'Preview a look, then choose one per category.'));
        // In Create Video the parent section already says “Shot templates”; avoid a second heading.
        var intro = opts.compact
            ? '<div class="stg-intro"><p class="stg-caption">' + caption + '</p></div>'
            : '<div class="stg-intro"><h3 class="stg-heading">' + esc(opts.heading || 'Shot templates') + '</h3>' +
              '<p class="stg-caption">' + caption + '</p></div>';
        return '<section class="stg-root stg-mode-' + mode + (opts.compact ? ' stg-compact' : '') +
            '" data-stg-scope="' + esc(scope) + '">' +
            intro +
            '<div class="stg-head-block">' + renderTabs(scope, state) + renderSearch(scope, state) +
            renderCountLine() + renderStatus(scope, state, list) + '</div>' +
            '<div class="stg-grid" id="stg-' + esc(scope) + '-grid">' + (shown.length ? shown.map(function (t) {
                return renderCard(scope, t, state);
            }).join('') : '<div class="stg-empty" role="status">No template matches that search. Try a shorter name.</div>') + '</div>' +
            '<div class="stg-more-wrap">' + (list.length > shown.length
                ? '<button type="button" class="stg-more" data-stg-action="more">Show ' + Math.min(12, list.length - shown.length) +
                  ' more templates <i data-lucide="chevron-down"></i></button>' : '') + '</div>' +
            '<p class="stg-footnote">' + (mode === 'preview'
                ? 'Previews play only when you press Preview. No selection is needed — templates are applied automatically.'
                : 'Previews play only when you press Preview. “Use” selects a template for that category.') + '</p>' +
            '</section>';
    }

    function stopPreviews(root) {
        var cards = root.querySelectorAll('.is-playing');
        for (var i = 0; i < cards.length; i++) cards[i].classList.remove('is-playing');
        var btns = root.querySelectorAll('[data-stg-action="preview"]');
        for (var j = 0; j < btns.length; j++) {
            var labelText = str(btns[j].getAttribute('aria-label'));
            if (labelText.indexOf('Stop ') === 0) btns[j].setAttribute('aria-label', 'Preview ' + labelText.slice(5).replace(/^preview\s+/i, ''));
        }
    }
    function togglePreview(root, btn) {
        var card = btn.closest('.stg-card, .ah-template-card') || btn.parentElement;
        var playing = card.classList.contains('is-playing');
        stopPreviews(root);
        if (!playing) {
            card.classList.add('is-playing');
            var name = str(card.getAttribute('data-template') || 'template');
            btn.setAttribute('aria-label', 'Stop preview ' + name);
        }
    }

    /** Full delegated binding for the Create Video picker. */
    function bind(root, options) {
        if (!root) return function () {};
        var opts = options || {};
        var scope = root.getAttribute('data-stg-scope') || str(opts.scope || 'default');
        root.setAttribute('data-stg-scope', scope);
        if (root.dataset.stgBound === '1') return function () {};
        root.dataset.stgBound = '1';

        function onClick(e) {
            var actionEl = e.target && e.target.closest ? e.target.closest('[data-stg-action]') : null;
            if (!actionEl || !root.contains(actionEl)) return;
            var action = actionEl.getAttribute('data-stg-action');
            var state = stateFor(scope);
            if (action === 'preview') {
                e.preventDefault();
                togglePreview(root, actionEl);
                return;
            }
            if (action === 'category') {
                e.preventDefault();
                var cat = str(actionEl.getAttribute('data-category'));
                setScopeState(scope, { category: cat, query: '', limit: 12 });
                renderBody(root, opts, '[data-stg-action="category"][data-category="' + cat + '"]');
                if (typeof opts.onCategory === 'function') opts.onCategory(cat);
                return;
            }
            if (action === 'more') {
                e.preventDefault();
                state.limit += 12;
                renderBody(root, opts, '[data-stg-action="more"]');
                return;
            }
            if (action === 'pick') {
                e.preventDefault();
                var t = str(actionEl.getAttribute('data-template'));
                var found = templatesFor(state.category).filter(function (x) { return str(x.id) === t; })[0] || null;
                if (!found) return;
                state.selected[state.category] = found;
                renderBody(root, opts, '[data-stg-action="pick"][data-template="' + t + '"]');
                if (typeof opts.onPick === 'function') opts.onPick(state.category, found);
            }
        }
        function onInput(e) {
            if (!e.target || !e.target.classList || !e.target.classList.contains('stg-search-input')) return;
            stateFor(scope).query = e.target.value || '';
            stateFor(scope).limit = 12;
            renderBody(root, opts, '#stg-' + scope + '-search');
            var input = root.querySelector('#stg-' + scope + '-search');
            if (input) {
                input.focus();
                try { input.setSelectionRange(input.value.length, input.value.length); } catch (_) {}
            }
        }
        root.addEventListener('click', onClick);
        root.addEventListener('input', onInput);
        return function () {
            root.removeEventListener('click', onClick);
            root.removeEventListener('input', onInput);
            root.dataset.stgBound = '0';
        };
    }

    /** Preview-only binding for Autopilot: existing home-* bridge handles pick/search/category. */
    function bindPreviews(root) {
        if (!root || root.dataset.stgPreviewBound === '1') return function () {};
        root.dataset.stgPreviewBound = '1';
        function onClick(e) {
            var btn = e.target && e.target.closest ? e.target.closest('[data-stg-action="preview"]') : null;
            if (!btn || !root.contains(btn)) return;
            e.preventDefault();
            e.stopPropagation();
            togglePreview(root, btn);
        }
        root.addEventListener('click', onClick, true);
        return function () { root.removeEventListener('click', onClick, true); root.dataset.stgPreviewBound = '0'; };
    }

    API.catalog = catalog;
    API.categories = categories;
    API.label = label;
    API.templatesFor = templatesFor;
    API.count = count;
    API.directionFrom = directionFrom;
    API.renderPreview = renderPreview;
    API.renderGallery = renderGallery;
    API.bind = bind;
    API.bindPreviews = bindPreviews;
    API.setScopeState = setScopeState;
    API.getScopeState = getScopeState;
}());
