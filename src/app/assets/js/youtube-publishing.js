/**
 * VidPulse desktop: YouTube Publishing pane.
 * Owns everything inside #yt-root (inside #view-youtube). Talks to the main
 * process only via window.electronAPI.youtube* methods named in CONTRACT.md.
 * Every value coming from an IPC result is escaped before it reaches innerHTML.
 */
(function () {
    'use strict';

    let loading = false;
    let progressUnsub = null;
    let refreshTimer = null;
    let lastStatus = null;
    let lastItems = [];
    let escapeBound = false;
    let lastFocus = null;
    let destinationDefaultsSeeded = false;

    const VISIBILITY_OPTIONS = [
        ['private', 'Private'], ['unlisted', 'Unlisted'], ['public', 'Public']
    ];

    const $ = (id) => document.getElementById(id);
    const $$ = (selector) => Array.prototype.slice.call(document.querySelectorAll(selector));
    const api = () => window.electronAPI || {};

    function esc(value) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(value);
        if (value === null || value === undefined) return '';
        return String(value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    }

    function toast(kind, message) {
        const T = window.Toast;
        if (T && typeof T[kind] === 'function') T[kind](esc(message));
    }

    function icons() {
        if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
    }

    function call(name) {
        const args = Array.prototype.slice.call(arguments, 1);
        if (typeof api()[name] !== 'function') {
            return Promise.reject(new Error(name + ' is not available in this build.'));
        }
        try { return Promise.resolve(api()[name].apply(api(), args)); } catch (e) { return Promise.reject(e); }
    }

    // Returns raw text. textContent sinks use it directly; innerHTML/toast sinks
    // escape once at the boundary. Escaping here caused visible &amp;#039; text.
    function reason(value, fallback) {
        if (value && typeof value === 'object' && value.error) return String(value.error);
        if (value && typeof value === 'object' && typeof value.message === 'string' && value.message) return value.message;
        if (typeof value === 'string' && value) return value;
        return fallback || 'Unknown error';
    }

    function setStatus(message, kind) {
        const box = $('yt-status');
        if (!box) return;
        box.textContent = message || '';
        box.classList.remove('is-error', 'is-ok');
        if (kind) box.classList.add(kind);
    }

    function setModalStatus(message, kind) {
        const box = $('yt-oauth-status');
        if (!box) return;
        box.textContent = message || '';
        box.classList.remove('is-error', 'is-ok');
        if (kind) box.classList.add(kind);
    }

    function stateColor(state) {
        switch (String(state)) {
            case 'done': return '#22c55e';
            case 'failed': return '#ef4444';
            case 'uploading': return '#3b82f6';
            case 'scheduled': return '#a855f7';
            case 'connected': return '#22c55e';
            case 'not connected': return '#9ca3af';
            case 'cancelled': return '#6b7280';
            default: return '#f59e0b';
        }
    }

    function stateBadge(state) {
        const value = String(state || 'queued');
        return `<span class="badge" style="color:${stateColor(value)};border:1px solid ${stateColor(value)}55">${esc(value)}</span>`;
    }

    function formatDate(value) {
        if (!value) return '—';
        const date = new Date(value);
        if (isNaN(date.getTime())) return esc(value);
        return esc(date.toLocaleString());
    }

    function safeYoutubeUrl(value) {
        const raw = String(value || '');
        return /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]+$/.test(raw) ? raw : '';
    }

    function progressBar(percent) {
        const value = Math.max(0, Math.min(100, Number(percent) || 0));
        return `<div class="progress-bar-wrapper" style="height:5px;min-width:70px"><div class="progress-bar-fill" style="width:${value}%"></div></div>`;
    }

    function loadingRow(colspan, message) {
        return `<tr><td colspan="${colspan}" style="text-align:center;padding:18px;color:var(--text-secondary)">${esc(message)}</td></tr>`;
    }

    function errorMessage(message) {
        return `<div style="padding:12px;border-radius:8px;color:var(--danger,#ef4444);font-size:.82rem">${esc(message)}</div>`;
    }

    /* ---------------------------------------------------------------- */
    /* Shell                                                             */
    /* ---------------------------------------------------------------- */

    function host() {
        return $('yt-root') || $('view-youtube');
    }

    function ensureShell() {
        const root = host();
        if (!root) return null;
        if ($('yt-shell')) return root;
        root.innerHTML = `
<div id="yt-shell">
    <div class="flex items-center justify-between mb-md flex-wrap gap-sm">
        <div>
            <h2 style="font-size:1.35rem;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px">
                <i data-lucide="youtube" class="icon-md" style="color:#ef4444"></i> YouTube Publishing
            </h2>
            <p style="color:var(--text-secondary);font-size:.8rem;margin-top:2px">
                Upload finished videos from My Jobs. OAuth tokens stay encrypted on this PC; no cookies are used.
            </p>
        </div>
        <div class="flex gap-sm flex-wrap" style="align-items:center">
            <span id="yt-connection-badge" class="badge">Checking…</span>
            <button type="button" class="btn" data-yt-action="refresh"><i data-lucide="refresh-cw" class="icon-xs"></i> Refresh</button>
            <button type="button" class="btn btn-primary" data-yt-action="open-oauth"><i data-lucide="key-round" class="icon-xs"></i> OAuth setup</button>
        </div>
    </div>
    <div id="yt-status" class="vp-quality-error" role="status" aria-live="polite"></div>
    <div id="yt-last-link" style="margin-bottom:12px"></div>

    <div class="card mb-md">
        <div class="card-header"><h3 class="card-title"><i data-lucide="plug-zap" class="icon-sm"></i> Connection</h3></div>
        <div id="yt-connection" style="padding:12px;font-size:.82rem;color:var(--text-secondary)">Loading connection status…</div>
    </div>

    <div class="card mb-md">
        <div class="card-header"><h3 class="card-title"><i data-lucide="list-checks" class="icon-sm"></i> Destinations</h3></div>
        <div style="padding:12px">
            <div style="overflow-x:auto"><table class="data-table"><thead><tr>
                <th>Name</th><th>Status</th><th>Default visibility</th><th>Category</th><th>Tags</th><th>Actions</th>
            </tr></thead><tbody id="yt-destinations"><tr><td colspan="6" style="text-align:center;padding:16px">Loading…</td></tr></tbody></table></div>
            <div class="flex gap-sm flex-wrap" style="align-items:center;margin-top:12px">
                <input id="yt-new-dest-name" class="form-input" type="text" placeholder="New destination name" style="max-width:240px" />
                <button type="button" class="btn" data-yt-action="add-dest"><i data-lucide="plus" class="icon-xs"></i> Add destination</button>
            </div>
        </div>
    </div>

    <div class="card mb-md">
        <div class="card-header"><h3 class="card-title"><i data-lucide="upload-cloud" class="icon-sm"></i> Upload a finished video</h3></div>
        <div style="padding:12px">
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px">
                <div>
                    <label for="yt-job-id" style="font-size:.75rem;color:var(--text-secondary)">Completed job ID</label>
                    <input id="yt-job-id" class="form-input" type="text" list="yt-job-options" placeholder="Job ID from My Jobs" style="width:100%" />
                    <datalist id="yt-job-options"></datalist>
                    <div id="yt-job-hint" style="font-size:.7rem;color:var(--text-muted);margin-top:4px">Loading jobs…</div>
                </div>
                <div>
                    <label for="yt-publish-dest" style="font-size:.75rem;color:var(--text-secondary)">Destination</label>
                    <select id="yt-publish-dest" class="form-select" style="width:100%"><option value="default">default</option></select>
                </div>
                <div>
                    <label for="yt-title" style="font-size:.75rem;color:var(--text-secondary)">Title</label>
                    <input id="yt-title" class="form-input" type="text" maxlength="100" placeholder="Video title" style="width:100%" />
                </div>
                <div>
                    <label for="yt-tags" style="font-size:.75rem;color:var(--text-secondary)">Tags (comma separated)</label>
                    <input id="yt-tags" class="form-input" type="text" placeholder="tag one, tag two" style="width:100%" />
                </div>
                <div>
                    <label for="yt-visibility" style="font-size:.75rem;color:var(--text-secondary)">Visibility</label>
                    <select id="yt-visibility" class="form-select" style="width:100%">
                        <option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option>
                    </select>
                </div>
                <div>
                    <label for="yt-category" style="font-size:.75rem;color:var(--text-secondary)">Category ID</label>
                    <input id="yt-category" class="form-input" type="text" value="22" placeholder="22" style="width:100%" />
                </div>
                <div>
                    <label for="yt-scheduled" style="font-size:.75rem;color:var(--text-secondary)">Schedule (optional)</label>
                    <input id="yt-scheduled" class="form-input" type="datetime-local" style="width:100%" />
                    <div style="font-size:.7rem;color:var(--text-muted);margin-top:4px">Scheduled videos are uploaded as private and published at the chosen time.</div>
                </div>
                <div>
                    <label for="yt-thumbnail" style="font-size:.75rem;color:var(--text-secondary)">Thumbnail path (optional)</label>
                    <input id="yt-thumbnail" class="form-input" type="text" placeholder="Optional image path" style="width:100%" />
                </div>
                <div style="grid-column:1/-1">
                    <label for="yt-description" style="font-size:.75rem;color:var(--text-secondary)">Description</label>
                    <textarea id="yt-description" class="form-input" rows="3" maxlength="5000" style="width:100%"></textarea>
                </div>
            </div>
            <div class="flex gap-sm flex-wrap" style="margin-top:12px">
                <button type="button" class="btn" data-yt-action="test-upload"><i data-lucide="flask-conical" class="icon-xs"></i> Test upload (private by default)</button>
                <button type="button" class="btn btn-primary" data-yt-action="queue-publish"><i data-lucide="send" class="icon-xs"></i> Add to queue</button>
            </div>
        </div>
    </div>

    <div class="card mb-md">
        <div class="card-header"><h3 class="card-title"><i data-lucide="calendar-clock" class="icon-sm"></i> Queue &amp; calendar <span id="yt-queue-counts" style="font-size:.72rem;color:var(--text-muted);font-weight:500"></span></h3></div>
        <div style="padding:12px">
            <div style="overflow-x:auto"><table class="data-table"><thead><tr>
                <th>Created</th><th>Title</th><th>Destination</th><th>State</th><th>Progress</th><th>Scheduled</th><th>YouTube</th><th>Actions</th>
            </tr></thead><tbody id="yt-queue">${loadingRow(8, 'Loading queue…')}</tbody></table></div>
            <div style="font-size:.72rem;text-transform:uppercase;letter-spacing:.08em;color:var(--text-muted);font-weight:700;margin:14px 0 6px">Scheduled</div>
            <div id="yt-calendar" style="font-size:.82rem;color:var(--text-secondary)">Loading schedule…</div>
        </div>
    </div>

    <div class="card">
        <div class="card-header"><h3 class="card-title"><i data-lucide="activity" class="icon-sm"></i> Live upload progress</h3></div>
        <div id="yt-progress" style="padding:12px;font-size:.82rem;color:var(--text-secondary)">Loading progress…</div>
    </div>

    <div class="modal-overlay hidden" id="yt-oauth-modal" role="dialog" aria-modal="true" aria-labelledby="yt-oauth-title">
        <div class="modal" style="max-width:640px;width:94vw">
            <div class="modal-header">
                <h2 class="modal-title" id="yt-oauth-title" style="display:flex;align-items:center;gap:8px"><i data-lucide="key-round" class="icon-md"></i> Google OAuth setup</h2>
                <button type="button" class="modal-close" data-yt-action="close-oauth" aria-label="Close"><i data-lucide="x" class="icon-sm"></i></button>
            </div>
            <div class="modal-body" style="font-size:.82rem;color:var(--text-secondary)">
                <p style="line-height:1.5;margin-bottom:10px">
                    1. In Google Cloud, create an <b>OAuth client ID</b> of type <b>Desktop app</b> and enable the YouTube Data API v3.
                    2. Paste its JSON below. 3. Start sign-in, approve access, then paste the code from your browser's address bar.
                </p>
                <label for="yt-client-json" style="font-size:.75rem">Installed-app client JSON</label>
                <textarea id="yt-client-json" class="form-input" rows="5" placeholder='{"installed":{"client_id":"...","client_secret":"...","redirect_uris":["http://localhost"]}}' style="width:100%;font-family:monospace;font-size:.75rem"></textarea>
                <div class="flex gap-sm flex-wrap" style="margin:10px 0">
                    <button type="button" class="btn" data-yt-action="save-client">Save client only</button>
                    <button type="button" class="btn btn-primary" data-yt-action="start-oauth"><i data-lucide="external-link" class="icon-xs"></i> Start sign-in</button>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">
                    <div>
                        <label for="yt-dest-pick" style="font-size:.75rem">Destination for this account</label>
                        <select id="yt-dest-pick" class="form-select" style="width:100%"><option value="default">default</option></select>
                    </div>
                    <div>
                        <label for="yt-auth-state" style="font-size:.75rem">Sign-in state</label>
                        <input id="yt-auth-state" class="form-input" type="text" readonly style="width:100%" />
                    </div>
                </div>
                <div style="margin-top:10px">
                    <label for="yt-auth-url" style="font-size:.75rem">Consent URL</label>
                    <input id="yt-auth-url" class="form-input" type="text" readonly placeholder="Click Start sign-in to create a link" style="width:100%" />
                    <div class="flex gap-sm flex-wrap" style="margin-top:6px">
                        <button type="button" class="btn" data-yt-action="open-auth-url"><i data-lucide="external-link" class="icon-xs"></i> Open in browser</button>
                        <button type="button" class="btn" data-yt-action="copy-auth-url"><i data-lucide="copy" class="icon-xs"></i> Copy link</button>
                    </div>
                </div>
                <div style="margin-top:10px">
                    <label for="yt-auth-code" style="font-size:.75rem">Authorization code (or paste the full redirect URL)</label>
                    <input id="yt-auth-code" class="form-input" type="text" placeholder="Paste code here" style="width:100%" />
                </div>
                <div class="flex gap-sm flex-wrap" style="margin-top:10px">
                    <button type="button" class="btn btn-primary" data-yt-action="complete-oauth"><i data-lucide="check" class="icon-xs"></i> Complete sign-in</button>
                </div>
                <div id="yt-oauth-status" class="vp-quality-error" role="status" aria-live="polite" style="margin-top:10px"></div>
                <p style="font-size:.7rem;margin-top:10px;line-height:1.5">
                    The client secret and refresh token are encrypted on this PC with Windows secure storage. They are never shown here or sent to VidPulse.
                </p>
            </div>
        </div>
    </div>
</div>`;
        wire(root);
        subscribe();
        icons();
        return root;
    }

    function wire(root) {
        root.addEventListener('click', onClick);
        root.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && event.target && event.target.id === 'yt-auth-code') {
                event.preventDefault();
                completeOAuthFlow();
            }
        });
        if (!escapeBound) {
            document.addEventListener('keydown', (event) => {
                const modal = $('yt-oauth-modal');
                if (!modal || modal.classList.contains('hidden')) return;
                if (event.key === 'Escape') {
                    closeOAuth();
                    return;
                }
                if (event.key !== 'Tab') return;
                const focusable = $$('#yt-oauth-modal button:not([disabled]), #yt-oauth-modal input:not([disabled]), #yt-oauth-modal select:not([disabled]), #yt-oauth-modal textarea:not([disabled])');
                if (!focusable.length) return;
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            });
            escapeBound = true;
        }
        const publishDest = $('yt-publish-dest');
        if (publishDest) {
            publishDest.addEventListener('change', () => applyDestinationDefaults(publishDest.value, lastStatus));
        }
        const jobInput = $('yt-job-id');
        if (jobInput) jobInput.addEventListener('change', () => {
            const titleInput = $('yt-title');
            if (!titleInput || titleInput.value.trim()) return;
            const option = Array.from($$('#yt-job-options option')).find(o => o.value === jobInput.value.trim());
            if (option && option.getAttribute('data-title')) titleInput.value = option.getAttribute('data-title').slice(0, 100);
        });
        const modal = $('yt-oauth-modal');
        if (modal) {
            modal.addEventListener('click', (event) => {
                if (event.target === modal) modal.classList.add('hidden');
            });
        }
    }

    function onClick(event) {
        const button = event.target && event.target.closest ? event.target.closest('[data-yt-action]') : null;
        if (!button) return;
        const action = button.getAttribute('data-yt-action');
        const id = button.getAttribute('data-yt-id') || '';
        switch (action) {
            case 'refresh': load(); break;
            case 'open-oauth': openOAuth(id); break;
            case 'close-oauth': closeOAuth(); break;
            case 'save-client': saveClientOnly(); break;
            case 'start-oauth': startOAuthFlow(); break;
            case 'complete-oauth': completeOAuthFlow(); break;
            case 'open-auth-url': openAuthUrl(); break;
            case 'copy-auth-url': copyAuthUrl(); break;
            case 'add-dest': addDestination(); break;
            case 'save-dest': saveDestination(id); break;
            case 'connect-dest': openOAuth(id); break;
            case 'disconnect-dest': disconnect(id); break;
            case 'test-upload': doTestUpload(); break;
            case 'queue-publish': doPublish(); break;
            case 'q-start': queueAction(id, 'start'); break;
            case 'q-retry': queueAction(id, 'retry'); break;
            case 'q-cancel': queueAction(id, 'cancel'); break;
            case 'q-release': queueAction(id, 'release'); break;
            default: break;
        }
    }

    function subscribe() {
        if (progressUnsub || typeof api().onYoutubeProgress !== 'function') return;
        try {
            progressUnsub = api().onYoutubeProgress(onProgress);
        } catch (e) {
            progressUnsub = null;
        }
    }

    /* ---------------------------------------------------------------- */
    /* Rendering                                                         */
    /* ---------------------------------------------------------------- */

    function renderConnection(status) {
        const badge = $('yt-connection-badge');
        const box = $('yt-connection');
        if (!badge || !box) return;
        const destinations = Array.isArray(status.destinations) ? status.destinations : [];
        const connected = destinations.filter((item) => item && item.connected).length;
        const ready = !!status.ready;
        badge.textContent = ready ? 'Connected' : (status.enabled ? 'Setup needed' : 'Not configured');
        badge.style.color = ready ? '#22c55e' : (status.enabled ? '#f59e0b' : '#9ca3af');
        const counts = status.queueCounts || {};
        box.innerHTML = `
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px">
                <div>OAuth client: <b style="color:#fff">${status.enabled ? 'Saved' : 'Missing'}</b></div>
                <div>Connected channels: <b style="color:#fff">${connected}</b></div>
                <div>Queue: <b style="color:#fff">${esc(counts.total || 0)}</b> item(s)</div>
            </div>
            <div style="margin-top:8px">${ready
                ? 'Ready to upload. Choose a completed job below.'
                : 'Add a Desktop-app OAuth client in OAuth setup, sign in with Google, then upload.'}</div>`;
    }

    function visibilitySelect(selected, field) {
        const current = VISIBILITY_OPTIONS.some((option) => option[0] === String(selected)) ? String(selected) : 'private';
        return `<select class="form-select" data-field="${field}" style="width:100%">` +
            VISIBILITY_OPTIONS.map((option) =>
                `<option value="${option[0]}"${option[0] === current ? ' selected' : ''}>${option[1]}</option>`
            ).join('') + '</select>';
    }

    function renderDestinations(status) {
        const body = $('yt-destinations');
        if (!body) return;
        const destinations = Array.isArray(status.destinations) ? status.destinations : [];
        if (!destinations.length) {
            body.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:18px;color:var(--text-secondary)">
                No destinations yet. Add one below or use OAuth setup to connect the default one.</td></tr>`;
            return;
        }
        body.innerHTML = destinations.map((item) => {
            const settings = item.settings || {};
            const name = item.name || item.id;
            return `<tr data-yt-dest-id="${esc(item.id)}">
                <td><input class="form-input" data-field="name" type="text" value="${esc(name)}" style="min-width:140px" /></td>
                <td>${stateBadge(item.connected ? 'connected' : 'not connected')}${item.email ? `<div style="font-size:.7rem;color:var(--text-muted);margin-top:4px">${esc(item.email)}</div>` : ''}</td>
                <td>${visibilitySelect(settings.visibility || 'private', 'visibility')}</td>
                <td><input class="form-input" data-field="categoryId" type="text" value="${esc(settings.categoryId || '22')}" style="width:80px" /></td>
                <td><input class="form-input" data-field="defaultTags" type="text" value="${esc(settings.defaultTags || '')}" style="min-width:120px" /></td>
                <td style="white-space:nowrap">
                    <button type="button" class="btn" data-yt-action="save-dest" data-yt-id="${esc(item.id)}">Save</button>
                    <button type="button" class="btn" data-yt-action="connect-dest" data-yt-id="${esc(item.id)}">${item.connected ? 'Reconnect' : 'Connect'}</button>
                    ${item.connected ? `<button type="button" class="btn" data-yt-action="disconnect-dest" data-yt-id="${esc(item.id)}">Disconnect</button>` : ''}
                </td>
            </tr>`;
        }).join('');
    }

    function selectedDestination(status, id) {
        const destinations = Array.isArray(status && status.destinations) ? status.destinations : [];
        const wanted = String(id || '');
        return destinations.find((item) => item && item.id === wanted) ||
            destinations.find((item) => item && item.connected) || destinations[0] || null;
    }

    /** Apply a destination's saved defaults only when the user changes destination. */
    function applyDestinationDefaults(id, status) {
        const destination = selectedDestination(status, id);
        const settings = (destination && destination.settings) || {};
        const visibility = $('yt-visibility');
        const tags = $('yt-tags');
        const category = $('yt-category');
        if (visibility && VISIBILITY_OPTIONS.some((option) => option[0] === settings.visibility)) {
            visibility.value = settings.visibility;
        }
        if (tags) tags.value = settings.defaultTags || '';
        if (category) category.value = settings.categoryId || '22';
        destinationDefaultsSeeded = true;
    }

    function renderPublishDestinations(status) {
        const select = $('yt-publish-dest');
        const oauthSelect = $('yt-dest-pick');
        const destinations = Array.isArray(status.destinations) ? status.destinations : [];
        const options = destinations.length
            ? destinations.map((item) => `<option value="${esc(item.id)}">${esc(item.name || item.id)}${item.connected ? '' : ' (not connected)'}</option>`).join('')
            : '<option value="default">default</option>';
        if (select) {
            const previous = select.value;
            select.innerHTML = options;
            if (previous && $$('#yt-publish-dest option').some((option) => option.value === previous)) select.value = previous;
        }
        if (oauthSelect) {
            const previous = oauthSelect.value;
            oauthSelect.innerHTML = options;
            if (previous && $$('#yt-dest-pick option').some((option) => option.value === previous)) oauthSelect.value = previous;
        }
        // A refresh must never overwrite an explicit title/tag/visibility edit.
        // Only empty fields are seeded, from the destination actually selected.
        const destination = selectedDestination(status, select && select.value);
        const settings = (destination && destination.settings) || {};
        const visibility = $('yt-visibility');
        const tags = $('yt-tags');
        const category = $('yt-category');
        if (!destinationDefaultsSeeded) {
            if (visibility && VISIBILITY_OPTIONS.some((option) => option[0] === settings.visibility)) {
                visibility.value = settings.visibility;
            }
            if (tags && settings.defaultTags) tags.value = settings.defaultTags;
            if (category && settings.categoryId) category.value = settings.categoryId;
            destinationDefaultsSeeded = true;
        } else {
            if (tags && !tags.value && settings.defaultTags) tags.value = settings.defaultTags;
            if (category && !category.value && settings.categoryId) category.value = settings.categoryId;
        }
    }

    function renderJobs(jobs, error) {
        const list = $('yt-job-options');
        const hint = $('yt-job-hint');
        const completed = (Array.isArray(jobs) ? jobs : []).filter((job) =>
            job && job.status === 'completed' && job.videoPath
        );
        if (list) {
            list.innerHTML = completed.map((job) =>
                `<option value="${esc(job.id)}" label="${esc(job.title || 'Untitled video')}" data-title="${esc(job.title || '')}"></option>`
            ).join('');
        }
        if (hint) {
            if (error) hint.textContent = 'Could not load completed videos: ' + reason(error, 'Check My Videos and refresh.');
            else hint.textContent = completed.length
                ? `${completed.length} completed video(s) can be uploaded.`
                : 'No completed videos found. Render a video first.';
        }
    }

    function queueRow(item, destinationName) {
        const actions = [];
        const scheduled = item.state === 'scheduled';
        if (item.state === 'queued' || scheduled || item.state === 'failed' || item.state === 'cancelled') {
            actions.push('<button type="button" class="btn" data-yt-action="q-start" data-yt-id="' + esc(item.id) + '">' +
                (scheduled ? 'Run now' : 'Start') + '</button>');
        }
        if (item.state === 'failed' || item.state === 'done' || item.state === 'cancelled') {
            actions.push('<button type="button" class="btn" data-yt-action="q-retry" data-yt-id="' + esc(item.id) + '">Retry</button>');
        }
        if (item.state !== 'done' && item.state !== 'cancelled') {
            actions.push('<button type="button" class="btn" data-yt-action="q-cancel" data-yt-id="' + esc(item.id) + '">Cancel</button>');
        }
        actions.push('<button type="button" class="btn" data-yt-action="q-release" data-yt-id="' + esc(item.id) + '">Release</button>');
        const safeLink = safeYoutubeUrl(item.youtubeUrl);
        const link = safeLink
            ? `<a href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer">Open video</a>` : '—';
        return `<tr data-yt-row-id="${esc(item.id)}">
            <td>${formatDate(item.createdAt)}</td>
            <td>${esc(item.title)}<div data-cell="error" style="color:var(--danger,#ef4444);font-size:.72rem;margin-top:4px;max-width:280px;overflow-wrap:anywhere">${esc([item.error, item.warning].filter(Boolean).join(' '))}</div></td>
            <td>${esc(destinationName)}</td>
            <td data-cell="state">${stateBadge(item.state)}</td>
            <td>${progressBar(item.progress)} <span data-cell="progress">${Math.round(Number(item.progress) || 0)}%</span></td>
            <td>${formatDate(item.scheduledAt)}</td>
            <td data-cell="link">${link}</td>
            <td style="white-space:nowrap">${actions.join(' ')}</td>
        </tr>`;
    }

    function renderQueue(items, error) {
        const body = $('yt-queue');
        const counts = $('yt-queue-counts');
        if (!body) return;
        lastItems = Array.isArray(items) ? items : [];
        const names = {};
        (lastStatus && lastStatus.destinations ? lastStatus.destinations : []).forEach((item) => {
            names[item.id] = item.name || item.id;
        });
        if (error) {
            body.innerHTML = loadingRow(8, 'Could not load the upload queue: ' + reason(error, 'Refresh and try again.'));
        } else if (!lastItems.length) {
            body.innerHTML = loadingRow(8, 'No uploads queued yet. Choose a completed video above.');
        } else {
            body.innerHTML = lastItems.map((item) => queueRow(item, names[item.destinationId] || item.destinationId)).join('');
        }
        if (counts) {
            if (error) counts.textContent = 'Unavailable';
            else {
                const total = lastItems.length;
                const active = lastItems.filter((item) => item.state === 'uploading' || item.state === 'queued' || item.state === 'scheduled').length;
                counts.textContent = `${active} active / ${total} total`;
            }
        }
    }

    function renderCalendar(items) {
        const box = $('yt-calendar');
        if (!box) return;
        const scheduled = (Array.isArray(items) ? items : []).filter((item) => item && item.scheduledAt);
        if (!scheduled.length) {
            box.innerHTML = '<div style="padding:8px;color:var(--text-secondary)">Nothing scheduled yet.</div>';
            return;
        }
        scheduled.sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)));
        box.innerHTML = scheduled.map((item) => `<div style="display:flex;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.05);flex-wrap:wrap">
            <b style="color:#fff;font-weight:600">${formatDate(item.scheduledAt)}</b>
            <span>${esc(item.title)}</span>
            ${stateBadge(item.state)}
        </div>`).join('');
    }

    function renderProgress(items) {
        const box = $('yt-progress');
        if (!box) return;
        const active = (Array.isArray(items) ? items : []).filter((item) =>
            item && ['queued', 'scheduled', 'uploading'].includes(item.state)
        );
        if (!active.length) {
            box.innerHTML = '<div style="padding:8px;color:var(--text-secondary)">No active uploads.</div>';
            return;
        }
        box.innerHTML = active.map((item) => `<div data-yt-row-id="${esc(item.id)}" style="padding:8px 0;border-bottom:1px solid rgba(255,255,255,.05)">
            <div class="flex items-center justify-between gap-sm flex-wrap" style="font-size:.8rem">
                <span>${esc(item.title)}</span>
                <span data-cell="state">${stateBadge(item.state)}</span>
            </div>
            <div data-cell="error" style="color:var(--danger,#ef4444);font-size:.72rem;margin-top:4px">${esc(item.error || '')}</div>
            <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
                ${progressBar(item.progress)} <span data-cell="progress" style="font-size:.75rem;color:var(--text-secondary)">${Math.round(Number(item.progress) || 0)}%</span>
            </div>
        </div>`).join('');
    }

    function renderLoadError(message) {
        const connection = $('yt-connection');
        const destinations = $('yt-destinations');
        const queue = $('yt-queue');
        const calendar = $('yt-calendar');
        const progress = $('yt-progress');
        const badge = $('yt-connection-badge');
        const lastLink = $('yt-last-link');
        const counts = $('yt-queue-counts');
        if (badge) badge.textContent = 'Unavailable';
        if (lastLink) lastLink.innerHTML = '';
        if (counts) counts.textContent = '';
        if (connection) connection.innerHTML = errorMessage(message);
        if (destinations) destinations.innerHTML = `<tr><td colspan="6">${errorMessage(message)}</td></tr>`;
        if (queue) queue.innerHTML = `<tr><td colspan="8">${errorMessage(message)}</td></tr>`;
        if (calendar) calendar.innerHTML = errorMessage(message);
        if (progress) progress.innerHTML = errorMessage(message);
    }

    /* ---------------------------------------------------------------- */
    /* Data loading                                                      */
    /* ---------------------------------------------------------------- */

    async function load() {
        if (!ensureShell()) return;
        if (loading) return;
        loading = true;
        setStatus('Loading YouTube publishing…');
        try {
            const results = await Promise.allSettled([
                call('youtubeStatus'),
                call('youtubeQueue'),
                typeof api().listJobs === 'function' ? call('listJobs') : Promise.resolve([])
            ]);
            const statusResult = results[0];
            const queueResult = results[1];
            const jobsResult = results[2];

            if (statusResult.status !== 'fulfilled' || !statusResult.value || statusResult.value.ok === false) {
                const message = statusResult.status === 'fulfilled'
                    ? reason(statusResult.value, 'Could not load YouTube status.')
                    : (statusResult.reason && statusResult.reason.message) || 'Could not load YouTube status.';
                renderLoadError(message);
                setStatus(message, 'is-error');
                return;
            }
            const status = statusResult.value;
            lastStatus = status;
            renderConnection(status);
            renderDestinations(status);
            renderPublishDestinations(status);

            const queueFailed = queueResult.status !== 'fulfilled' || (queueResult.value && queueResult.value.ok === false);
            const queueError = queueFailed
                ? (queueResult.status === 'rejected' ? queueResult.reason : queueResult.value)
                : null;
            const items = (!queueFailed && queueResult.value) ? (queueResult.value.items || []) : [];
            if (queueFailed) toast('error', 'Could not load the YouTube upload queue.');
            renderQueue(items, queueError);
            renderCalendar(items);
            renderProgress(items);

            let jobs = [];
            let jobsError = null;
            if (jobsResult.status === 'fulfilled' && jobsResult.value) {
                jobs = Array.isArray(jobsResult.value)
                    ? jobsResult.value
                    : (jobsResult.value.jobs || jobsResult.value.items || []);
            } else if (jobsResult.status === 'rejected') {
                jobsError = jobsResult.reason;
            } else if (jobsResult.value && jobsResult.value.ok === false) {
                jobsError = jobsResult.value;
            }
            renderJobs(jobs, jobsError);
            setStatus('');
        } finally {
            loading = false;
            icons();
        }
    }

    function scheduleRefresh() {
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
            refreshTimer = null;
            load();
        }, 500);
    }

    function onProgress(payload) {
        const data = payload || {};
        const id = String(data.id || '');
        if (!id) return;
        $$('[data-yt-row-id]').forEach((row) => {
            if (row.getAttribute('data-yt-row-id') !== id) return;
            const stateCell = row.querySelector('[data-cell="state"]');
            const progressCell = row.querySelector('[data-cell="progress"]');
            const linkCell = row.querySelector('[data-cell="link"]');
            const errorCell = row.querySelector('[data-cell="error"]');
            const state = String(data.state || '');
            if (stateCell && state) stateCell.innerHTML = stateBadge(state);
            if (errorCell) {
                const detail = [data.error ? reason(data.error, 'Upload failed.') : '', data.warning || ''].filter(Boolean).join(' ');
                errorCell.textContent = detail;
            }
            if (progressCell && data.progress !== undefined) {
                progressCell.textContent = Math.round(Number(data.progress) || 0) + '%';
                const bar = row.querySelector('.progress-bar-fill');
                if (bar) bar.style.width = Math.max(0, Math.min(100, Number(data.progress) || 0)) + '%';
            }
            if (linkCell && data.youtubeUrl && safeYoutubeUrl(data.youtubeUrl)) {
                linkCell.innerHTML = `<a href="${esc(data.youtubeUrl)}" target="_blank" rel="noopener noreferrer">Open video</a>`;
            }
        });
        if (['done', 'failed', 'cancelled'].includes(String(data.state))) {
            if (data.state === 'done') toast('success', 'YouTube upload complete.');
            if (data.state === 'failed') toast('error', reason(data.error, 'A YouTube upload failed.'));
            scheduleRefresh();
        }
    }

    /* ---------------------------------------------------------------- */
    /* Actions                                                           */
    /* ---------------------------------------------------------------- */

    function openOAuth(destinationId) {
        ensureShell();
        const modal = $('yt-oauth-modal');
        if (!modal) return;
        lastFocus = document.activeElement;
        modal.classList.remove('hidden');
        const pick = $('yt-dest-pick');
        if (pick && destinationId) pick.value = destinationId;
        ['yt-auth-url', 'yt-auth-state', 'yt-auth-code'].forEach((id) => {
            const field = $(id);
            if (field) field.value = '';
        });
        setModalStatus('');
        const first = $('yt-client-json');
        if (first && typeof first.focus === 'function') first.focus();
    }

    function closeOAuth() {
        const modal = $('yt-oauth-modal');
        if (modal) modal.classList.add('hidden');
        if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
        lastFocus = null;
    }

    async function saveClientOnly() {
        const raw = ($('yt-client-json') || {}).value || '';
        if (!raw.trim()) {
            setModalStatus('Paste the installed-app client JSON first.', 'is-error');
            return;
        }
        if (typeof api().youtubeSaveClient !== 'function') {
            setModalStatus('The client will be saved securely when you press Start sign-in.', 'is-ok');
            return;
        }
        setModalStatus('Saving client…');
        try {
            const result = await call('youtubeSaveClient', { clientJson: raw });
            if (!result || result.ok === false) {
                setModalStatus(reason(result, 'Could not save the OAuth client.'), 'is-error');
                return;
            }
            setModalStatus('OAuth client saved on this PC.', 'is-ok');
            $('yt-client-json').value = '';
            load();
        } catch (e) {
            setModalStatus(reason(e, 'Could not save the OAuth client.'), 'is-error');
        }
    }

    async function startOAuthFlow() {
        const destinationId = (($('yt-dest-pick') || {}).value || '').trim() || 'default';
        const clientJson = (($('yt-client-json') || {}).value || '').trim();
        const payload = { destinationId };
        try {
            if (clientJson && typeof api().youtubeSaveClient === 'function') {
                setModalStatus('Saving client…');
                const saved = await call('youtubeSaveClient', { clientJson });
                if (!saved || saved.ok === false) {
                    setModalStatus(reason(saved, 'Could not save the OAuth client.'), 'is-error');
                    return;
                }
                $('yt-client-json').value = '';
            } else if (clientJson) {
                payload.clientJson = clientJson;
            }
            setModalStatus('Starting Google sign-in…');
            const result = await call('youtubeOAuthStart', payload);
            if (!result || result.ok === false) {
                setModalStatus(reason(result, 'Could not start Google sign-in.'), 'is-error');
                return;
            }
            if ($('yt-auth-url')) $('yt-auth-url').value = result.authUrl || '';
            if ($('yt-auth-state')) $('yt-auth-state').value = result.state || '';
            if ($('yt-auth-code')) $('yt-auth-code').value = '';
            setModalStatus('Open the consent link, approve access, then paste the code (or the whole redirect URL) below.', 'is-ok');
            await load();
        } catch (e) {
            setModalStatus(reason(e, 'Could not start Google sign-in.'), 'is-error');
        }
    }

    async function completeOAuthFlow() {
        const code = (($('yt-auth-code') || {}).value || '').trim();
        let state = (($('yt-auth-state') || {}).value || '').trim();
        if (!code) {
            setModalStatus('Paste the authorization code from your browser.', 'is-error');
            return;
        }
        if (/[?&]code=/.test(code)) {
            try {
                const url = new URL(code);
                const embedded = url.searchParams.get('state');
                if (embedded) state = embedded;
            } catch (e) { /* plain code: keep the prefilled state */ }
        }
        setModalStatus('Completing sign-in…');
        try {
            const result = await call('youtubeOAuthComplete', { code, state });
            if (!result || result.ok === false) {
                setModalStatus(reason(result, 'Google sign-in could not be completed.'), 'is-error');
                return;
            }
            if ($('yt-auth-code')) $('yt-auth-code').value = '';
            setModalStatus('YouTube account connected.', 'is-ok');
            toast('success', 'YouTube account connected.');
            closeOAuth();
            await load();
        } catch (e) {
            setModalStatus(reason(e, 'Google sign-in could not be completed.'), 'is-error');
        }
    }

    async function openAuthUrl() {
        const url = (($('yt-auth-url') || {}).value || '').trim();
        if (!/^https:\/\/accounts\.google\.com\//i.test(url)) {
            setModalStatus('Start sign-in first to create a consent link.', 'is-error');
            return;
        }
        if (typeof api().openExternal !== 'function') {
            setModalStatus('Copy the link and open it in your browser.', 'is-ok');
            return;
        }
        try {
            const result = await call('openExternal', url);
            if (result && result.ok === false) setModalStatus(reason(result, 'Could not open the browser.'), 'is-error');
        } catch (e) {
            setModalStatus(reason(e, 'Could not open the browser.'), 'is-error');
        }
    }

    async function copyAuthUrl() {
        const input = $('yt-auth-url');
        if (!input || !input.value) {
            setModalStatus('Start sign-in first to create a consent link.', 'is-error');
            return;
        }
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(input.value);
            else { input.select(); document.execCommand('copy'); }
            setModalStatus('Consent link copied.', 'is-ok');
        } catch (e) {
            setModalStatus('Select and copy the consent link manually.', 'is-error');
        }
    }

    function destinationRow(id) {
        const rows = $$('[data-yt-dest-id]');
        for (const row of rows) {
            if (row.getAttribute('data-yt-dest-id') === id) return row;
        }
        return null;
    }

    async function addDestination() {
        const name = (($('yt-new-dest-name') || {}).value || '').trim();
        if (!name) {
            setStatus('Enter a name for the new destination.', 'is-error');
            return;
        }
        const id = 'dest-' + Date.now().toString(36);
        try {
            const result = await call('youtubeSaveDestination', { destinationId: id, settings: { name } });
            if (!result || result.ok === false) {
                setStatus(reason(result, 'Could not add the destination.'), 'is-error');
                return;
            }
            $('yt-new-dest-name').value = '';
            toast('success', 'Destination added. Connect it with OAuth setup.');
            await load();
        } catch (e) {
            setStatus(reason(e, 'Could not add the destination.'), 'is-error');
        }
    }

    async function saveDestination(id) {
        const row = destinationRow(id);
        if (!row) return;
        const settings = {};
        ['name', 'visibility', 'categoryId', 'defaultTags'].forEach((field) => {
            const input = row.querySelector('[data-field="' + field + '"]');
            if (input) settings[field] = input.value.trim();
        });
        if (!settings.name) {
            setStatus('Every destination needs a name.', 'is-error');
            return;
        }
        try {
            const result = await call('youtubeSaveDestination', { destinationId: id, settings });
            if (!result || result.ok === false) {
                setStatus(reason(result, 'Could not save the destination.'), 'is-error');
                return;
            }
            toast('success', 'Destination settings saved.');
            await load();
        } catch (e) {
            setStatus(reason(e, 'Could not save the destination.'), 'is-error');
        }
    }

    async function disconnect(id) {
        if (!window.confirm('Disconnect this YouTube account from the app?')) return;
        try {
            const result = await call('youtubeDisconnect', { destinationId: id });
            if (!result || result.ok === false) {
                setStatus(reason(result, 'Could not disconnect the account.'), 'is-error');
                return;
            }
            toast('info', result.disconnected === false ? 'No YouTube account was connected to this destination.' : 'YouTube account disconnected.');
            await load();
        } catch (e) {
            setStatus(reason(e, 'Could not disconnect the account.'), 'is-error');
        }
    }

    function buildUploadPayload() {
        const jobId = (($('yt-job-id') || {}).value || '').trim();
        if (!jobId) {
            setStatus('Choose a completed job ID first.', 'is-error');
            return null;
        }
        const title = (($('yt-title') || {}).value || '').trim();
        if (!title) {
            setStatus('Give the video a title first.', 'is-error');
            return null;
        }
        return {
            jobId,
            destinationId: (($('yt-publish-dest') || {}).value || '').trim() || 'default',
            scheduledAt: (($('yt-scheduled') || {}).value || '').trim() || null,
            metadata: {
                title,
                description: (($('yt-description') || {}).value || '').trim(),
                tags: (($('yt-tags') || {}).value || '').trim(),
                visibility: (($('yt-visibility') || {}).value || 'private').trim(),
                categoryId: (($('yt-category') || {}).value || '22').trim(),
                thumbnailPath: (($('yt-thumbnail') || {}).value || '').trim()
            }
        };
    }

    function setBusy(busy) {
        $$('#yt-shell [data-yt-action="test-upload"], #yt-shell [data-yt-action="queue-publish"]').forEach((button) => {
            button.disabled = !!busy;
        });
    }

    function showLastLink(url) {
        const box = $('yt-last-link');
        if (!box) return;
        const safe = safeYoutubeUrl(url);
        box.innerHTML = safe
            ? `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary-light,#60a5fa);font-size:.8rem">View uploaded video</a>`
            : '';
    }

    async function doTestUpload() {
        const payload = buildUploadPayload();
        if (!payload) return;
        if (payload.scheduledAt) payload.scheduledAt = null;
        // The button promises a private test. Never publish with the form's
        // selected visibility, even if the user picked Public above.
        payload.metadata.visibility = 'private';
        setBusy(true);
        setStatus('Uploading a private test video…');
        try {
            const result = await call('youtubeTestUpload', {
                jobId: payload.jobId, destinationId: payload.destinationId, metadata: payload.metadata
            });
            if (!result || result.ok === false) {
                setStatus(reason(result, 'Test upload failed.'), 'is-error');
                toast('error', reason(result, 'Test upload failed.'));
                return;
            }
            const upload = result.upload || {};
            showLastLink(upload.youtubeUrl);
            setStatus('Test upload complete. The video is private.' + (upload.warning ? ' ' + upload.warning : ''), 'is-ok');
            toast('success', 'Test upload complete.');
        } catch (e) {
            setStatus(reason(e, 'Test upload failed.'), 'is-error');
            toast('error', reason(e, 'Test upload failed.'));
        } finally {
            setBusy(false);
        }
    }

    async function doPublish() {
        const payload = buildUploadPayload();
        if (!payload) return;
        setBusy(true);
        setStatus(payload.scheduledAt ? 'Scheduling upload…' : 'Adding upload to the queue…');
        try {
            const result = await call('youtubePublish', payload);
            if (!result || result.ok === false) {
                setStatus(reason(result, 'Could not queue the upload.'), 'is-error');
                toast('error', reason(result, 'Could not queue the upload.'));
                return;
            }
            const success = payload.scheduledAt ? 'Upload scheduled.' : 'Upload queued.';
            setStatus(success, 'is-ok');
            toast('success', success);
            await load();
            // load() clears the status line; restore the confirmation unless
            // that refresh itself failed and reported a real error.
            const statusBox = $('yt-status');
            if (statusBox && !statusBox.classList.contains('is-error')) setStatus(success, 'is-ok');
        } catch (e) {
            setStatus(reason(e, 'Could not queue the upload.'), 'is-error');
            toast('error', reason(e, 'Could not queue the upload.'));
        } finally {
            setBusy(false);
        }
    }

    async function queueAction(id, action) {
        if (action === 'release' && !window.confirm('Remove this item from the YouTube queue?')) return;
        const payload = { id, action };
        const scheduled = lastItems.find((item) => item && item.id === id && item.state === 'scheduled');
        if (action === 'start' && scheduled) payload.patch = { scheduledAt: null };
        try {
            const result = await call('youtubeQueueAction', payload);
            if (!result || result.ok === false) {
                toast('error', reason(result, 'Queue action failed.'));
                return;
            }
            toast('info', 'Queue updated.');
            await load();
        } catch (e) {
            toast('error', reason(e, 'Queue action failed.'));
        }
    }

    function init() {
        ensureShell();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.YouTubePublishUI = { init, load };
})();
