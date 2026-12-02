/**
 * VidPulse anti-detect Extensions manager controller.
 * Talks only to window.adExtensionManager (send / onState / getWindowId).
 * All dynamic text is written with textContent; nothing is logged. Only data
 * supplied by the engine (extension name/version/path, root, exportedPath) is
 * shown to the user.
 */
(function () {
    'use strict';

    var bridge = window.adExtensionManager;
    var byId = function (id) { return document.getElementById(id); };
    var listHost = byId('ad-ext-list');
    var emptyEl = byId('ad-ext-empty');
    var statusEl = byId('ad-ext-status');
    var rootEl = byId('ad-ext-root');
    var titleEl = byId('ad-ext-title');
    var addBtn = byId('ad-ext-add');
    var importZipBtn = byId('ad-ext-import-zip');
    var refreshBtn = byId('ad-ext-refresh');

    var setStatus = function (message, isError) {
        if (!statusEl) return;
        statusEl.textContent = message || '';
        statusEl.classList.toggle('is-error', !!isError);
    };

    // The engine may pass the profile label as a URL parameter. Fall back to
    // a generic label when it is absent.
    var profileName = 'Profile';
    try {
        var search = String(window.location.search || '').replace(/^\?/, '');
        search.split('&').forEach(function (pair) {
            var idx = pair.indexOf('=');
            if (idx < 0) return;
            var key;
            var value;
            try {
                key = decodeURIComponent(pair.slice(0, idx));
                value = decodeURIComponent(pair.slice(idx + 1));
            } catch (err) { return; }
            if ((key === 'profile' || key === 'profileName') && value) profileName = value;
        });
    } catch (err) { /* keep the fallback label */ }

    var heading = 'Extensions — ' + profileName;
    if (titleEl) titleEl.textContent = heading;
    document.title = heading;

    var current = { extensions: [], root: '', error: '' };
    // One command at a time. `active` is the meta for the in-flight command;
    // `finished` makes completion idempotent so a direct result and a state
    // push can never double-report or leave a stale busy state.
    var active = null;
    var TIMEOUT_MS = 30000;

    var setBusy = function (busy) {
        var b = !!busy;
        if (addBtn) addBtn.disabled = b;
        if (importZipBtn) importZipBtn.disabled = b;
        if (refreshBtn) refreshBtn.disabled = b;
        if (listHost) {
            var controls = listHost.querySelectorAll('.ad-ext-remove, .ad-ext-export');
            for (var i = 0; i < controls.length; i++) controls[i].disabled = b;
        }
    };

    if (!bridge || typeof bridge.send !== 'function') {
        setBusy(false);
        setStatus('Extension manager is unavailable.', true);
        return;
    }

    var countMessage = function () {
        var n = current.extensions.length;
        return 'Loaded ' + n + (n === 1 ? ' extension.' : ' extensions.');
    };

    var renderRoot = function () {
        if (!rootEl) return;
        rootEl.textContent = current.root ? ('Extensions folder: ' + current.root) : '';
        rootEl.hidden = !current.root;
    };

    var render = function () {
        if (!listHost) return;
        listHost.textContent = '';
        var items = Array.isArray(current.extensions) ? current.extensions : [];
        if (emptyEl) emptyEl.hidden = items.length > 0;

        items.forEach(function (ext) {
            ext = (ext && typeof ext === 'object') ? ext : {};
            var name = String(ext.name || ext.id || 'Unnamed extension');
            var id = String(ext.id || '');

            var card = document.createElement('div');
            card.className = 'ad-ext-card';

            var main = document.createElement('div');
            main.className = 'ad-ext-card-main';

            var nameRow = document.createElement('div');
            nameRow.className = 'ad-ext-name-row';

            var nameEl = document.createElement('span');
            nameEl.className = 'ad-ext-name';
            nameEl.textContent = name;
            nameEl.title = name;
            nameRow.appendChild(nameEl);

            var state = document.createElement('span');
            state.className = 'ad-ext-state' + (ext.loaded ? ' is-loaded' : '');
            state.textContent = ext.loaded ? 'Loaded' : 'Not loaded';
            nameRow.appendChild(state);
            main.appendChild(nameRow);

            var meta = document.createElement('div');
            meta.className = 'ad-ext-meta';
            meta.textContent = 'Version ' + (ext.version ? String(ext.version) : '—');
            main.appendChild(meta);

            var path = document.createElement('div');
            path.className = 'ad-ext-path';
            path.textContent = ext.path ? String(ext.path) : '';
            path.title = path.textContent;
            main.appendChild(path);

            card.appendChild(main);

            var actions = document.createElement('div');
            actions.className = 'ad-ext-card-actions';

            var exportBtn = document.createElement('button');
            exportBtn.type = 'button';
            exportBtn.className = 'ad-ext-export';
            exportBtn.textContent = 'Export';
            exportBtn.title = 'Export ' + name;
            exportBtn.setAttribute('aria-label', 'Export ' + name);
            exportBtn.disabled = !!(active && active.busy);
            exportBtn.addEventListener('click', function () { doExport(ext); });
            actions.appendChild(exportBtn);

            var remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'ad-ext-remove';
            remove.textContent = 'Remove';
            remove.title = 'Remove ' + name;
            remove.setAttribute('aria-label', 'Remove ' + name);
            remove.disabled = !!(active && active.busy);
            remove.addEventListener('click', function () { doRemove(ext); });
            actions.appendChild(remove);

            card.appendChild(actions);
            listHost.appendChild(card);
        });
    };

    // Merge list/root data from either a state push or a direct result. A push
    // that omits extensions must not wipe the list we already have.
    var mergeState = function (data) {
        if (!data || typeof data !== 'object') return;
        if (Array.isArray(data.extensions)) current.extensions = data.extensions;
        if (typeof data.root === 'string') current.root = data.root;
        if (typeof data.error === 'string') current.error = data.error;
        else if ('error' in data) current.error = '';
        render();
        renderRoot();
    };

    var extKey = function (ext) {
        if (!ext) return '';
        if (ext.id) return 'id:' + String(ext.id);
        if (ext.path) return 'path:' + String(ext.path);
        return '';
    };

    // Derive the imported extension's name purely from engine-provided data.
    // Explicit name fields win; otherwise use the entry that was not present
    // before the command started. Never fabricate a name from a raw path.
    var importedName = function (meta, data) {
        if (!data || typeof data !== 'object') return '';
        if (typeof data.name === 'string' && data.name) return data.name;
        if (data.extension && typeof data.extension.name === 'string' && data.extension.name) return data.extension.name;
        if (data.added && typeof data.added.name === 'string' && data.added.name) return data.added.name;
        var items = Array.isArray(data.extensions) ? data.extensions : [];
        var before = (meta && meta.beforeKeys) || [];
        for (var i = 0; i < items.length; i++) {
            var key = extKey(items[i]);
            if (key && before.indexOf(key) < 0) return String(items[i].name || 'extension');
        }
        return '';
    };

    var folderFromPath = function (p) {
        var s = String(p || '').replace(/[\\\/]+$/, '');
        var parts = s.split(/[\\\/]/);
        parts.pop();
        while (parts.length && parts[parts.length - 1] === '') parts.pop();
        return parts.length ? parts[parts.length - 1] : s;
    };

    var verb = function (action) {
        var verbs = {
            list: 'load', add: 'add', 'import-zip': 'import', export: 'export', remove: 'remove'
        };
        return verbs[action] || action;
    };

    var defaultSuccessMessage = function (action) {
        if (action === 'list') return countMessage();
        if (action === 'add' || action === 'import-zip') return 'Imported extension.';
        if (action === 'export') return 'Export complete.';
        if (action === 'remove') return 'Removed extension.';
        return 'Done.';
    };

    // Interpret a result or a push into a terminal status message.
    var outcomeInfo = function (data, meta) {
        var out = { message: '', isError: false, final: false };
        if (!data || typeof data !== 'object') return out;

        if (data.cancelled === true || data.code === 'E_CANCELLED') {
            out.message = 'Cancelled.';
            out.final = true;
            return out;
        }
        if (data.ok === false || data.error) {
            var detail = '';
            if (typeof data.error === 'string' && data.error) detail = data.error;
            else if (typeof data.message === 'string' && data.message) detail = data.message;
            else if (data.error && typeof data.error === 'object') detail = String(data.error.message || '');
            detail = detail.replace(/[.!?]+$/, '');
            out.message = 'Could not ' + verb(meta ? meta.action : 'complete') + ' extension' +
                (detail ? ': ' + detail : '') + '.';
            out.isError = true;
            out.final = true;
            return out;
        }

        if (meta) {
            if (meta.action === 'export' && typeof data.exportedPath === 'string' && data.exportedPath) {
                out.message = 'Exported to ' + folderFromPath(data.exportedPath) + '.';
                out.final = true;
                return out;
            }
            if (meta.action === 'add' || meta.action === 'import-zip') {
                var name = importedName(meta, data);
                out.message = name ? ('Imported ' + name + '.') : 'Imported extension.';
                out.final = true;
                return out;
            }
            if (meta.action === 'remove') {
                out.message = meta.name ? ('Removed ' + meta.name + '.') : 'Removed extension.';
                out.final = true;
                return out;
            }
        }
        if (typeof data.message === 'string' && data.message) {
            out.message = data.message;
            out.final = true;
        }
        return out;
    };

    // Convergence point for direct results and state pushes. The first
    // authoritative signal finishes the command; later signals only refresh
    // the list and never clobber the final status.
    var finish = function (signal, fromResult) {
        mergeState(signal);
        var meta = active;

        if (!meta || meta.finished) {
            // No in-flight command: a spontaneous push or a late duplicate.
            if (signal && (signal.error || signal.cancelled === true || signal.ok === false)) {
                var info = outcomeInfo(signal, null);
                setStatus(info.message, info.isError);
            }
            return;
        }

        var outcome = outcomeInfo(signal, meta);
        var hasExplicitOutcome = !!signal && (
            signal.ok === true || signal.ok === false ||
            !!signal.error || signal.cancelled === true ||
            (typeof signal.message === 'string' && !!signal.message) ||
            (typeof signal.exportedPath === 'string' && !!signal.exportedPath) ||
            (typeof signal.name === 'string' && !!signal.name)
        );
        // A bare state push only keeps the list in sync; the direct result
        // carries the authoritative message. Treat it as provisional so a
        // later result can still set the imported name or exported folder.
        var isPlainPush = !fromResult && !hasExplicitOutcome;

        if ((outcome.final && !isPlainPush) || fromResult ||
            (isPlainPush && meta.action === 'list')) {
            meta.finished = true;
            if (meta.timeoutId) clearTimeout(meta.timeoutId);
            setBusy(false);
            setStatus(outcome.message || defaultSuccessMessage(meta.action), outcome.isError);
            if (active === meta) active = null;
            return;
        }

        // Provisional completion: re-enable the buttons but leave room for a
        // richer direct result to set the final text.
        if (signal && signal.busy === false) {
            setBusy(false);
            meta.busy = false;
            setStatus(isPlainPush ? 'Working…' : (outcome.message || 'Working…'), false);
        }
    };

    var startCommand = function (action, opts) {
        opts = opts || {};
        var meta = {
            action: action,
            name: opts.name || '',
            beforeKeys: [],
            busy: true,
            finished: false,
            timeoutId: null
        };
        if (Array.isArray(opts.beforeKeys)) {
            meta.beforeKeys = opts.beforeKeys.slice();
        } else if (Array.isArray(current.extensions)) {
            meta.beforeKeys = current.extensions.map(extKey);
        }
        active = meta;
        setBusy(true);
        setStatus(opts.start || 'Working…', false);
        meta.timeoutId = setTimeout(function () {
            if (active === meta && !meta.finished) {
                meta.finished = true;
                setBusy(false);
                setStatus('Extension manager timed out. Please try again.', true);
                active = null;
            }
        }, TIMEOUT_MS);
        return meta;
    };

    var doSend = function (action, payload) {
        var result;
        try {
            result = bridge.send(action, payload || {});
        } catch (err) {
            finish({ ok: false, message: 'Extension manager is unavailable.' }, true);
            return;
        }
        if (result && typeof result.then === 'function') {
            result.then(function (res) { finish(res, true); },
                function (err) {
                    var detail = (err && (err.message || err.error)) ? String(err.message || err.error) : '';
                    finish({ ok: false, message: detail }, true);
                });
        } else {
            finish(result, true);
        }
    };

    var before = function () {
        return Array.isArray(current.extensions) ? current.extensions.map(extKey) : [];
    };

    var doAdd = function () {
        startCommand('add', { start: 'Choose an extension folder…', beforeKeys: before() });
        doSend('add', {});
    };

    var doImportZip = function () {
        startCommand('import-zip', { start: 'Choose a .zip file…', beforeKeys: before() });
        doSend('import-zip', {});
    };

    var doRemove = function (ext) {
        if (!ext) return;
        var name = String(ext.name || 'extension');
        startCommand('remove', { start: 'Removing ' + name + '…', name: name });
        doSend('remove', ext.id ? { id: ext.id } : { path: ext.path });
    };

    var doExport = function (ext) {
        if (!ext || !ext.id) return;
        var name = String(ext.name || 'extension');
        startCommand('export', { start: 'Exporting ' + name + '…', name: name });
        doSend('export', { id: ext.id });
    };

    var doList = function () {
        startCommand('list', { start: 'Loading extensions…' });
        doSend('list', {});
    };

    if (addBtn) addBtn.addEventListener('click', doAdd);
    if (importZipBtn) importZipBtn.addEventListener('click', doImportZip);
    if (refreshBtn) refreshBtn.addEventListener('click', doList);

    try {
        bridge.onState(function (state) { finish(state, false); });
    } catch (err) {
        setBusy(false);
        setStatus('Extension manager is unavailable.', true);
        return;
    }

    doList();
})();
