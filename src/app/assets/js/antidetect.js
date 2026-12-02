/* VidPulse — Anti-detect browser workspace (ROUND 17).
 * Standalone renderer module. All data comes from the allowlisted
 * window.electronAPI bridge methods; no Node imports, file reads or polling.
 */
(function () {
    'use strict';

    const DEFAULT_URL = 'https://browserleaks.com/ip';
    const DEFAULT_TEMPLATE = 'windows11';
    const DEFAULT_LOCALE = 'en-US';
    const DEFAULT_TIMEZONE = 'UTC';
    const TEST_PROXY_URL = 'https://ipinfo.io/json';
    const BULK_MAX = 100;
    /* Distinct, coherent identities cycled in paste order by Quick setup. */
    const BULK_IDENTITIES = [
        { locale: 'en-US', timezone: 'America/New_York', country: 'US', city: 'New York' },
        { locale: 'en-GB', timezone: 'Europe/London', country: 'GB', city: 'London' },
        { locale: 'de-DE', timezone: 'Europe/Berlin', country: 'DE', city: 'Berlin' }
    ];
    /* Real, coherent ANGLE/D3D11 pairs. The renderer only offers these so a
     * vendor and renderer can never be mixed into a fake combination. */
    const GPU_PAIRS = [
        ['NVIDIA', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
        ['NVIDIA', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
        ['NVIDIA', 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
        ['AMD', 'ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
        ['AMD', 'ANGLE (AMD, AMD Radeon RX 580 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
        ['Intel', 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
        ['Intel', 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'],
        ['Intel', 'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
        ['NVIDIA', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 Direct3D11 vs_5_0 ps_5_0, D3D11)'],
        ['AMD', 'ANGLE (AMD, AMD Radeon (TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)']
    ];
    const BULK_META = [
        { template: 'windows11', locale: 'en-US', timezone: 'America/New_York', country: 'US', city: 'New York' },
        { template: 'windows10', locale: 'en-GB', timezone: 'Europe/London', country: 'GB', city: 'London' },
        { template: 'windows11', locale: 'de-DE', timezone: 'Europe/Berlin', country: 'DE', city: 'Berlin' }
    ];
    const BULK_TEST_URL = 'https://ipinfo.io/json';
    const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    const S = {
        state: null,
        error: false,
        busy: '',
        bound: false,
        unsub: null,
        cookieProfileId: '',
        openProfileId: '',
        onClick: null,
        onKeydown: null,
        activeModalId: '',
        modalTrigger: null,
        loading: false,
        reloadPending: false,
        menuProfileId: '',
        editProfileId: '',
        proxyToken: '',
        proxyEntries: [],
        onDocumentClick: null
    };

    const el = (id) => document.getElementById(id);
    const str = (v) => v === null || v === undefined ? '' : String(v);
    /* Explicit allowlist: the renderer may invoke only these bridge methods. */
    const BRIDGE = {
        antidetectState: (a) => window.electronAPI.antidetectState(a),
        antidetectStoragePick: (a) => window.electronAPI.antidetectStoragePick(a),
        antidetectStorageReveal: (a) => window.electronAPI.antidetectStorageReveal(a),
        antidetectProfileCreate: (a) => window.electronAPI.antidetectProfileCreate(a),
        antidetectProfileDetail: (a) => window.electronAPI.antidetectProfileDetail(a),
        antidetectProfileUpdate: (a) => window.electronAPI.antidetectProfileUpdate(a),
        antidetectProfileClone: (a) => window.electronAPI.antidetectProfileClone(a),
        antidetectProfileRemove: (a) => window.electronAPI.antidetectProfileRemove(a),
        antidetectProfileOpen: (a) => window.electronAPI.antidetectProfileOpen(a),
        antidetectProfileExtensions: (a) => window.electronAPI.antidetectProfileExtensions(a),
        antidetectCookiesExport: (a, b) => window.electronAPI.antidetectCookiesExport(a, b),
        antidetectCookiesImport: (a) => window.electronAPI.antidetectCookiesImport(a),
        antidetectProxyFilePick: () => window.electronAPI.antidetectProxyFilePick(),
        proxyTest: (a) => window.electronAPI.proxyTest(a),
        clipboardReadText: () => window.electronAPI.clipboardReadText()
    };

    /* Escape every dynamic value before it enters a template string. */
    function esc(value) {
        return str(value).replace(/[&<>"']/g, (ch) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[ch]));
    }

    function icon(name) {
        return '<i data-lucide="' + esc(name) + '" aria-hidden="true"></i>';
    }

    function refreshIcons() {
        try {
            if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
        } catch (_) { /* icons are decorative */ }
    }

    async function call(name) {
        const args = Array.prototype.slice.call(arguments, 1);
        const invoke = BRIDGE[name];
        if (typeof invoke !== 'function' || !window.electronAPI) {
            return { ok: false, error: name + ' is unavailable in this build.' };
        }
        try { return await invoke.apply(null, args); }
        catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
    }

    /* Always reduce a bridge result to a short human string. Never surface an object. */
    function messageOf(res, fallback) {
        if (!res || typeof res !== 'object') return fallback;
        const text = str(res.message || res.error).trim();
        return text || fallback;
    }

    function toast(kind, message) {
        const T = window.Toast;
        if (!T || typeof T[kind] !== 'function') return;
        try { T[kind](esc(message)); } catch (_) { /* toast is best-effort */ }
    }

    function show(node) {
        if (!node) return;
        node.hidden = false;
        node.classList.remove('hidden');
        node.style.display = '';
    }

    function hide(node) {
        if (!node) return;
        node.hidden = true;
        node.classList.add('hidden');
        node.style.display = 'none';
    }

    function normalizeState(raw) {
        const data = raw && typeof raw === 'object' ? raw : {};
        const settings = data.settings && typeof data.settings === 'object' ? data.settings : {};
        const rootPath = str(data.root || settings.storageRoot || data.defaultRoot || settings.defaultRoot || '');
        return {
            root: rootPath,
            defaultRoot: str(data.defaultRoot || settings.defaultRoot || rootPath || ''),
            profiles: Array.isArray(data.profiles) ? data.profiles
                : (Array.isArray(settings.profiles) ? settings.profiles : [])
        };
    }

    function findProfile(id) {
        if (!id || !S.state) return null;
        return S.state.profiles.find((p) => str(p && p.id) === String(id)) || null;
    }

    function profileName(id) {
        const p = findProfile(id);
        return p ? (str(p.name) || 'this profile') : 'this profile';
    }

    function isRunning(p) {
        if (!p) return false;
        const status = str(p.status).toLowerCase();
        return p.running === true || status === 'running' || status === 'open';
    }

    function isPending(p) {
        return !!p && str(p.status).toLowerCase() === 'opening';
    }

    /* One source of truth for the pill shown in rows and in the rail.
     * 'running' is kept only as a compatibility alias of an open window. */
    function statusInfo(p) {
        const status = str(p && p.status).toLowerCase();
        const crashed = status === 'error' || status === 'crashed';
        const pending = isPending(p);
        const opened = isRunning(p) && !pending;
        let key, label, className;
        if (crashed) {
            key = 'crashed'; label = 'Crashed'; className = 'is-error';
        } else if (pending) {
            key = 'opening'; label = 'Opening'; className = 'is-pending';
        } else if (opened) {
            key = 'opened'; label = 'Opened'; className = 'is-open is-running';
        } else {
            key = 'closed'; label = 'Closed'; className = 'is-closed';
        }
        return { key: key, label: label, className: className, opened: opened, pending: pending };
    }

    /* Proxy indicators never carry credentials — type, host and port only. */
    function proxyChipHtml(p) {
        const profile = p && typeof p === 'object' ? p : {};
        const proxy = profile.proxy && typeof profile.proxy === 'object' ? profile.proxy : null;
        const on = profile.proxyEnabled === true || !!(proxy && proxy.enabled === true);
        let label = 'No proxy';
        if (on) {
            const type = str(profile.proxyType || (proxy && proxy.type) || 'HTTP').toUpperCase() || 'HTTP';
            const host = str(profile.proxyHost || (proxy && proxy.host));
            const port = Number(profile.proxyPort || (proxy && proxy.port)) || 0;
            label = 'Proxy ON · ' + type + (host ? ' · ' + host + (port ? ':' + port : '') : '');
        }
        return '<span class="ad-proxy-chip ' + (on ? 'ad-proxy-on' : 'ad-proxy-off') + '">' + esc(label) + '</span>';
    }

    function lastUsedLabel(value) {
        if (!value) return '';
        const date = new Date(value);
        if (isNaN(date.getTime())) return '';
        try {
            return 'Last used ' + date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
        } catch (_) { return ''; }
    }

    /* ---------- Static markup ---------- */

    function pageTemplate() {
        return [
            '<div class="ad-page">',
            '  <header class="ad-header">',
            '    <div class="ad-header-copy">',
            '      <h1 class="ad-title">Anti Detect Browser</h1>',
            '      <p class="ad-subtitle">Real Google Chrome profiles, each with its own saved data.</p>',
            '      <span id="ad-profile-count" class="ad-chip" aria-live="polite">0 profiles</span>',
            '    </div>',
            '    <div class="ad-actions">',
            '      <button type="button" id="ad-bulk-setup" class="ad-btn ad-btn-secondary" data-ad-action="bulk-setup">' + icon('list-plus') + 'Quick setup</button>',
            '      <button type="button" id="ad-new-profile" class="ad-btn ad-btn-primary" data-ad-action="new-profile">' + icon('plus') + 'New profile</button>',
            '    </div>',
            '  </header>',
            '  <section class="ad-card ad-storage" aria-label="Profile data folder">',
            '    <span class="ad-label">Profile data folder</span>',
            '    <div class="ad-storage-copy">',
            '      <div id="ad-storage-path" class="ad-storage-path" title="">No storage folder selected</div>',
            '      <p class="ad-hint">Profiles, cookies and extensions are stored here. Changing the folder copies existing data and keeps the old folder as a backup.</p>',
            '    </div>',
            '    <div class="ad-actions">',
            '      <button type="button" id="ad-change-folder" class="ad-btn ad-btn-secondary" data-ad-action="change-folder">Change location</button>',
            '      <button type="button" id="ad-import-profile" class="ad-btn ad-btn-secondary" data-ad-action="import-profile">Import profile</button>',
            '      <button type="button" id="ad-reveal-folder" class="ad-btn ad-btn-secondary" data-ad-action="reveal-folder">Reveal folder</button>',
            '    </div>',
            '  </section>',
            '  <div id="ad-error-banner" class="ad-error" role="alert" hidden>',
            '    <span id="ad-error-message"></span>',
            '    <button type="button" id="ad-retry" class="ad-btn ad-btn-secondary" data-ad-action="retry">Retry</button>',
            '  </div>',
            '  <div class="ad-workspace">',
            '    <aside class="ad-profile-rail" aria-label="Profiles">',
            '      <div class="ad-rail-head">',
            '        <span class="ad-label">Profiles</span>',
            '        <button type="button" id="ad-rail-add" class="ad-icon-btn ad-rail-add" data-ad-action="new-profile" aria-label="Add profile" title="Add profile">' + icon('plus') + '</button>',
            '      </div>',
            '      <div id="ad-profile-rail-list" class="ad-rail-list"></div>',
            '    </aside>',
            '    <div class="ad-profile-main">',
            '      <div id="ad-profile-table-head" class="ad-profile-table-head" aria-hidden="true">',
            '        <span>Name</span><span>State</span><span>Proxy / location</span><span>Actions</span>',
            '      </div>',
            '      <section id="ad-profile-list" class="ad-grid ad-profile-list" aria-live="polite" tabindex="-1"></section>',
            '      <div id="ad-empty-state" class="ad-empty ad-empty-state" hidden>',
            '        <h2 class="ad-modal-title">No browser profiles yet</h2>',
            '        <p class="ad-hint">Create a profile to keep one browsing identity and its data separate.</p>',
            '        <button type="button" class="ad-btn ad-btn-secondary" data-ad-action="new-profile">Create first profile</button>',
            '      </div>',
            '    </div>',
            '  </div>',
            '  <p class="ad-hint ad-limits">Each profile opens in real Google Chrome with its own saved data. Extensions are managed from Chrome\'s own Extensions page. Cookie tools need the Chrome profile open. Web Workers and TLS/JA3 are not spoofed. Deleted profiles are kept in the _trash folder inside your chosen location; use Reveal folder to recover files if needed.</p>',
            bulkModalTemplate(),
            createModalTemplate(),
            cookiesModalTemplate(),
            editModalTemplate(),
            '</div>'
        ].join('\n');
    }

    function bulkModalTemplate() {
        return [
            '<div id="ad-bulk-modal" class="ad-modal-overlay ad-dialog-backdrop hidden" data-ad-overlay="1" hidden>',
            '  <div class="ad-modal ad-bulk-modal" role="dialog" aria-modal="true" aria-labelledby="ad-bulk-title">',
            '    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">',
            '      <div>',
            '        <h2 id="ad-bulk-title" class="ad-modal-title">Quick profile setup</h2>',
            '        <p class="ad-hint">Paste proxies in the order you want. Each line becomes one profile with its own fingerprint and identity.</p>',
            '      </div>',
            '      <button type="button" class="ad-icon-btn" data-ad-action="close-bulk" aria-label="Close">' + icon('x') + '</button>',
            '    </div>',
            '    <div class="ad-field">',
            '      <label class="ad-label" for="ad-bulk-proxy-lines">Proxy list</label>',
            '      <textarea id="ad-bulk-proxy-lines" class="ad-input ad-bulk-textarea" rows="6" spellcheck="false" placeholder="host:port:username:password"></textarea>',
            '      <span class="ad-hint">One proxy per line, for example host:port:user:pass. Lines are used exactly in pasted order.</span>',
            '    </div>',
            '    <div class="ad-field">',
            '      <label class="ad-label" for="ad-bulk-proxy-type">Proxy protocol</label>',
            '      <select id="ad-bulk-proxy-type" class="ad-select">',
            '        <option value="http" selected>HTTP</option>',
            '        <option value="https">HTTPS</option>',
            '        <option value="socks5">SOCKS5</option>',
            '      </select>',
            '    </div>',
            '    <p id="ad-bulk-status" class="ad-hint" role="status" aria-live="polite"></p>',
            '    <p id="ad-bulk-error" class="ad-hint" role="alert" hidden></p>',
            '    <div class="ad-modal-actions">',
            '      <button type="button" class="ad-btn ad-btn-secondary" data-ad-action="close-bulk">Cancel</button>',
            '      <button type="button" id="ad-bulk-create" class="ad-btn ad-btn-primary" data-ad-action="bulk-create">' + icon('list-plus') + 'Create profiles in order</button>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('\n');
    }

    function createModalTemplate() {
        return [
            '<div id="ad-create-modal" class="ad-modal-overlay ad-dialog-backdrop hidden" data-ad-overlay="1" hidden>',
            '  <div class="ad-modal" role="dialog" aria-modal="true" aria-labelledby="ad-create-title">',
            '    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">',
            '      <h2 id="ad-create-title" class="ad-modal-title">New profile</h2>',
            '      <button type="button" class="ad-icon-btn" data-ad-action="close-create" aria-label="Close">' + icon('x') + '</button>',
            '    </div>',
            '    <form id="ad-create-form" novalidate>',
            '      <div class="ad-field">',
            '        <label class="ad-label" for="ad-create-name">Profile name</label>',
            '        <input id="ad-create-name" class="ad-input" type="text" maxlength="80" autocomplete="off" placeholder="e.g. Amazon Store A" />',
            '        <span class="ad-hint">A name you will recognise later. You can change it any time.</span>',
            '      </div>',
            '      <div class="ad-field">',
            '        <label class="ad-label" for="ad-create-template">Fingerprint template</label>',
            '        <select id="ad-create-template" class="ad-select">',
            '          <option value="windows11" selected>Windows 11</option>',
            '          <option value="windows10">Windows 10</option>',
            '        </select>',
            '        <span class="ad-hint">A consistent set of browser signals for this identity.</span>',
            '      </div>',
            '      <details class="ad-more-options">',
            '        <summary class="ad-label">More options</summary>',
            '        <div class="ad-field">',
            '          <label class="ad-label" for="ad-create-note">Note</label>',
            '          <textarea id="ad-create-note" class="ad-input" rows="2" maxlength="2000" placeholder="Optional note for this identity"></textarea>',
            '        </div>',
            '        <div class="ad-field">',
            '          <label class="ad-label" for="ad-create-locale">Language</label>',
            '          <input id="ad-create-locale" class="ad-input" type="text" value="en-US" />',
            '          <span class="ad-hint">BCP-47 tag, for example en-US or de-DE.</span>',
            '        </div>',
            '        <div class="ad-field">',
            '          <label class="ad-label" for="ad-create-timezone">Time zone</label>',
            '          <input id="ad-create-timezone" class="ad-input" type="text" value="UTC" />',
            '          <span class="ad-hint">IANA name, for example UTC or America/New_York.</span>',
            '        </div>',
            '        <div class="ad-advanced">',
            '          <div style="display:flex;align-items:center;gap:8px;min-height:40px">',
            '            <input type="checkbox" id="ad-create-proxy-toggle" />',
            '            <label class="ad-label" for="ad-create-proxy-toggle">Use a proxy</label>',
            '          </div>',
            '          <span class="ad-hint">HTTP, HTTPS or SOCKS5. Paste host:port:user:pass or user:pass@host:port. Test proxy checks connectivity only; no geo-IP lookup.</span>',
            '          <div id="ad-create-proxy-fields" class="ad-proxy-fields" hidden>',
            '            <div class="ad-field">',
            '              <label class="ad-label" for="ad-create-proxy-type">Proxy type</label>',
            '              <select id="ad-create-proxy-type" class="ad-select" disabled>',
            '                <option value="http" selected>HTTP</option>',
            '                <option value="https">HTTPS</option>',
            '                <option value="socks5">SOCKS5</option>',
            '              </select>',
            '            </div>',
            '            <div class="ad-field">',
            '              <label class="ad-label" for="ad-create-proxy-host">Proxy host</label>',
            '              <input id="ad-create-proxy-host" class="ad-input" type="text" autocomplete="off" placeholder="proxy.example.com" disabled />',
            '            </div>',
            '            <div class="ad-field">',
            '              <label class="ad-label" for="ad-create-proxy-port">Proxy port</label>',
            '              <input id="ad-create-proxy-port" class="ad-input" type="number" min="1" max="65535" placeholder="8080" disabled />',
            '            </div>',
            '            <div class="ad-field">',
            '              <label class="ad-label" for="ad-create-proxy-username">Proxy user</label>',
            '              <input id="ad-create-proxy-username" class="ad-input" type="text" autocomplete="off" placeholder="Optional" disabled />',
            '            </div>',
            '            <div class="ad-field">',
            '              <label class="ad-label" for="ad-create-proxy-password">Proxy password</label>',
            '              <input id="ad-create-proxy-password" class="ad-input" type="password" autocomplete="new-password" placeholder="Optional" disabled />',
            '              <span class="ad-hint">Leave both blank for an unauthenticated proxy.</span>',
            '            </div>',
            '            <div class="ad-proxy-import">',
            '              <button type="button" id="ad-create-proxy-paste" class="ad-btn ad-btn-secondary" data-ad-action="create-proxy-paste">' + icon('clipboard-copy') + 'Paste proxy</button>',
            '              <button type="button" id="ad-create-proxy-test" class="ad-btn ad-btn-secondary" data-ad-action="create-proxy-test">' + icon('globe') + 'Test proxy</button>',
            '              <span id="ad-create-proxy-status" class="ad-hint" role="status" hidden></span>',
            '            </div>',
            '          </div>',
            '        </div>',
            '      </details>',
            '      <p id="ad-create-error" class="ad-hint" role="alert" hidden></p>',
            '      <div class="ad-modal-actions">',
            '        <button type="button" class="ad-btn ad-btn-secondary" data-ad-action="close-create">Cancel</button>',
            '        <button type="submit" id="ad-create-submit" class="ad-btn ad-btn-primary">Create profile</button>',
            '      </div>',
            '    </form>',
            '  </div>',
            '</div>'
        ].join('\n');
    }

    function cookiesModalTemplate() {
        return [
            '<div id="ad-cookies-modal" class="ad-modal-overlay ad-dialog-backdrop hidden" data-ad-overlay="1" hidden>',
            '  <div class="ad-modal" role="dialog" aria-modal="true" aria-labelledby="ad-cookies-title">',
            '    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">',
            '      <h2 id="ad-cookies-title" class="ad-modal-title">Cookies</h2>',
            '      <button type="button" class="ad-icon-btn" data-ad-action="close-cookies" aria-label="Close">' + icon('x') + '</button>',
            '    </div>',
            '    <p class="ad-hint"><strong id="ad-cookie-profile-name"></strong> · Keep this Chrome profile open to import or export cookies.</p>',
            '    <div class="ad-cookie-grid">',
            '      <section class="ad-field">',
            '        <h3 class="ad-label">Import</h3>',
            '        <span class="ad-hint">Choose a VidPulse JSON export or a Netscape cookie file. Matching cookies are replaced; the rest are added.</span>',
            '        <button type="button" id="ad-cookies-import" class="ad-btn ad-btn-secondary" data-ad-action="cookies-import">Import cookies</button>',
            '      </section>',
            '      <section class="ad-field">',
            '        <h3 class="ad-label">Export</h3>',
            '        <span class="ad-hint">JSON keeps full cookie details for another VidPulse profile. Netscape is a tab-separated format many browsers and tools can read.</span>',
            '        <div class="ad-field" role="radiogroup" aria-label="Cookie format">',
            '          <label class="ad-label"><input type="radio" name="ad-cookie-format" value="json" checked /> JSON</label>',
            '          <label class="ad-label"><input type="radio" name="ad-cookie-format" value="netscape" /> Netscape</label>',
            '        </div>',
            '        <div class="ad-modal-actions">',
            '          <button type="button" id="ad-cookies-export" class="ad-btn ad-btn-secondary" data-ad-action="cookies-export">Export cookies</button>',
            '        </div>',
            '      </section>',
            '    </div>',
            '    <div class="ad-modal-actions">',
            '      <button type="button" class="ad-btn ad-btn-secondary" data-ad-action="close-cookies">Done</button>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('\n');
    }

    function gpuOptionsHtml() {
        return GPU_PAIRS.map((pair, index) => {
            const short = str(pair[1]).replace(/^ANGLE \(/, '').replace(/ Direct3D11.*$/, '');
            /* The renderer short name already begins with the same company as
             * the vendor; keep that visible and never surface a legacy label. */
            const label = short.indexOf(pair[0] + ',') === 0 ? short : pair[0] + ' — ' + short;
            return '<option value="' + index + '">' + esc(label) + '</option>';
        }).join('');
    }

    function editModalTemplate() {
        return [
            '<div id="ad-edit-modal" class="ad-modal-overlay ad-dialog-backdrop hidden" data-ad-overlay="1" hidden>',
            '  <div class="ad-modal ad-edit-modal" role="dialog" aria-modal="true" aria-labelledby="ad-edit-title">',
            '    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">',
            '      <div>',
            '        <h2 id="ad-edit-title" class="ad-modal-title">Edit profile</h2>',
            '        <p id="ad-edit-status" class="ad-hint">Closed</p>',
            '      </div>',
            '      <button type="button" class="ad-icon-btn" data-ad-action="close-edit" aria-label="Close">' + icon('x') + '</button>',
            '    </div>',
            '    <form id="ad-edit-form" novalidate>',
            '      <section class="ad-edit-section">',
            '        <h3 class="ad-section-title">Identity</h3>',
            '        <div class="ad-edit-grid">',
            '          <div class="ad-field">',
            '            <label class="ad-label" for="ad-edit-name">Profile name</label>',
            '            <input id="ad-edit-name" class="ad-input" type="text" maxlength="120" autocomplete="off" />',
            '          </div>',
            '          <div class="ad-field">',
            '            <label class="ad-label" for="ad-edit-identity-seed">Identity seed</label>',
            '            <input id="ad-edit-identity-seed" class="ad-input" type="number" min="0" max="4294967295" step="1" />',
            '            <span class="ad-hint">Same seed reproduces the same device fingerprint.</span>',
            '          </div>',
            '        </div>',
            '        <div class="ad-field">',
            '          <label class="ad-label" for="ad-edit-note">Notes</label>',
            '          <textarea id="ad-edit-note" class="ad-input" rows="2" maxlength="2000" placeholder="What is this profile for?"></textarea>',
            '        </div>',
            '      </section>',
            '      <section class="ad-edit-section">',
            '        <h3 class="ad-section-title">Device fingerprint</h3>',
            '        <div class="ad-edit-grid">',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-cpu">CPU threads</label><input id="ad-edit-cpu" class="ad-input" type="number" min="1" max="64" step="1" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-ram">RAM (GB)</label><input id="ad-edit-ram" class="ad-input" type="number" min="1" max="256" step="1" /></div>',
            '          <div class="ad-field ad-field-wide"><label class="ad-label" for="ad-edit-gpu">GPU vendor and renderer</label><select id="ad-edit-gpu" class="ad-select">' + gpuOptionsHtml() + '</select><span class="ad-hint">Only real, matched vendor and renderer pairs are offered.</span></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-screen-width">Screen width</label><input id="ad-edit-screen-width" class="ad-input" type="number" min="320" max="7680" step="1" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-screen-height">Screen height</label><input id="ad-edit-screen-height" class="ad-input" type="number" min="320" max="7680" step="1" /></div>',
            '        </div>',
            '      </section>',
            '      <section class="ad-edit-section">',
            '        <h3 class="ad-section-title">Noise seeds</h3>',
            '        <div class="ad-edit-grid">',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-camera-noise">Camera / canvas noise seed</label><input id="ad-edit-camera-noise" class="ad-input" type="number" min="0" max="999999999" step="1" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-audio-noise">Audio noise seed</label><input id="ad-edit-audio-noise" class="ad-input" type="number" min="0" max="999999999" step="1" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-client-rects">Client rect seed</label><input id="ad-edit-client-rects" class="ad-input" type="number" min="0" max="999999999" step="1" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-webgl-noise">WebGL noise seed</label><input id="ad-edit-webgl-noise" class="ad-input" type="number" min="0" max="999999999" step="1" /></div>',
            '        </div>',
            '      </section>',
            '      <section class="ad-edit-section">',
            '        <h3 class="ad-section-title">Devices and fonts</h3>',
            '        <div class="ad-edit-grid ad-edit-grid-three">',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-cameras">Cameras</label><input id="ad-edit-cameras" class="ad-input" type="number" min="0" max="16" step="1" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-mics">Microphones</label><input id="ad-edit-mics" class="ad-input" type="number" min="0" max="16" step="1" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-speakers">Speakers</label><input id="ad-edit-speakers" class="ad-input" type="number" min="0" max="16" step="1" /></div>',
            '        </div>',
            '        <div class="ad-field">',
            '          <label class="ad-label" for="ad-edit-fonts">Fonts</label>',
            '          <textarea id="ad-edit-fonts" class="ad-input" rows="3" placeholder="Arial, Segoe UI, Times New Roman"></textarea>',
            '          <span class="ad-hint">Comma-separated. Leave empty to keep the generated font set.</span>',
            '        </div>',
            '      </section>',
            '      <section class="ad-edit-section">',
            '        <h3 class="ad-section-title">Country, city and language</h3>',
            '        <div class="ad-edit-grid">',
            '          <div class="ad-field">',
            '            <label class="ad-label" for="ad-edit-country-mode">Country</label>',
            '            <select id="ad-edit-country-mode" class="ad-select"><option value="auto">Auto</option><option value="manual">Change manually</option></select>',
            '          </div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-country">Country code</label><input id="ad-edit-country" class="ad-input" type="text" maxlength="80" placeholder="e.g. US" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-city">City</label><input id="ad-edit-city" class="ad-input" type="text" maxlength="80" placeholder="e.g. New York" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-timezone-mode">Time zone</label><select id="ad-edit-timezone-mode" class="ad-select"><option value="auto">Auto</option><option value="manual">Change manually</option></select></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-timezone">IANA time zone</label><input id="ad-edit-timezone" class="ad-input" type="text" maxlength="100" placeholder="America/New_York" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-language-mode">Language</label><select id="ad-edit-language-mode" class="ad-select"><option value="auto">Auto</option><option value="manual">Change manually</option></select></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-language">BCP-47 language</label><input id="ad-edit-language" class="ad-input" type="text" maxlength="100" placeholder="en-US" /></div>',
            '        </div>',
            '      </section>',
            '      <section class="ad-edit-section">',
            '        <h3 class="ad-section-title">IP address and proxy</h3>',
            '        <div class="ad-edit-grid">',
            '          <div class="ad-field">',
            '            <label class="ad-label" for="ad-edit-proxy-mode">Connection</label>',
            '            <select id="ad-edit-proxy-mode" class="ad-select"><option value="direct">Use my IP (direct)</option><option value="http">HTTP proxy</option><option value="https">HTTPS proxy</option><option value="socks5">SOCKS5 proxy</option></select>',
            '          </div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-proxy-host">Proxy host</label><input id="ad-edit-proxy-host" class="ad-input" type="text" autocomplete="off" placeholder="proxy.example.com" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-proxy-port">Proxy port</label><input id="ad-edit-proxy-port" class="ad-input" type="number" min="1" max="65535" step="1" placeholder="8080" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-proxy-username">Proxy user (optional)</label><input id="ad-edit-proxy-username" class="ad-input" type="text" autocomplete="off" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-proxy-password">Proxy password (optional)</label><input id="ad-edit-proxy-password" class="ad-input" type="password" autocomplete="new-password" /></div>',
            '        </div>',
            '        <div class="ad-proxy-import">',
            '          <button type="button" id="ad-edit-proxy-file" class="ad-btn ad-btn-secondary" data-ad-action="proxy-file">' + icon('file-up') + 'Import proxy list</button>',
            '          <button type="button" id="ad-edit-proxy-test" class="ad-btn ad-btn-secondary" data-ad-action="test-proxy">' + icon('globe') + 'Test proxy</button>',
            '          <span id="ad-edit-proxy-user-hint" class="ad-hint">Credentials are encrypted on this device and never shown again.</span>',
            '        </div>',
            '        <div id="ad-edit-proxy-entry-field" class="ad-field" hidden>',
            '          <label class="ad-label" for="ad-edit-proxy-entries">Saved proxies from file</label>',
            '          <select id="ad-edit-proxy-entries" class="ad-select"></select>',
            '        </div>',
            '      </section>',
            '      <section class="ad-edit-section">',
            '        <h3 class="ad-section-title">Privacy</h3>',
            '        <div class="ad-edit-grid">',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-webrtc">WebRTC</label><select id="ad-edit-webrtc" class="ad-select"><option value="protected">Protected</option><option value="disabled">Disabled</option></select></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-latitude">Latitude (optional)</label><input id="ad-edit-latitude" class="ad-input" type="number" step="any" placeholder="Leave empty for auto" /></div>',
            '          <div class="ad-field"><label class="ad-label" for="ad-edit-longitude">Longitude (optional)</label><input id="ad-edit-longitude" class="ad-input" type="number" step="any" placeholder="Leave empty for auto" /></div>',
            '        </div>',
            '        <div style="display:flex;align-items:center;gap:8px;min-height:40px">',
            '          <input type="checkbox" id="ad-edit-dnt" />',
            '          <label class="ad-label" for="ad-edit-dnt">Send “Do Not Track”</label>',
            '        </div>',
            '      </section>',
            '      <p id="ad-edit-error" class="ad-hint" role="alert" hidden></p>',
            '      <div class="ad-modal-actions">',
            '        <button type="button" class="ad-btn ad-btn-secondary" data-ad-action="close-edit">Cancel</button>',
            '        <button type="submit" id="ad-edit-submit" class="ad-btn ad-btn-primary">Save changes</button>',
            '      </div>',
            '    </form>',
            '  </div>',
            '</div>'
        ].join('\n');
    }

    function ensureRoot() {
        let root = el('antidetect-root');
        if (!root) {
            let view = el('view-antidetect');
            if (!view) {
                view = document.createElement('div');
                view.id = 'view-antidetect';
                document.body.appendChild(view);
            }
            if (!view.hasAttribute('tabindex')) view.setAttribute('tabindex', '-1');
            root = document.createElement('div');
            root.id = 'antidetect-root';
            view.appendChild(root);
        }
        if (!root.dataset.adReady) {
            root.innerHTML = pageTemplate();
            root.dataset.adReady = '1';
            refreshIcons();
        }
        return root;
    }

    /* ---------- Rendering ---------- */

    function profileCardHtml(p) {
        const profile = p && typeof p === 'object' ? p : {};
        const id = str(profile.id);
        const name = str(profile.name) || 'Unnamed profile';
        const fingerprint = profile.fingerprint && typeof profile.fingerprint === 'object' ? profile.fingerprint : {};
        const language = fingerprint.language && typeof fingerprint.language === 'object' ? fingerprint.language : {};
        const template = str(profile.template || fingerprint.template) || DEFAULT_TEMPLATE;
        const locale = str(profile.locale || language.tag) || DEFAULT_LOCALE;
        const timezone = str(profile.timezone || (fingerprint.timezone && fingerprint.timezone.iana)) || DEFAULT_TIMEZONE;
        const proxy = profile.proxy && typeof profile.proxy === 'object' ? profile.proxy : null;
        const proxyOn = profile.proxyEnabled === true || !!(proxy && proxy.enabled === true);
        const extensions = Math.max(0, Number(profile.extensionCount) || 0);
        const status = statusInfo(profile);
        const running = status.opened;
        const pending = status.pending;
        const openish = running || pending;
        const note = str(profile.note).trim();
        const tags = Array.isArray(profile.tags) ? profile.tags.map((tag) => '#' + str(tag)).join(' ') : '';
        const identity = note || tags ? (note && tags ? note + ' · ' + tags : (note || tags)) : 'No note';
        const fingerprintSummary = template + ' · ' + locale + ' · ' + timezone;
        const lastUsed = lastUsedLabel(profile.lastUsedAt) || 'Never used';
        const cookiesDisabled = !running || pending
            ? ' disabled title="Open the Chrome profile before managing cookies" aria-label="Open the Chrome profile before managing cookies"'
            : '';
        const menuCookiesDisabled = !running || pending ? ' disabled title="Open this Chrome profile first"' : '';
        const location = [profile.country, profile.city].map((v) => str(v).trim()).filter(Boolean).join(', ');
        // The dedicated proxy chip already shows type/host/port; keep this
        // line to identity/location only so the compact row does not repeat it.
        let locationSummary = location || (proxyOn ? 'Proxy enabled' : 'No proxy');
        const windowButtons = openish
            ? '<button type="button" class="ad-btn ad-btn-primary ad-btn-compact" data-ad-action="focus-profile-window" data-id="' + esc(id) + '" title="Focus this browser window">' + icon('eye') + 'Opened</button>' +
              '<button type="button" class="ad-btn ad-btn-secondary ad-btn-compact" data-ad-action="close-profile-window" data-id="' + esc(id) + '" title="Close this browser">' + icon('x') + 'Close</button>'
            : '<button type="button" class="ad-btn ad-btn-primary ad-btn-compact" data-ad-action="open" data-id="' + esc(id) + '">' + icon('play') + 'Run</button>';
        const menuWindowItems = openish
            ? '\n        <button type="button" class="ad-menu-item" data-ad-action="focus-profile-window" data-id="' + esc(id) + '" role="menuitem">' + icon('eye') + 'Focus browser</button>' +
              '\n        <button type="button" class="ad-menu-item" data-ad-action="close-profile-window" data-id="' + esc(id) + '" role="menuitem">' + icon('x') + 'Close browser</button>'
            : '';
        return [
            '<article class="ad-profile-card ad-profile-row" data-profile-id="' + esc(id) + '" tabindex="-1">',
            '  <div class="ad-row-name">',
            '    <button type="button" class="ad-profile-name ad-profile-name-edit" data-ad-action="rename" data-id="' + esc(id) + '" title="Click to rename">' + esc(name) + '</button>',
            '    <span class="ad-row-note">' + esc(identity) + '</span>',
            '  </div>',
            '  <span class="ad-status ' + status.className + '" data-status="' + esc(status.key) + '">' + esc(status.label) + '</span>',
            '  <div class="ad-row-detail ad-row-proxy">',
            '    ' + proxyChipHtml(profile),
            '    <span>' + esc(locationSummary) + '</span>',
            '    <span class="ad-row-subdetail">' + esc(fingerprintSummary) + ' · ' + esc(lastUsed) + ' · ' +
                extensions + (extensions === 1 ? ' extension' : ' extensions') + '</span>',
            '  </div>',
            '  <div class="ad-row-actions">',
            '    ' + windowButtons,
            '    <button type="button" class="ad-btn ad-btn-secondary ad-btn-compact" data-ad-action="cookies" data-id="' + esc(id) + '"' + cookiesDisabled + '>Cookies</button>',
            '    <button type="button" class="ad-icon-btn ad-row-icon" data-ad-action="extensions" data-id="' + esc(id) + '" aria-label="Open extensions folder for ' + esc(name) + '" title="Extensions">' + icon('folder-open') + '</button>',
            '    <button type="button" class="ad-icon-btn ad-row-icon ad-btn-quiet-danger" data-ad-action="delete" data-id="' + esc(id) + '" aria-label="Delete ' + esc(name) + '" title="Delete">' + icon('trash-2') + '</button>',
            '    <button type="button" class="ad-hover-settings" data-ad-action="edit" data-id="' + esc(id) + '">' + icon('settings-2') + 'Settings</button>',
            '    <div class="ad-menu-wrap">',
            '      <button type="button" class="ad-icon-btn ad-menu-trigger" data-ad-action="menu-toggle" data-id="' + esc(id) + '" aria-label="More actions for ' + esc(name) + '" aria-haspopup="true" aria-expanded="false">' + icon('more-vertical') + '</button>',
            '      <div class="ad-menu" id="ad-menu-' + esc(id) + '" data-ad-menu hidden role="menu">' + menuWindowItems,
            '        <button type="button" class="ad-menu-item" data-ad-action="edit" data-id="' + esc(id) + '" role="menuitem">' + icon('settings-2') + 'Edit settings</button>',
            '        <button type="button" class="ad-menu-item" data-ad-action="test-proxy" data-id="' + esc(id) + '" role="menuitem">' + icon('globe') + 'Test proxy</button>',
            '        <button type="button" class="ad-menu-item" data-ad-action="export-cookies" data-id="' + esc(id) + '" role="menuitem"' + menuCookiesDisabled + '>' + icon('cookie') + 'Export cookies</button>',
            '        <button type="button" class="ad-menu-item" data-ad-action="clone" data-id="' + esc(id) + '" role="menuitem">' + icon('copy-plus') + 'Clone profile</button>',
            '        <button type="button" class="ad-menu-item" data-ad-action="export-profile" data-id="' + esc(id) + '" role="menuitem">' + icon('download') + 'Export profile ZIP</button>',
            '        <button type="button" class="ad-menu-item" data-ad-action="extensions" data-id="' + esc(id) + '" role="menuitem">' + icon('folder-open') + 'Open extensions folder</button>',
            '        <button type="button" class="ad-menu-item" data-ad-action="copy-id" data-id="' + esc(id) + '" role="menuitem">' + icon('clipboard-copy') + 'Copy profile ID</button>',
            '        <button type="button" class="ad-menu-item ad-menu-item-danger" data-ad-action="delete" data-id="' + esc(id) + '" role="menuitem">' + icon('trash-2') + 'Delete profile</button>',
            '      </div>',
            '    </div>',
            '  </div>',
            '</article>'
        ].join('\n');
    }

    function railRowHtml(p) {
        const profile = p && typeof p === 'object' ? p : {};
        const id = str(profile.id);
        const name = str(profile.name) || 'Unnamed profile';
        const status = statusInfo(profile);
        const note = str(profile.note).trim() || 'No note';
        return [
            '<button type="button" class="ad-rail-item" data-ad-action="focus-profile" data-id="' + esc(id) + '">',
            '  <span class="ad-rail-name">' + esc(name) + '</span>',
            '  <span class="ad-rail-note">' + esc(note) + '</span>',
            '  <span class="ad-status ' + status.className + '" data-status="' + esc(status.key) + '">' + esc(status.label) + '</span>',
            '  ' + proxyChipHtml(profile),
            '</button>'
        ].join('');
    }

    function showLoadingSkeleton() {
        const list = el('ad-profile-list');
        if (!list) return;
        const row = '<div class="ad-profile-card ad-profile-row ad-skeleton-row" aria-hidden="true">' +
            '<div class="ad-skeleton" style="width:70%;height:18px"></div>' +
            '<div class="ad-skeleton" style="height:18px"></div>' +
            '<div class="ad-skeleton" style="width:80%"></div>' +
            '<div class="ad-skeleton" style="width:85%"></div>' +
            '<div class="ad-skeleton" style="width:70%"></div>' +
            '<div class="ad-skeleton" style="width:60%"></div>' +
            '<div class="ad-skeleton" style="height:36px"></div>' +
            '</div>';
        list.innerHTML = '<div class="ad-loading" aria-busy="true">' + row + row + '</div>';
        const rail = el('ad-profile-rail-list');
        if (rail) rail.innerHTML = '';
        hide(el('ad-profile-table-head'));
        hide(el('ad-empty-state'));
    }

    function showError(message) {
        const banner = el('ad-error-banner');
        const text = el('ad-error-message');
        if (text) text.textContent = message || 'Something went wrong. Please try again.';
        show(banner);
    }

    function applyBusyState() {
        const root = el('antidetect-root');
        if (!root) return;
        const busy = !!S.busy;
        root.querySelectorAll('button[data-ad-action], button[id^="ad-"]').forEach((btn) => {
            // Creating a profile never depends on a browser binary or on another action.
            if (btn.dataset.adAction === 'new-profile') {
                btn.disabled = false;
                return;
            }
            if (btn.dataset.adAction === 'cookies') {
                btn.disabled = busy || isRunning(findProfile(btn.dataset.id)) || isPending(findProfile(btn.dataset.id));
                return;
            }
            btn.disabled = busy;
        });
        const toggle = el('ad-create-proxy-toggle');
        const proxyFields = el('ad-create-proxy-fields');
        const proxyType = el('ad-create-proxy-type');
        const host = el('ad-create-proxy-host');
        const port = el('ad-create-proxy-port');
        const proxyUser = el('ad-create-proxy-username');
        const proxyPass = el('ad-create-proxy-password');
        const proxyOn = !!(toggle && toggle.checked);
        const pasteBtn = el('ad-create-proxy-paste');
        const testBtn = el('ad-create-proxy-test');
        if (pasteBtn) pasteBtn.disabled = busy || !proxyOn;
        if (testBtn) testBtn.disabled = busy || !proxyOn;
        if (proxyFields) {
            if (toggle && toggle.checked) show(proxyFields);
            else hide(proxyFields);
        }
        if (toggle && host && port) {
            if (proxyType) proxyType.disabled = busy || !toggle.checked;
            host.disabled = busy || !toggle.checked;
            port.disabled = busy || !toggle.checked;
            if (proxyUser) proxyUser.disabled = busy || !toggle.checked;
            if (proxyPass) proxyPass.disabled = busy || !toggle.checked;
        }
    }

    function setBusy(key) {
        S.busy = key || '';
        applyBusyState();
    }

    /* Push events coalesce behind one flag: never reload while an action or a
     * load is in flight. A single reload runs once the current work settles. */
    function endBusy() {
        setBusy('');
        if (S.reloadPending && !S.loading) {
            S.reloadPending = false;
            load();
        }
    }

    function renderContent() {
        ensureRoot();
        const state = S.state || normalizeState({});
        const path = el('ad-storage-path');
        if (path) { path.textContent = state.root || 'No storage folder selected'; path.title = state.root || ''; }
        const count = el('ad-profile-count');
        if (count) {
            const n = state.profiles.length;
            count.textContent = n + (n === 1 ? ' profile' : ' profiles');
        }
        const list = el('ad-profile-list');
        const rail = el('ad-profile-rail-list');
        const empty = el('ad-empty-state');
        const tableHead = el('ad-profile-table-head');
        closeProfileMenu();
        if (tableHead) {
            if (S.error || !state.profiles.length) hide(tableHead);
            else show(tableHead);
        }
        if (list) {
            list.innerHTML = S.error ? '' : state.profiles.map(profileCardHtml).join('');
        }
        if (rail) {
            rail.innerHTML = S.error ? '' : state.profiles.map(railRowHtml).join('');
        }
        if (empty) {
            if (S.error || state.profiles.length) hide(empty);
            else show(empty);
        }
        applyBusyState();
        refreshIcons();
    }

    function focusViewIfVisible() {
        const view = el('view-antidetect');
        if (!view || typeof view.focus !== 'function' || view.hidden) return;
        if (!view.hasAttribute('tabindex')) view.setAttribute('tabindex', '-1');
        try {
            if (getComputedStyle(view).display === 'none' || view.getClientRects().length === 0) return;
        } catch (_) { return; }
        try { view.focus({ preventScroll: true }); } catch (_) { view.focus(); }
    }

    function focusProfile(id) {
        const root = el('antidetect-root');
        if (!root) return;
        const cards = Array.prototype.slice.call(root.querySelectorAll('.ad-profile-card[data-profile-id]'));
        const card = id ? cards.find((c) => c.dataset.profileId === String(id)) : cards[0];
        const target = card || el('ad-profile-list');
        if (target && typeof target.focus === 'function') {
            try { target.focus({ preventScroll: true }); } catch (_) { target.focus(); }
        }
    }

    /* ---------- Actions ---------- */

    async function load() {
        if (S.loading) { S.reloadPending = true; return S.state; }
        S.loading = true;
        ensureRoot();
        S.error = false;
        setBusy('load');
        showLoadingSkeleton();
        hide(el('ad-error-banner'));
        try {
            const res = await call('antidetectState');
            setBusy('');
            if (!res || res.ok === false) {
                S.error = true;
                showError(messageOf(res, 'Could not load profiles. Check the app and try again.'));
                renderContent();
                toast('error', 'Could not load anti-detect profiles.');
                return null;
            }
            S.state = normalizeState(res);
            renderContent();
            focusViewIfVisible();
            return S.state;
        } finally {
            S.loading = false;
            if (S.reloadPending) {
                S.reloadPending = false;
                load();
            }
        }
    }

    function render(state) {
        ensureRoot();
        if (state) {
            S.state = normalizeState(state);
            S.error = false;
            hide(el('ad-error-banner'));
        } else if (!S.state) {
            S.state = normalizeState({});
        }
        renderContent();
    }

    /* ---------- Profile overflow menu ---------- */

    function closeProfileMenu() {
        const root = el('antidetect-root');
        if (!root || !S.menuProfileId) return;
        const menu = root.querySelector('[data-ad-menu]');
        const trigger = root.querySelector('.ad-menu-trigger[aria-expanded="true"]');
        if (menu) { hide(menu); menu.removeAttribute('aria-expanded'); }
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
        S.menuProfileId = '';
    }

    function toggleProfileMenu(id, trigger) {
        const root = el('antidetect-root');
        if (!root) return;
        const wasOpen = S.menuProfileId === String(id);
        closeProfileMenu();
        if (wasOpen) return;
        const card = trigger && trigger.closest ? trigger.closest('.ad-profile-card') : null;
        const menu = card && card.querySelector('[data-ad-menu]');
        if (!menu) return;
        S.menuProfileId = String(id);
        show(menu);
        menu.setAttribute('aria-expanded', 'true');
        if (trigger) trigger.setAttribute('aria-expanded', 'true');
        const first = menu.querySelector('button:not([disabled])');
        if (first) focusNode(first);
    }

    function startRename(id, button) {
        if (!button || button.dataset.adRenaming === '1') return;
        closeProfileMenu();
        const original = str(button.textContent).trim();
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'ad-input ad-rename-input';
        input.maxLength = 120;
        input.value = original;
        input.setAttribute('aria-label', 'Profile name');
        button.replaceWith(input);
        input.focus();
        input.select();
        let settled = false;
        const finish = async (save) => {
            if (settled) return;
            settled = true;
            const value = str(input.value).trim();
            if (!save || !value || value === original) { renderContent(); return; }
            setBusy('rename');
            const res = await call('antidetectProfileUpdate', { id: id, name: value });
            endBusy();
            if (!res || res.ok === false) {
                toast('error', messageOf(res, 'Could not rename the profile.'));
                renderContent();
                return;
            }
            toast('success', 'Profile renamed.');
            await load();
        };
        input.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter') { e.preventDefault(); finish(true); }
            else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        });
        input.addEventListener('click', (e) => e.stopPropagation());
        input.addEventListener('blur', () => finish(true));
    }

    /* ---------- Modal focus trap ---------- */

    function visibleWithin(node, root) {
        let cur = node;
        while (cur && cur !== root) {
            if (cur.hidden || (cur.classList && cur.classList.contains('hidden'))) return false;
            cur = cur.parentElement;
        }
        return true;
    }

    function focusableIn(modal) {
        if (!modal) return [];
        return Array.prototype.slice.call(modal.querySelectorAll(FOCUSABLE))
            .filter((node) => visibleWithin(node, modal));
    }

    function focusNode(node) {
        if (!node || typeof node.focus !== 'function') return;
        try { node.focus({ preventScroll: true }); } catch (_) { node.focus(); }
    }

    function openModal(id, preferredFocus, trigger) {
        const modal = el(id);
        if (!modal) return;
        S.modalTrigger = trigger || document.activeElement || null;
        S.activeModalId = id;
        show(modal);
        const items = focusableIn(modal);
        const initial = items.indexOf(preferredFocus) >= 0 ? preferredFocus : items[0];
        focusNode(initial);
    }

    function closeModal(id) {
        const modal = el(id);
        if (!modal || modal.hidden) return;
        hide(modal);
        if (S.activeModalId === id) {
            S.activeModalId = '';
            const trigger = S.modalTrigger;
            S.modalTrigger = null;
            if (trigger && document.contains(trigger)) focusNode(trigger);
        }
    }

    function trapTab(e) {
        const modal = S.activeModalId && el(S.activeModalId);
        if (!modal || modal.hidden) return;
        const items = focusableIn(modal);
        if (!items.length) { e.preventDefault(); return; }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
            if (active === first || !modal.contains(active)) { e.preventDefault(); focusNode(last); }
        } else if (active === last || !modal.contains(active)) {
            e.preventDefault();
            focusNode(first);
        }
    }

    function openCreate(trigger) {
        const form = el('ad-create-form');
        if (form) form.reset();
        const name = el('ad-create-name');
        const note = el('ad-create-note');
        const template = el('ad-create-template');
        const locale = el('ad-create-locale');
        const timezone = el('ad-create-timezone');
        const toggle = el('ad-create-proxy-toggle');
        const proxyType = el('ad-create-proxy-type');
        const host = el('ad-create-proxy-host');
        const port = el('ad-create-proxy-port');
        const proxyUser = el('ad-create-proxy-username');
        const proxyPass = el('ad-create-proxy-password');
        const proxyStatus = el('ad-create-proxy-status');
        if (name) name.value = '';
        if (note) note.value = '';
        if (template) template.value = DEFAULT_TEMPLATE;
        if (locale) locale.value = DEFAULT_LOCALE;
        if (timezone) timezone.value = DEFAULT_TIMEZONE;
        if (toggle) toggle.checked = false;
        if (proxyType) proxyType.value = 'http';
        if (host) host.value = '';
        if (port) port.value = '';
        if (proxyUser) proxyUser.value = '';
        if (proxyPass) proxyPass.value = '';
        if (proxyStatus) { proxyStatus.textContent = ''; hide(proxyStatus); }
        hide(el('ad-create-error'));
        applyBusyState();
        openModal('ad-create-modal', name, trigger);
    }

    function isValidProxyHost(host) {
        if (!host || host.length > 253 || /\s/.test(host)) return false;
        if (host.charAt(0) === '[' && host.charAt(host.length - 1) === ']') {
            const ip6 = host.slice(1, -1);
            return ip6.indexOf(':') >= 0 && /^[0-9a-f:.]+$/i.test(ip6);
        }
        const labels = host.split('.');
        if (!labels.length || labels.length > 127) return false;
        const labelRe = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
        if (!labels.every((label) => labelRe.test(label))) return false;
        if (labels.every((label) => /^\d+$/.test(label))) {
            return labels.length === 4 && labels.every((label) => Number(label) <= 255);
        }
        return true;
    }

    /* Pure parser for the first proxy in a pasted feed. Accepts host:port,
     * host:port:user:pass and user:pass@host:port with an optional scheme.
     * Credentials are decoded into password inputs only; status text never
     * includes any part of the credential segment. */
    function decodeFeedCredential(value) {
        try { return decodeURIComponent(str(value)); }
        catch (_) { return str(value); }
    }

    function cleanFeedCredential(value) {
        const text = decodeFeedCredential(value);
        if (!text || text.length > 1024 || /[\u0000-\u001f\u007f]/.test(text)) return null;
        return text;
    }

    function parseCreateProxyFeed(raw, currentType) {
        const segments = str(raw).split(/[\n;]/);
        let line = '';
        for (let i = 0; i < segments.length; i += 1) {
            if (segments[i].trim()) { line = segments[i].trim(); break; }
        }
        if (!line) return null;

        let scheme = '';
        const schemeMatch = /^([a-z][a-z0-9+.-]*):\/\//i.exec(line);
        if (schemeMatch) {
            scheme = schemeMatch[1].toLowerCase();
            if (['http', 'https', 'socks5'].indexOf(scheme) < 0) return null;
            line = line.slice(schemeMatch[0].length).trim();
        }

        let username = '';
        let password = '';
        const at = line.lastIndexOf('@');
        if (at >= 0) {
            const userinfo = line.slice(0, at);
            const userColon = userinfo.indexOf(':');
            const rawUser = userColon < 0 ? userinfo : userinfo.slice(0, userColon);
            const rawPass = userColon < 0 ? '' : userinfo.slice(userColon + 1);
            username = cleanFeedCredential(rawUser);
            password = cleanFeedCredential(rawPass);
            if (!username || !password) return null;
            line = line.slice(at + 1).trim();
        }

        let host = '';
        let tail = '';
        if (line.charAt(0) === '[') {
            const close = line.indexOf(']');
            if (close < 0) return null;
            host = line.slice(0, close + 1);
            tail = line.slice(close + 1);
            if (tail.charAt(0) !== ':') return null;
            tail = tail.slice(1);
        } else {
            const colon = line.indexOf(':');
            if (colon < 0) return null;
            host = line.slice(0, colon).trim();
            tail = line.slice(colon + 1);
        }
        const portMatch = /^(\d+)(?::([\s\S]*))?$/.exec(tail);
        if (!portMatch) return null;
        const port = Number(portMatch[1]);
        if (!isValidProxyHost(host) || port < 1 || port > 65535) return null;

        if (at < 0 && typeof portMatch[2] === 'string') {
            const extra = portMatch[2];
            const userColon = extra.indexOf(':');
            if (userColon > 0) {
                username = cleanFeedCredential(extra.slice(0, userColon));
                password = cleanFeedCredential(extra.slice(userColon + 1));
            }
            if (!username || !password) return null;
        }
        if ((username ? 1 : 0) !== (password ? 1 : 0)) return null;

        const fallback = ['http', 'https', 'socks5'].indexOf(str(currentType)) >= 0 ? str(currentType) : 'http';
        return { type: scheme || fallback, host: host, port: port, username: username, password: password };
    }

    function showCreateProxyError(message) {
        const text = str(message).trim() || 'Could not read the proxy.';
        const status = el('ad-create-proxy-status');
        const errorEl = el('ad-create-error');
        if (status) { status.textContent = text; show(status); }
        if (errorEl) { errorEl.textContent = text; show(errorEl); }
    }

    async function pasteCreateProxy() {
        const toggle = el('ad-create-proxy-toggle');
        const typeEl = el('ad-create-proxy-type');
        const hostEl = el('ad-create-proxy-host');
        const portEl = el('ad-create-proxy-port');
        const userEl = el('ad-create-proxy-username');
        const passEl = el('ad-create-proxy-password');
        const status = el('ad-create-proxy-status');
        const errorEl = el('ad-create-error');
        let raw = null;
        if (window.electronAPI && typeof window.electronAPI.clipboardReadText === 'function') {
            try {
                const res = await call('clipboardReadText');
                if (typeof res === 'string' && res) raw = res;
                else if (res && typeof res === 'object' && res.ok !== false && typeof res.text === 'string' && res.text) raw = res.text;
            } catch (_) { raw = null; }
        }
        if (raw === null && navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
            try {
                const text = await navigator.clipboard.readText();
                if (typeof text === 'string') raw = text;
            } catch (_) { raw = null; }
        }
        if (raw === null) {
            showCreateProxyError('Clipboard access was denied or is unavailable. No proxy was read.');
            return;
        }
        let parsed;
        try { parsed = parseCreateProxyFeed(raw, typeEl && typeEl.value); }
        catch (_) { parsed = null; }
        if (!parsed) {
            showCreateProxyError('Unsupported proxy. Use host:port, host:port:user:pass or user:pass@host:port.');
            return;
        }
        if (toggle) toggle.checked = true;
        if (typeEl) typeEl.value = parsed.type;
        if (hostEl) hostEl.value = parsed.host;
        if (portEl) portEl.value = String(parsed.port);
        if (userEl) userEl.value = parsed.username;
        if (passEl) passEl.value = parsed.password;
        hide(errorEl);
        applyBusyState();
        const label = 'Proxy pasted: ' + parsed.host + ':' + parsed.port;
        if (status) { status.textContent = label; show(status); }
        toast('success', label);
    }

    async function testCreateProxy() {
        const toggle = el('ad-create-proxy-toggle');
        const typeEl = el('ad-create-proxy-type');
        const hostEl = el('ad-create-proxy-host');
        const portEl = el('ad-create-proxy-port');
        const userEl = el('ad-create-proxy-username');
        const passEl = el('ad-create-proxy-password');
        const status = el('ad-create-proxy-status');
        const errorEl = el('ad-create-error');
        if (!toggle || !toggle.checked) {
            showCreateProxyError('Turn on "Use a proxy" before testing it.');
            return;
        }
        const host = str(hostEl && hostEl.value).trim();
        const portRaw = str(portEl && portEl.value).trim();
        const port = Number(portRaw);
        if (!host || !/^\d+$/.test(portRaw) || port < 1 || port > 65535) {
            showCreateProxyError('Enter a proxy host and a port between 1 and 65535 before testing.');
            return;
        }
        const type = str(typeEl && typeEl.value) || 'http';
        const username = str(userEl && userEl.value).trim();
        const password = str(passEl && passEl.value);
        if ((username ? 1 : 0) !== (password ? 1 : 0)) {
            showCreateProxyError('Enter both the proxy user and password, or leave both blank.');
            return;
        }
        if (status) { status.textContent = 'Testing proxy…'; show(status); }
        hide(errorEl);
        setBusy('create-proxy-test');
        const res = await call('proxyTest', {
            type: type, host: host, port: port,
            username: username, password: password
        });
        endBusy();
        if (!res || res.ok === false) {
            const detail = str(res && (res.message || res.code)).trim() || 'Proxy did not return a usable response.';
            if (status) { status.textContent = detail; show(status); }
            if (errorEl) { errorEl.textContent = detail; show(errorEl); }
            toast('error', detail);
            return;
        }
        const httpStatus = res && typeof res === 'object' ? res.status : null;
        const label = httpStatus ? 'Proxy reachable — HTTP ' + str(httpStatus).trim() : 'Proxy reachable.';
        if (status) { status.textContent = label; show(status); }
        hide(errorEl);
        toast('success', label);
    }

    async function createProfile() {
        const nameEl = el('ad-create-name');
        const errorEl = el('ad-create-error');
        const name = str(nameEl && nameEl.value).trim();
        if (!name) {
            if (errorEl) { errorEl.textContent = 'Enter a profile name.'; show(errorEl); }
            if (nameEl) nameEl.focus();
            return;
        }
        let proxy = null;
        const toggle = el('ad-create-proxy-toggle');
        if (toggle && toggle.checked) {
            const hostEl = el('ad-create-proxy-host');
            const portEl = el('ad-create-proxy-port');
            const userEl = el('ad-create-proxy-username');
            const passEl = el('ad-create-proxy-password');
            const host = str(hostEl && hostEl.value).trim();
            const portRaw = str(portEl && portEl.value).trim();
            const port = Number(portRaw);
            if (!host || !/^\d+$/.test(portRaw) || port < 1 || port > 65535) {
                if (errorEl) { errorEl.textContent = 'Enter a proxy host and a port between 1 and 65535.'; show(errorEl); }
                return;
            }
            const typeEl = el('ad-create-proxy-type');
            const type = str(typeEl && typeEl.value) || 'http';
            const username = str(userEl && userEl.value).trim();
            const password = str(passEl && passEl.value);
            if ((username ? 1 : 0) !== (password ? 1 : 0)) {
                if (errorEl) { errorEl.textContent = 'Enter both the proxy user and password, or leave both blank.'; show(errorEl); }
                return;
            }
            proxy = {
                enabled: true, type: type, host: host, port: port,
                username: username, password: password
            };
        }
        const noteEl = el('ad-create-note');
        const templateEl = el('ad-create-template');
        const localeEl = el('ad-create-locale');
        const timezoneEl = el('ad-create-timezone');
        const payload = {
            name: name,
            note: str(noteEl && noteEl.value).trim(),
            template: str(templateEl && templateEl.value) || DEFAULT_TEMPLATE,
            locale: str(localeEl && localeEl.value) || DEFAULT_LOCALE,
            timezone: str(timezoneEl && timezoneEl.value) || DEFAULT_TIMEZONE
        };
        if (proxy) payload.proxy = proxy;
        hide(errorEl);
        setBusy('create');
        const res = await call('antidetectProfileCreate', payload);
        endBusy();
        if (!res || res.ok === false) {
            if (errorEl) { errorEl.textContent = messageOf(res, 'Could not create the profile. Please try again.'); show(errorEl); }
            toast('error', messageOf(res, 'Could not create the profile.'));
            return;
        }
        closeModal('ad-create-modal');
        toast('success', 'Profile created.');
        await load();
        focusProfile(res.profile && res.profile.id);
    }

    /* ---------- One-click ordered proxy profile setup ---------- */

    function parseBulkProxyLine(line) {
        const parts = String(line || '').trim().split(':');
        if (parts.length < 4) return null;
        const host = parts[0].trim();
        const portRaw = parts[1].trim();
        const port = Number(portRaw);
        if (!host || !/^\d+$/.test(portRaw) || port < 1 || port > 65535) return null;
        return {
            host: host,
            port: port,
            username: parts.slice(2, -1).join(':'),
            password: parts[parts.length - 1]
        };
    }

    function openBulk(trigger) {
        const text = el('ad-bulk-proxy-lines');
        const type = el('ad-bulk-proxy-type');
        const status = el('ad-bulk-status');
        const error = el('ad-bulk-error');
        if (text) text.value = '';
        if (type) type.value = 'http';
        if (status) { status.textContent = ''; hide(status); }
        hide(error);
        openModal('ad-bulk-modal', text, trigger);
    }

    function setBulkStatus(message) {
        const status = el('ad-bulk-status');
        if (!status) return;
        status.textContent = message || '';
        if (message) show(status); else hide(status);
    }

    async function createBulkProfiles() {
        const textEl = el('ad-bulk-proxy-lines');
        const typeEl = el('ad-bulk-proxy-type');
        const errorEl = el('ad-bulk-error');
        const rawLines = str(textEl && textEl.value)
            .split(/[\n;]+/).map((s) => s.trim()).filter(Boolean);
        if (!rawLines.length || rawLines.length > 100) {
            if (errorEl) { errorEl.textContent = 'Paste between 1 and 100 proxy lines.'; show(errorEl); }
            return;
        }
        const proxies = rawLines.map(parseBulkProxyLine);
        if (proxies.some((p) => !p)) {
            if (errorEl) { errorEl.textContent = 'Use host:port:username:password for every line.'; show(errorEl); }
            return;
        }
        const type = str(typeEl && typeEl.value) || 'http';
        hide(errorEl);
        setBusy('bulk-create');
        const createdIds = [];
        try {
            for (let i = 0; i < proxies.length; i++) {
                setBulkStatus('Creating profile ' + (i + 1) + ' of ' + proxies.length + ' in pasted order…');
                const meta = BULK_META[i % BULK_META.length];
                const payload = {
                    name: 'Proxy profile ' + (i + 1),
                    note: 'Created in order from the pasted proxy list.',
                    template: meta.template,
                    locale: meta.locale,
                    timezone: meta.timezone,
                    country: meta.country,
                    city: meta.city,
                    languageMode: 'manual',
                    timezoneMode: 'manual',
                    proxy: {
                        enabled: true,
                        type: type,
                        host: proxies[i].host,
                        port: proxies[i].port,
                        username: proxies[i].username,
                        password: proxies[i].password
                    }
                };
                const res = await call('antidetectProfileCreate', payload);
                if (!res || res.ok === false) {
                    throw new Error(messageOf(res, 'Could not create the profile.'));
                }
                createdIds.push(res.profile && res.profile.id);
            }
            setBulkStatus('Created ' + createdIds.length + ' profiles in pasted order.');
        } catch (err) {
            const message = (err && err.message) || 'Could not create the profiles.';
            if (errorEl) { errorEl.textContent = message; show(errorEl); }
            toast('error', message);
            endBusy();
            return;
        }
        endBusy();
        closeModal('ad-bulk-modal');
        toast('success', createdIds.length + ' profiles created in pasted order.');
        await load();
        if (createdIds.length) focusProfile(createdIds[0]);
    }

    function testProxy(id) {
        const profileId = id || S.editProfileId;
        if (!profileId) { toast('error', 'Choose a profile first.'); return; }
        const modal = S.activeModalId && el(S.activeModalId);
        if (modal) closeModal(modal.id);
        runProfile(profileId, BULK_TEST_URL);
    }

    /* ---------- Profile details, editing and cloning ---------- */

    function fieldValue(id) {
        const node = el(id);
        return node ? str(node.value).trim() : '';
    }

    function fieldNumber(id, fallback) {
        const raw = fieldValue(id);
        if (!raw) return fallback;
        const n = Number(raw);
        return Number.isFinite(n) ? n : fallback;
    }

    function setFieldValue(id, value) {
        const node = el(id);
        if (node) node.value = value === null || value === undefined ? '' : String(value);
    }

    function setFieldDisabled(id, disabled) {
        const node = el(id);
        if (node) node.disabled = !!disabled;
    }

    function applyEditModeState() {
        [['ad-edit-country-mode', 'ad-edit-country'],
         ['ad-edit-timezone-mode', 'ad-edit-timezone'],
         ['ad-edit-language-mode', 'ad-edit-language']].forEach((pair) => {
            const mode = fieldValue(pair[0]) === 'manual' ? 'manual' : 'auto';
            setFieldDisabled(pair[1], mode === 'auto');
            const node = el(pair[1]);
            if (node && mode === 'auto') node.placeholder = 'Detected automatically';
        });
    }

    function applyProxyModeState() {
        const mode = fieldValue('ad-edit-proxy-mode') || 'direct';
        const enabled = mode !== 'direct';
        ['ad-edit-proxy-host', 'ad-edit-proxy-port', 'ad-edit-proxy-username', 'ad-edit-proxy-password']
            .forEach((id) => setFieldDisabled(id, !enabled));
        setFieldDisabled('ad-edit-proxy-file', !enabled);
        setFieldDisabled('ad-edit-proxy-entries', !enabled || !S.proxyEntries.length);
    }

    function populateProxyEntries() {
        const select = el('ad-edit-proxy-entries');
        const field = el('ad-edit-proxy-entry-field');
        const hint = el('ad-edit-proxy-user-hint');
        if (!select || !field) return;
        if (!S.proxyEntries.length) {
            select.innerHTML = '';
            hide(field);
            if (hint) hint.textContent = 'Credentials are encrypted on this device and never shown again.';
            return;
        }
        select.innerHTML = '<option value="">Choose a proxy from the file</option>' + S.proxyEntries.map((entry) => {
            const label = str(entry.type).toUpperCase() + ' · ' + str(entry.host) + ':' + str(entry.port) +
                (entry.usernameMasked ? ' · ' + str(entry.usernameMasked) : '');
            return '<option value="' + esc(entry.index) + '">' + esc(label) + '</option>';
        }).join('');
        show(field);
        if (hint) hint.textContent = 'Choose a row to use its saved credentials. They stay encrypted on this device.';
    }

    function handleProxyEntryChange() {
        const index = fieldValue('ad-edit-proxy-entries');
        const entry = S.proxyEntries.find((item) => String(item.index) === String(index));
        if (!entry) return;
        const mode = ['http', 'https', 'socks5'].indexOf(str(entry.type)) >= 0 ? str(entry.type) : 'http';
        setFieldValue('ad-edit-proxy-mode', mode);
        setFieldValue('ad-edit-proxy-host', entry.host);
        setFieldValue('ad-edit-proxy-port', entry.port);
        setFieldValue('ad-edit-proxy-username', '');
        setFieldValue('ad-edit-proxy-password', '');
        const hint = el('ad-edit-proxy-user-hint');
        if (hint) hint.textContent = 'Using saved credentials for ' + str(entry.usernameMasked || 'this proxy') + '.';
        applyProxyModeState();
    }

    async function handleProxyFilePick() {
        setBusy('proxy-file');
        const res = await call('antidetectProxyFilePick');
        endBusy();
        if (res && res.canceled === true) { toast('info', 'Proxy file selection canceled.'); return; }
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not read the proxy list.')); return; }
        S.proxyToken = str(res.token);
        S.proxyEntries = Array.isArray(res.entries) ? res.entries : [];
        populateProxyEntries();
        applyProxyModeState();
        toast('success', S.proxyEntries.length + ' proxies loaded from the file.');
    }

    function populateEdit(detail) {
        const d = detail && typeof detail === 'object' ? detail : {};
        const p = d.profile && typeof d.profile === 'object' ? d.profile : {};
        const f = d.fingerprint && typeof d.fingerprint === 'object' ? d.fingerprint : {};
        const noise = f.noise && typeof f.noise === 'object' ? f.noise : {};
        const hw = f.hardware && typeof f.hardware === 'object' ? f.hardware : {};
        const media = f.mediaDevices && typeof f.mediaDevices === 'object' ? f.mediaDevices : {};
        const geo = f.geolocation && typeof f.geolocation === 'object' ? f.geolocation : {};
        const proxy = d.proxy && typeof d.proxy === 'object' ? d.proxy : {};
        const vendor = str(f.gpuVendor || (f.webgl && f.webgl.vendor));
        const renderer = str(f.gpuRenderer || (f.webgl && f.webgl.renderer));
        let pairIndex = GPU_PAIRS.findIndex((pair) => pair[0] === vendor && pair[1] === renderer);
        if (pairIndex < 0 && renderer) {
            /* Legacy profiles saved "Google Inc. (NVIDIA)" style vendors. Match
             * the exact renderer and require the company to agree before
             * selecting, so an old profile shows its real GPU, not a default. */
            const legacy = /\((NVIDIA|AMD|Intel)\)/.exec(vendor);
            const rendererCompany = /^ANGLE \((NVIDIA|AMD|Intel),/.exec(renderer);
            const company = legacy ? legacy[1]
                : (['NVIDIA', 'AMD', 'Intel'].indexOf(vendor) >= 0 ? vendor
                    : (rendererCompany ? rendererCompany[1] : ''));
            if (company) {
                pairIndex = GPU_PAIRS.findIndex((pair) => pair[1] === renderer && pair[0] === company);
            }
        }
        const status = el('ad-edit-status');
        if (status) status.textContent = str(p.status || 'closed') + ' · ' + str(d.root || '');

        setFieldValue('ad-edit-name', p.name);
        setFieldValue('ad-edit-note', p.note);
        setFieldValue('ad-edit-identity-seed', f.identitySeed !== undefined ? f.identitySeed : f.seed);
        setFieldValue('ad-edit-cpu', f.cpuThreads !== undefined ? f.cpuThreads : hw.concurrency);
        setFieldValue('ad-edit-ram', f.ramGb !== undefined ? f.ramGb : hw.deviceMemoryGb);
        const gpuSelect = el('ad-edit-gpu');
        if (gpuSelect) gpuSelect.value = pairIndex >= 0 ? String(pairIndex) : '0';
        setFieldValue('ad-edit-screen-width', f.screenWidth !== undefined ? f.screenWidth : (f.screen && f.screen.width));
        setFieldValue('ad-edit-screen-height', f.screenHeight !== undefined ? f.screenHeight : (f.screen && f.screen.height));
        setFieldValue('ad-edit-camera-noise', f.cameraNoiseSeed !== undefined ? f.cameraNoiseSeed : (noise.cameraSeed || noise.canvasSeed));
        setFieldValue('ad-edit-audio-noise', f.audioNoiseSeed !== undefined ? f.audioNoiseSeed : noise.audioSeed);
        setFieldValue('ad-edit-client-rects', f.clientRectsSeed !== undefined ? f.clientRectsSeed : noise.clientRectsSeed);
        setFieldValue('ad-edit-webgl-noise', f.webglNoiseSeed !== undefined ? f.webglNoiseSeed : noise.webglSeed);
        setFieldValue('ad-edit-cameras', f.cameraCount !== undefined ? f.cameraCount : media.videoinput);
        setFieldValue('ad-edit-mics', f.micCount !== undefined ? f.micCount : media.audioinput);
        setFieldValue('ad-edit-speakers', f.speakerCount !== undefined ? f.speakerCount : media.audiooutput);
        const fonts = el('ad-edit-fonts');
        if (fonts) fonts.value = Array.isArray(f.fonts) ? f.fonts.join(', ') : '';
        setFieldValue('ad-edit-country-mode', p.countryMode || 'auto');
        setFieldValue('ad-edit-country', p.country || f.country || '');
        setFieldValue('ad-edit-city', p.city || f.city || '');
        setFieldValue('ad-edit-timezone-mode', p.timezoneMode || 'auto');
        setFieldValue('ad-edit-timezone', p.timezone || (f.timezone && f.timezone.iana) || DEFAULT_TIMEZONE);
        setFieldValue('ad-edit-language-mode', p.languageMode || 'auto');
        setFieldValue('ad-edit-language', p.locale || (f.language && f.language.tag) || DEFAULT_LOCALE);
        setFieldValue('ad-edit-proxy-mode', proxy.enabled ? (str(proxy.type) || 'http') : 'direct');
        setFieldValue('ad-edit-proxy-host', proxy.host);
        setFieldValue('ad-edit-proxy-port', proxy.port);
        setFieldValue('ad-edit-proxy-username', '');
        setFieldValue('ad-edit-proxy-password', '');
        setFieldValue('ad-edit-webrtc', f.webrtcMode || (f.webrtc && f.webrtc.mode) || 'protected');
        setFieldValue('ad-edit-latitude', geo.latitude);
        setFieldValue('ad-edit-longitude', geo.longitude);
        const dnt = el('ad-edit-dnt');
        if (dnt) dnt.checked = f.dnt === true;
        const hint = el('ad-edit-proxy-user-hint');
        if (hint) hint.textContent = proxy.hasCredentials
            ? 'Saved credentials are encrypted on this device. Leave the fields blank to keep them.'
            : 'Credentials are encrypted on this device and never shown again.';
        S.proxyToken = '';
        S.proxyEntries = [];
        populateProxyEntries();
        applyEditModeState();
        applyProxyModeState();
    }

    async function openEdit(id, trigger) {
        closeProfileMenu();
        const profile = findProfile(id);
        if (isRunning(profile) || isPending(profile)) {
            toast('warning', 'Close this profile\'s browser before editing its settings.');
            return;
        }
        S.editProfileId = id;
        const name = el('ad-edit-name');
        setBusy('edit-load');
        const res = await call('antidetectProfileDetail', id);
        endBusy();
        if (!res || res.ok === false) {
            toast('error', messageOf(res, 'Could not load the profile settings.'));
            return;
        }
        populateEdit(res);
        hide(el('ad-edit-error'));
        applyBusyState();
        openModal('ad-edit-modal', name, trigger);
    }

    function readNumber(id, min, max, label, errors) {
        const raw = fieldValue(id);
        if (!raw) { errors.push(label + ' is required.'); return min; }
        const n = Number(raw);
        if (!Number.isFinite(n) || n < min || n > max || !/^\d+$/.test(raw)) {
            errors.push(label + ' must be between ' + min + ' and ' + max + '.');
            return min;
        }
        return Math.floor(n);
    }

    async function saveEdit() {
        const errorEl = el('ad-edit-error');
        if (!S.editProfileId) return;
        const errors = [];
        const name = fieldValue('ad-edit-name');
        if (!name || name.length > 120) errors.push('Profile name must be 1-120 characters.');
        const seed = readNumber('ad-edit-identity-seed', 0, 4294967295, 'Identity seed', errors);
        const cpu = readNumber('ad-edit-cpu', 1, 64, 'CPU threads', errors);
        const ram = readNumber('ad-edit-ram', 1, 256, 'RAM', errors);
        const screenWidth = readNumber('ad-edit-screen-width', 320, 7680, 'Screen width', errors);
        const screenHeight = readNumber('ad-edit-screen-height', 320, 7680, 'Screen height', errors);
        const cameraNoise = readNumber('ad-edit-camera-noise', 0, 999999999, 'Camera noise seed', errors);
        const audioNoise = readNumber('ad-edit-audio-noise', 0, 999999999, 'Audio noise seed', errors);
        const clientRects = readNumber('ad-edit-client-rects', 0, 999999999, 'Client rect seed', errors);
        const webglNoise = readNumber('ad-edit-webgl-noise', 0, 999999999, 'WebGL noise seed', errors);
        const cameras = readNumber('ad-edit-cameras', 0, 16, 'Cameras', errors);
        const mics = readNumber('ad-edit-mics', 0, 16, 'Microphones', errors);
        const speakers = readNumber('ad-edit-speakers', 0, 16, 'Speakers', errors);
        const gpuIndex = Math.max(0, fieldNumber('ad-edit-gpu', 0));
        const pair = GPU_PAIRS[gpuIndex] || GPU_PAIRS[0];
        const fontsRaw = fieldValue('ad-edit-fonts');
        /* Empty textarea means keep the generated font set (omit `fonts`). */
        const fonts = fontsRaw ? fontsRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];
        if (fonts.length > 200 || fonts.some((s) => s.length > 80)) errors.push('Fonts must be 200 items or fewer and 80 characters each.');
        const proxyMode = fieldValue('ad-edit-proxy-mode') || 'direct';
        const proxy = { enabled: proxyMode !== 'direct', type: proxyMode === 'direct' ? 'http' : proxyMode,
            host: fieldValue('ad-edit-proxy-host'), port: fieldNumber('ad-edit-proxy-port', 0) };
        if (proxy.enabled) {
            const hostOk = /^[A-Za-z0-9.-]+$/.test(proxy.host);
            const portOk = /^\d+$/.test(fieldValue('ad-edit-proxy-port')) && proxy.port >= 1 && proxy.port <= 65535;
            if (!hostOk || !portOk) errors.push('Enter a valid proxy host and port.');
            proxy.username = fieldValue('ad-edit-proxy-username');
            proxy.password = str(el('ad-edit-proxy-password') && el('ad-edit-proxy-password').value);
        }
        const latRaw = fieldValue('ad-edit-latitude');
        const lonRaw = fieldValue('ad-edit-longitude');
        const latitude = latRaw ? Number(latRaw) : null;
        const longitude = lonRaw ? Number(lonRaw) : null;
        if (latRaw && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) {
            errors.push('Latitude must be a number between -90 and 90.');
        }
        if (lonRaw && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
            errors.push('Longitude must be a number between -180 and 180.');
        }
        if (errors.length) {
            if (errorEl) { errorEl.textContent = errors[0]; show(errorEl); }
            return;
        }
        const payload = {
            id: S.editProfileId,
            name: name,
            note: str(el('ad-edit-note') && el('ad-edit-note').value).trim(),
            identitySeed: seed,
            cpuThreads: cpu,
            ramGb: ram,
            gpuVendor: pair[0],
            gpuRenderer: pair[1],
            screenWidth: screenWidth,
            screenHeight: screenHeight,
            cameraNoiseSeed: cameraNoise,
            audioNoiseSeed: audioNoise,
            clientRectsSeed: clientRects,
            webglNoiseSeed: webglNoise,
            cameraCount: cameras,
            micCount: mics,
            speakerCount: speakers,
            countryMode: fieldValue('ad-edit-country-mode') || 'auto',
            country: fieldValue('ad-edit-country'),
            city: fieldValue('ad-edit-city'),
            timezoneMode: fieldValue('ad-edit-timezone-mode') || 'auto',
            timezone: fieldValue('ad-edit-timezone'),
            languageMode: fieldValue('ad-edit-language-mode') || 'auto',
            language: fieldValue('ad-edit-language'),
            proxy: proxy,
            geolocation: { latitude: latitude, longitude: longitude },
            webrtcMode: fieldValue('ad-edit-webrtc') || 'protected',
            dnt: !!(el('ad-edit-dnt') && el('ad-edit-dnt').checked)
        };
        /* Only send fonts when the user actually entered names. */
        if (fonts.length) payload.fonts = fonts;
        const proxyEntry = fieldValue('ad-edit-proxy-entries');
        if (proxy.enabled && S.proxyToken && proxyEntry) {
            payload.proxyFileToken = S.proxyToken;
            payload.proxyFileIndex = fieldNumber('ad-edit-proxy-entries', -1);
        }
        hide(errorEl);
        setBusy('edit-save');
        const res = await call('antidetectProfileUpdate', payload);
        endBusy();
        if (!res || res.ok === false) {
            if (errorEl) { errorEl.textContent = messageOf(res, 'Could not save the profile settings.'); show(errorEl); }
            toast('error', messageOf(res, 'Could not save the profile settings.'));
            return;
        }
        closeModal('ad-edit-modal');
        S.editProfileId = '';
        S.proxyToken = '';
        S.proxyEntries = [];
        toast('success', 'Profile settings saved.');
        await load();
    }

    async function cloneProfileFromUi(id, trigger) {
        closeProfileMenu();
        const source = profileName(id);
        if (!window.confirm("Clone '" + source + "'? A new profile with its own seed will be created.")) return;
        setBusy('clone');
        const res = await call('antidetectProfileClone', { id: id });
        endBusy();
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not clone the profile.')); return; }
        toast('success', 'Profile cloned.');
        await load();
        focusProfile(res.profile && res.profile.id);
    }

    async function copyProfileId(id) {
        closeProfileMenu();
        const text = str(id);
        if (!text) return;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
            else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                ta.remove();
            }
            toast('success', 'Profile ID copied.');
        } catch (_) { toast('error', 'Could not copy the profile ID.'); }
    }

    async function changeFolder() {
        const confirmed = window.confirm(
            'Changing the folder copies existing data to the new location and keeps the old folder as a backup. Saved profiles in the chosen folder are detected automatically. Continue?'
        );
        if (!confirmed) return;
        setBusy('folder');
        const res = await call('antidetectStoragePick', { mode: 'root' });
        endBusy();
        if (res && res.canceled === true) { toast('info', 'Folder change canceled.'); return; }
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not change the storage folder.')); return; }
        const detected = Number(res.detected) || 0;
        toast('success', detected
            ? 'Storage folder changed. ' + detected + ' saved profile' + (detected === 1 ? '' : 's') + ' detected and existing data copied.'
            : 'Storage folder changed. Existing profiles were copied.');
        await load();
    }

    async function revealFolder() {
        setBusy('reveal');
        const res = await call('antidetectStorageReveal');
        endBusy();
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not open the storage folder.')); return; }
        toast('success', 'Storage folder opened in File Explorer.');
    }

    async function runProfile(id, startingUrl) {
        closeProfileMenu();
        if (!id) return;
        setBusy('open');
        // Run sends no URL and gets the default diagnostic tabs. Test proxy
        // still passes its explicit JSON endpoint.
        const payload = startingUrl ? { id: id, url: startingUrl } : { id: id };
        const res = await call('antidetectProfileOpen', payload);
        endBusy();
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not open the Chrome profile.')); return; }
        // The engine's 'opened' event owns the success toast; emitting one here
        // as well produced two identical notifications for a single click.
        await load();
    }

    async function exportProfile(id) {
        closeProfileMenu();
        if (!id) return;
        setBusy('export-profile');
        const res = await call('antidetectStoragePick', { mode: 'export-profile', id: id });
        endBusy();
        if (res && res.canceled === true) { toast('info', 'Profile export canceled.'); return; }
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not export the profile.')); return; }
        toast('success', 'Profile exported to ' + (res.exportedPath ? str(res.exportedPath).split(/[\\/]/).pop() : 'ZIP') + '.');
    }

    async function importProfile() {
        setBusy('import-profile');
        const res = await call('antidetectStoragePick', { mode: 'import-profile' });
        endBusy();
        if (res && res.canceled === true) { toast('info', 'Profile import canceled.'); return; }
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not import the profile.')); return; }
        const count = Array.isArray(res.imported) ? res.imported.length : Number(res.importedCount) || 0;
        toast('success', count ? count + ' profile' + (count === 1 ? '' : 's') + ' imported.' : 'Profile imported.');
        await load();
    }

    async function focusProfileWindow(id) {
        closeProfileMenu();
        if (!id) return;
        setBusy('focus-window');
        const res = await call('antidetectProfileOpen', { id: id, action: 'focus' });
        endBusy();
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not focus the Chrome window.')); return; }
        toast('success', 'Chrome window focused.');
        await load();
    }

    async function closeProfileWindow(id) {
        closeProfileMenu();
        if (!id) return;
        setBusy('close-window');
        const res = await call('antidetectProfileOpen', { id: id, action: 'close' });
        endBusy();
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not close the Chrome profile.')); return; }
        // Close is idempotent in the engine; do not claim a window was closed
        // when there was never one to close.
        if (res.closed === false) toast('info', 'Chrome profile was already closed for ' + profileName(id) + '.');
        else toast('success', 'Chrome profile closed for ' + profileName(id) + '.');
        await load();
    }

    function openCookies(id, trigger) {
        const profile = findProfile(id);
        if (!isRunning(profile) || isPending(profile)) {
            toast('warning', 'Open this Chrome profile before managing cookies.');
            return;
        }
        S.cookieProfileId = id;
        const label = el('ad-cookie-profile-name');
        if (label) label.textContent = profileName(id);
        openModal('ad-cookies-modal', null, trigger);
    }

    async function importCookies() {
        if (!S.cookieProfileId) return;
        setBusy('cookie-import');
        const res = await call('antidetectCookiesImport', S.cookieProfileId);
        endBusy();
        if (res && res.canceled === true) { toast('info', 'Cookie import canceled.'); return; }
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not import cookies.')); return; }
        const imported = Math.max(0, Number(res.imported) || 0);
        const skipped = Math.max(0, Number(res.skipped) || 0);
        toast('success', 'Imported ' + imported + ' cookies' + (skipped ? ', skipped ' + skipped : '') + '.');
    }

    function downloadText(filename, content, mime) {
        try {
            const blob = new Blob([content], { type: mime + ';charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = filename;
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            setTimeout(() => { URL.revokeObjectURL(url); link.remove(); }, 1000);
        } catch (_) { /* download is best-effort */ }
    }

    async function exportCookies() {
        if (!S.cookieProfileId) return;
        const modal = el('ad-cookies-modal');
        const checked = modal && modal.querySelector('input[name="ad-cookie-format"]:checked');
        const kind = checked && checked.value === 'netscape' ? 'netscape' : 'json';
        setBusy('cookie-export');
        const res = await call('antidetectCookiesExport', S.cookieProfileId, kind);
        endBusy();
        if (res && res.canceled === true) { toast('info', 'Cookie export canceled.'); return; }
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not export cookies.')); return; }
        const filename = str(res.filename) || (kind === 'json' ? 'cookies.json' : 'cookies.txt');
        if (typeof res.content === 'string' && res.content) {
            downloadText(filename, res.content, kind === 'json' ? 'application/json' : 'text/plain');
        }
        toast('success', 'Cookies exported as ' + filename + '.');
    }

    async function showExtensions(id) {
        setBusy('extensions');
        const res = await call('antidetectProfileExtensions', id);
        endBusy();
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not open the extensions folder.')); return; }
        toast('success', 'Chrome Extensions page opened for ' + profileName(id) + '.');
    }

    async function removeProfile(id) {
        const name = profileName(id);
        if (!window.confirm("Move '" + name + "' to the _trash folder? Its files stay in your chosen storage location.")) return;
        setBusy('delete');
        const res = await call('antidetectProfileRemove', id);
        endBusy();
        if (!res || res.ok === false) { toast('error', messageOf(res, 'Could not delete the profile.')); return; }
        toast('success', 'Profile moved to _trash. Reveal folder to recover files if needed.');
        await load();
    }

    function handleProfileEvent(payload) {
        const data = payload && typeof payload === 'object' ? payload : {};
        const type = str(data.type || data.status).toLowerCase();
        const id = str(data.profileId || data.id);
        if (type === 'opening') {
            // The Run button is still busy, so a full reload would be deferred
            // until after the open resolves. Patch the one visible row now so
            // the Opening pill appears during a slow Chrome launch, without a
            // toast or a competing state fetch.
            const profile = findProfile(id);
            if (profile) {
                profile.status = 'opening';
                profile.running = false;
                render();
            }
            return;
        }
        if (type === 'opened' || type === 'open' || type === 'running') toast('success', 'Chrome profile opened for ' + profileName(id) + '.');
        else if (type === 'closed') toast('info', 'Chrome profile closed for ' + profileName(id) + '.');
        else if (type === 'error' || type === 'crashed') toast('error', str(data.message) || 'A Chrome profile reported an error.');
        if (type !== 'opening') {
            if (S.loading || S.busy) S.reloadPending = true;
            else load();
        }
    }

    /* ---------- Wiring ---------- */

    function onClick(e) {
        const target = e.target && e.target.closest ? e.target.closest('[data-ad-action]') : null;
        if (!target || target.disabled) return;
        const action = target.dataset.adAction;
        const id = target.dataset.id || '';
        switch (action) {
            case 'new-profile': openCreate(target); break;
            case 'bulk-setup': openBulk(target); break;
            case 'close-bulk': closeModal('ad-bulk-modal'); break;
            case 'bulk-create': createBulkProfiles(); break;
            case 'close-create': closeModal('ad-create-modal'); break;
            case 'create-proxy-paste': pasteCreateProxy(); break;
            case 'create-proxy-test': testCreateProxy(); break;
            case 'close-cookies': closeModal('ad-cookies-modal'); break;
            case 'close-edit': closeModal('ad-edit-modal'); break;
            case 'change-folder': changeFolder(); break;
            case 'import-profile': importProfile(); break;
            case 'export-profile': exportProfile(id); break;
            case 'reveal-folder': revealFolder(); break;
            case 'retry': load(); break;
            case 'open': runProfile(id); break;
            case 'focus-profile-window': focusProfileWindow(id); break;
            case 'close-profile-window': closeProfileWindow(id); break;
            case 'cookies': openCookies(id, target); break;
            case 'export-cookies': openCookies(id, target); break;
            case 'cookies-import': importCookies(); break;
            case 'cookies-export': exportCookies(); break;
            case 'extensions': showExtensions(id); break;
            case 'delete': removeProfile(id); break;
            case 'menu-toggle': toggleProfileMenu(id, target); break;
            case 'edit': openEdit(id, target); break;
            case 'test-proxy': testProxy(id, target); break;
            case 'clone': cloneProfileFromUi(id, target); break;
            case 'copy-id': copyProfileId(id); break;
            case 'rename': startRename(id, target); break;
            case 'focus-profile': focusProfile(id); break;
            case 'proxy-file': handleProxyFilePick(); break;
            default: break;
        }
    }

    function onDocumentClick(e) {
        const node = e.target && e.target.closest ? e.target : null;
        if (!node || !node.closest || (!node.closest('[data-ad-menu]') && !node.closest('.ad-menu-trigger'))) {
            closeProfileMenu();
        }
    }

    function onKeydown(e) {
        const modal = S.activeModalId && el(S.activeModalId);
        if (!modal || modal.hidden || modal.classList.contains('hidden')) {
            if (e.key === 'Escape') closeProfileMenu();
            S.activeModalId = '';
            S.modalTrigger = null;
            return;
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            closeModal(S.activeModalId);
        } else if (e.key === 'Tab') {
            trapTab(e);
        }
    }

    function init() {
        /* Re-initialising must not leave a second event subscription behind. */
        if (S.unsub) {
            try { S.unsub(); } catch (_) { /* already detached */ }
            S.unsub = null;
        }
        const root = ensureRoot();
        if (!S.bound) {
            S.bound = true;
            S.onClick = onClick;
            S.onKeydown = onKeydown;
            S.onDocumentClick = onDocumentClick;
            root.addEventListener('click', S.onClick);
            document.addEventListener('keydown', S.onKeydown);
            document.addEventListener('click', S.onDocumentClick);
        }
        const form = el('ad-create-form');
        if (form && form.dataset.adWired !== '1') {
            form.dataset.adWired = '1';
            form.addEventListener('submit', (e) => { e.preventDefault(); createProfile(); });
        }
        const toggle = el('ad-create-proxy-toggle');
        if (toggle && toggle.dataset.adWired !== '1') {
            toggle.dataset.adWired = '1';
            toggle.addEventListener('change', applyBusyState);
        }
        const editForm = el('ad-edit-form');
        if (editForm && editForm.dataset.adWired !== '1') {
            editForm.dataset.adWired = '1';
            editForm.addEventListener('submit', (e) => { e.preventDefault(); saveEdit(); });
        }
        ['ad-edit-country-mode', 'ad-edit-timezone-mode', 'ad-edit-language-mode'].forEach((id) => {
            const node = el(id);
            if (node && node.dataset.adWired !== '1') {
                node.dataset.adWired = '1';
                node.addEventListener('change', applyEditModeState);
            }
        });
        ['ad-edit-proxy-mode', 'ad-edit-proxy-entries'].forEach((id) => {
            const node = el(id);
            if (node && node.dataset.adWired !== '1') {
                node.dataset.adWired = '1';
                node.addEventListener('change', (e) => {
                    if (id === 'ad-edit-proxy-entries') handleProxyEntryChange();
                    else applyProxyModeState();
                });
            }
        });
        root.querySelectorAll('[data-ad-overlay]').forEach((overlay) => {
            if (overlay.dataset.adWired === '1') return;
            overlay.dataset.adWired = '1';
            overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(overlay.id); });
        });
        if (window.electronAPI && typeof window.electronAPI.onAntidetectProfileEvent === 'function') {
            try { S.unsub = window.electronAPI.onAntidetectProfileEvent(handleProfileEvent); }
            catch (_) { S.unsub = null; }
        }
        applyBusyState();
    }

    function destroy() {
        if (S.unsub) {
            try { S.unsub(); } catch (_) { /* already detached */ }
            S.unsub = null;
        }
        const root = el('antidetect-root');
        if (root) {
            if (S.onClick) root.removeEventListener('click', S.onClick);
            delete root.dataset.adReady;
        }
        if (S.onKeydown) document.removeEventListener('keydown', S.onKeydown);
        if (S.onDocumentClick) document.removeEventListener('click', S.onDocumentClick);
        S.bound = false;
        S.onClick = null;
        S.onKeydown = null;
        S.onDocumentClick = null;
        S.menuProfileId = '';
        S.editProfileId = '';
        S.proxyToken = '';
        S.proxyEntries = [];
    }

    window.AntiDetectUI = { init: init, load: load, render: render, destroy: destroy };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
