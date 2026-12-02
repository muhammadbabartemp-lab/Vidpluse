/* VidPulse — YouTube Channels: per-Gmail channel info, uploads and creation. */
(function () {
    'use strict';

    const ROOT = 'ytc-root';
    const S = {
        tab: 'info',
        accounts: [],
        accountId: '',
        channels: [],
        info: null,
        uploads: [],
        jobs: [],
        session: null,
        form: null,
        formDraft: { name: '', handle: '' },
        selectedJobId: '',
        uploadTitleEdits: {},
        networkRows: [],
        networkResults: [],
        networkVideoPath: '',
        networkUploadTitle: '',
        networkUploadPrivacy: 'public',
        networkUploadDescription: '',
        // Round 66 — global source-clips workflow (count only, no clip list).
        clipState: {},
        clipSourceDraft: '',
        clipMeta: null,
        clipPrivacy: 'public',
        clipPrivacyPending: false,
        clipBusy: false,
        clipGenerated: null,
        clipAutoDone: false,
        clipManualVideo: false,
        handleResult: null,
        busy: '',
        message: '',
        error: '',
        bound: false
    };

    const api = () => window.electronAPI || {};
    const str = (v) => v === null || v === undefined ? '' : String(v);
    const arr = (v) => Array.isArray(v) ? v : [];
    const obj = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    function esc(v) {
        return str(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));
    }
    const icon = (name) => `<i data-lucide="${esc(name)}" aria-hidden="true"></i>`;
    const num = (v) => Number(v || 0).toLocaleString('en-US');

    // Bundled offline pool: src/app/assets/js/american-names.data.js ships with
    // the packaged app. 250 written American names (male and female).
    function americanNames() {
        return Array.isArray(window.AMERICAN_NAMES) && window.AMERICAN_NAMES.length
            ? window.AMERICAN_NAMES : [];
    }
    function randomAmericanName() {
        const names = americanNames();
        if (!names.length) return '';
        return names[Math.floor(Math.random() * names.length)];
    }

    async function call(name, payload) {
        const fn = api()[name];
        if (typeof fn !== 'function') return { ok: false, error: `${name} is unavailable in this build.` };
        try { return await fn(payload || {}); } catch (e) { return { ok: false, error: e.message || String(e) }; }
    }

    function selectedAccount() {
        return S.accounts.find((a) => a.id === S.accountId) || null;
    }

    function connectedAccounts() {
        return S.accounts.filter((a) => a.connected);
    }

    function networkAccounts() {
        return connectedAccounts().filter((a) => a.authMode === 'network');
    }

    function ensureNetworkRows() {
        const available = networkAccounts();
        if (!available.length) { S.networkRows = []; return; }
        const validId = (id) => available.some((a) => a.id === id);
        S.networkRows = S.networkRows.filter((row) => validId(row.accountId));
        while (!S.networkRows.length) {
            S.networkRows.push({ accountId: available[0].id, name: '', handle: '' });
        }
    }

    function syncNetworkRows() {
        ensureNetworkRows();
        S.networkRows.forEach((row, i) => {
            const account = document.getElementById(`ytc-row-account-${i}`);
            const name = document.getElementById(`ytc-row-name-${i}`);
            const handle = document.getElementById(`ytc-row-handle-${i}`);
            if (account && account.value) row.accountId = account.value;
            if (name) row.name = name.value;
            if (handle) row.handle = handle.value;
        });
    }

    function finishedJobs() {
        return S.jobs.filter((j) => j && (j.status === 'completed' || j.status === 'done') && j.videoPath);
    }

    function selectedUploadJob() {
        const jobs = finishedJobs();
        return jobs.find((j) => j.id === S.selectedJobId) || jobs[0] || null;
    }

    function uploadTitleFor(job) {
        if (!job) return '';
        const edited = S.uploadTitleEdits[job.id];
        return edited === undefined ? (job.title || '') : edited;
    }

    // Keep the visible Create form fields in state before any action re-renders
    // the panel, otherwise the rendered inputs revert to the captured draft.
    function syncFormDraft() {
        const name = document.getElementById('ytc-new-name');
        const handle = document.getElementById('ytc-new-handle');
        if (name) S.formDraft.name = name.value;
        if (handle) S.formDraft.handle = handle.value;
    }

    // Track the job the user actually selected plus any manual title edit for
    // that job, so re-renders (and switching back) restore the right values.
    function syncUploadDraft() {
        const jobInput = document.getElementById('ytc-job');
        const titleInput = document.getElementById('ytc-upload-title');
        if (jobInput && jobInput.value) S.selectedJobId = jobInput.value;
        if (titleInput && S.selectedJobId) {
            const job = finishedJobs().find((j) => j.id === S.selectedJobId);
            const fallback = job ? (job.title || '') : '';
            if (titleInput.value !== fallback) S.uploadTitleEdits[S.selectedJobId] = titleInput.value;
            else delete S.uploadTitleEdits[S.selectedJobId];
        }
    }

    function syncNetworkUploadDraft() {
        const title = document.getElementById('ytc-network-upload-title');
        const privacy = document.getElementById('ytc-network-upload-privacy');
        const description = document.getElementById('ytc-network-upload-description');
        if (title) S.networkUploadTitle = title.value;
        if (privacy) S.networkUploadPrivacy = privacy.value;
        if (description) S.networkUploadDescription = description.value;
    }

    function clipCounts(source) {
        const state = obj(source || S.clipState);
        return { remaining: Number(state.remaining || 0), total: Number(state.total || 0) };
    }

    async function loadClipState() {
        const result = await call('ytcClipsState');
        if (result && result.ok !== false) {
            S.clipState = obj(result);
            const privacy = str(S.clipState.privacy);
            if (!S.clipPrivacyPending && (privacy === 'public' || privacy === 'unlisted' || privacy === 'private')) {
                S.clipPrivacy = privacy;
                S.networkUploadPrivacy = privacy;
            }
        } else {
            S.clipState = {};
        }
        return S.clipState;
    }

    // A picked clip fills the upload form, but a value the user typed is kept
    // unless it is empty or still the last generated value.
    function fillClipSelection(result, replaceAll) {
        const pick = obj(result);
        syncNetworkUploadDraft();
        const previous = obj(S.clipGenerated);
        const generated = {
            videoPath: str(pick.videoPath),
            title: str(pick.title),
            description: str(pick.description)
        };
        const reusable = (current, next, prior) => !str(current).trim() || str(current) === str(prior);
        let attached = false;
        if (replaceAll) {
            if (generated.videoPath) { S.networkVideoPath = generated.videoPath; attached = true; }
            if (generated.title) S.networkUploadTitle = generated.title;
            if (generated.description) S.networkUploadDescription = generated.description;
        } else {
            if (generated.videoPath && reusable(S.networkVideoPath, generated.videoPath, previous.videoPath)) {
                S.networkVideoPath = generated.videoPath;
                attached = true;
            }
            if (generated.title && reusable(S.networkUploadTitle, generated.title, previous.title)) S.networkUploadTitle = generated.title;
            if (generated.description && reusable(S.networkUploadDescription, generated.description, previous.description)) S.networkUploadDescription = generated.description;
        }
        if (attached) S.clipManualVideo = false;
        S.clipGenerated = generated;
        // Never pair a clipId with a manually chosen PC video: authorizeUpload
        // hashes the videoPath sent with the upload.
        S.clipMeta = attached && pick.clipId ? pick : null;
        if (pick.remaining !== undefined) S.clipState.remaining = Number(pick.remaining) || 0;
        return attached;
    }

    async function runClipPick(replaceAll) {
        if (S.clipBusy) return null;
        syncNetworkUploadDraft();
        S.clipBusy = true;
        S.error = ''; S.message = '';
        render();
        let result;
        try { result = await call('ytcClipsPick'); }
        catch (e) { result = { ok: false, error: e && e.message ? e.message : String(e) }; }
        S.clipBusy = false;
        if (!result || result.ok === false) {
            const code = str(result && result.code).trim();
            const detail = str(result && result.error) || 'Could not pick a clip.';
            S.error = code ? `${code}: ${detail}` : detail;
            S.message = '';
        } else {
            const attached = fillClipSelection(result, !!replaceAll);
            S.message = attached
                ? 'Clip selected. Title and description are editable before upload.'
                : 'Clip picked, but your manually chosen PC video is still selected.';
            S.error = '';
        }
        render();
        return result;
    }

    async function maybeAutoPick() {
        const account = selectedAccount();
        if (!account || account.authMode !== 'network') return;
        if (S.tab !== 'upload' || S.busy || S.clipBusy || S.clipAutoDone || S.clipMeta || S.clipManualVideo) return;
        if (!str(obj(S.clipState).sourceUrl).trim()) return;
        S.clipAutoDone = true;
        return runClipPick(false);
    }

    function setResult(result, success) {
        if (result && result.ok === false) {
            S.error = result.error || 'The operation failed.';
            S.message = '';
        } else {
            S.message = success || 'Done.';
            S.error = '';
        }
    }

    function alertBox() {
        if (S.error) return `<div class="ytc-alert ytc-error" role="alert">${icon('circle-alert')}<span>${esc(S.error)}</span></div>`;
        if (S.message) return `<div class="ytc-alert ytc-ok" role="status">${icon('check-circle-2')}<span>${esc(S.message)}</span></div>`;
        return '';
    }

    function tabs() {
        const selectedNetwork = !!selectedAccount() && selectedAccount().authMode === 'network';
        const items = [
            ['info', selectedNetwork ? 'Info network' : 'Channel info', 'radar'],
            ['upload', selectedNetwork ? 'Upload network' : 'Upload video', 'upload-cloud'],
            ['create', selectedNetwork ? 'Create network' : 'Create', 'plus-circle']
        ];
        return `<div class="ytc-tabs" role="tablist">${items.map(([key, label, glyph]) => `
            <button type="button" class="ytc-tab ${S.tab === key ? 'active' : ''}" role="tab"
              aria-selected="${S.tab === key ? 'true' : 'false'}" data-ytc-tab="${key}">
              ${icon(glyph)}<span>${label}</span>
            </button>`).join('')}</div>`;
    }

    function accountBar() {
        // BUG-721: list every saved Gmail, including one whose session needs
        // reconnecting. Hiding it made a saved account look like it was never
        // added, which is the visibility bug the user reported.
        const accounts = S.accounts.filter((a) => a && a.email);
        if (!accounts.length) {
            return `<div class="ytc-empty">${icon('mail')}<h3>Connect a Gmail first</h3>
                <p>Open <b>Connect Accounts</b> and add a Gmail for YouTube. Each Gmail keeps its own channels, info and uploads.</p>
                <button type="button" class="ytc-btn ytc-primary" data-ytc-action="open-accounts">Open Connect Accounts</button>
                <button type="button" class="ytc-btn" data-ytc-action="network-recover">Recover saved Gmail sign-in</button></div>`;
        }
        return `<label class="ytc-field"><span>Active Gmail</span>
            <select id="ytc-account-select" ${S.busy ? 'disabled' : ''}>
              ${accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === S.accountId ? 'selected' : ''}>${a.name && a.name !== a.email ? `${esc(a.name)} — ${esc(a.email)}` : esc(a.email || a.name || a.id)}${a.connected ? '' : ' (needs reconnect)'}</option>`).join('')}
            </select></label>`;
    }

    function networkInfoPanel(account) {
        const info = obj(S.info);
        const channel = obj(info.channel);
        const videos = arr(info.videos);
        const channels = arr(info.channels);
        return `<section class="ytc-panel">
          <div class="ytc-section-head"><div><h3>Channel info — network only</h3>
            <p>Read from YouTube's account menu and Studio web endpoints with this Gmail's network session. No Data API key or OAuth client JSON is used.</p></div>
            <button type="button" class="ytc-btn ytc-primary" data-ytc-action="info-fetch" ${S.busy ? 'disabled' : ''}>
              ${icon('refresh-cw')}<span>${S.busy === 'info' ? 'Reading…' : 'Fetch channel info'}</span></button></div>
          ${!channel.id ? `<div class="ytc-empty">${icon('radar')}<h3>No channel info yet</h3>
              <p>Fetch info to see this Gmail's channels, settings and videos.</p></div>` : `
            <div class="ytc-channel-head">
              ${channel.thumbnail ? `<img src="${esc(channel.thumbnail)}" alt="">` : `<div class="ytc-avatar">${esc((channel.title || channel.name || 'Y').charAt(0))}</div>`}
              <div><h4>${esc(channel.title || channel.name || 'YouTube channel')}</h4>
                <p>${esc(channel.handle || channel.id)}</p></div>
            </div>
            <div class="ytc-stats">
              <article><span>Subscribers</span><strong>${num(channel.subscribers)}</strong></article>
              <article><span>Views</span><strong>${num(channel.views)}</strong></article>
              <article><span>Videos</span><strong>${num(channel.videoCount || videos.length)}</strong></article>
            </div>
            ${channel.description ? `<div class="ytc-card"><h4>Description</h4><p>${esc(channel.description)}</p></div>` : ''}
            ${info.warning ? `<div class="ytc-note">${icon('info')}<span>${esc(info.warning)}</span></div>` : ''}
            <div class="ytc-card"><div class="ytc-section-head"><h4>Channels owned by this Gmail</h4><span class="ytc-muted">${channels.length} found</span></div>
              ${channels.length ? `<div class="ytc-channel-list">${channels.map((c) => `
                <article><div class="ytc-avatar">${esc((c.name || 'Y').charAt(0))}</div>
                  <div><strong>${esc(c.name || c.title || c.id)}</strong><small>${esc(c.handle || c.id)} · ${esc(c.source || 'network')}</small></div>
                  <button type="button" class="ytc-btn ytc-ghost" data-ytc-action="open-channel" data-id="${esc(c.id)}" title="Open this channel's live Studio session">Open</button>
                  <button type="button" class="ytc-btn ytc-ghost" data-ytc-action="forget-channel" data-id="${esc(c.id)}">Forget</button></article>`).join('')}</div>`
                : '<p class="ytc-muted">No channels returned by YouTube for this Gmail.</p>'}
            </div>
            <div class="ytc-card"><div class="ytc-section-head"><h4>Videos on this channel</h4><span class="ytc-muted">${videos.length} found</span></div>
              ${videos.length ? `<div class="ytc-table-wrap"><table><thead><tr><th>Video</th><th>Visibility</th><th>Length</th><th>Link</th></tr></thead>
                <tbody>${videos.map((v) => `<tr><td>${esc(v.title)}</td><td>${esc(v.visibility || '—')}</td><td>${esc(v.lengthSeconds || '—')}</td><td>${v.url ? `<a href="${esc(v.url)}" target="_blank" rel="noreferrer">Open</a>` : '—'}</td></tr>`).join('')}</tbody></table></div>`
                : '<p class="ytc-muted">No videos returned for this channel.</p>'}
            </div>`}
        </section>`;
    }

    function infoPanel() {
        const account = selectedAccount();
        if (account && account.authMode === 'network') return networkInfoPanel(account);
        const channel = obj(S.info && S.info.channel);
        const analytics = obj(S.info && S.info.analytics);
        const rows = arr(analytics.rows);
        return `<section class="ytc-panel">
          <div class="ytc-section-head"><div><h3>Channel info</h3>
            <p>Read from the official YouTube Data and Analytics APIs with this Gmail's permission.</p></div>
            <button type="button" class="ytc-btn ytc-primary" data-ytc-action="info-fetch" ${S.busy ? 'disabled' : ''}>
              ${icon('refresh-cw')}<span>${S.busy === 'info' ? 'Reading…' : 'Fetch channel info'}</span></button></div>
          ${!channel.id ? `<div class="ytc-empty">${icon('radar')}<h3>No channel info yet</h3>
              <p>Fetch info to see subscribers, views, videos and recent performance.</p></div>` : `
            <div class="ytc-channel-head">
              ${channel.thumbnail ? `<img src="${esc(channel.thumbnail)}" alt="">` : `<div class="ytc-avatar">${esc((channel.title || 'Y').charAt(0))}</div>`}
              <div><h4>${esc(channel.title)}</h4><p>${esc(channel.handle ? '@' + String(channel.handle).replace(/^@/, '') : channel.id)}</p></div>
            </div>
            <div class="ytc-stats">
              <article><span>Subscribers</span><strong>${num(channel.subscribers)}</strong></article>
              <article><span>Views</span><strong>${num(channel.views)}</strong></article>
              <article><span>Videos</span><strong>${num(channel.videoCount)}</strong></article>
            </div>
            ${S.info.warning ? `<div class="ytc-note">${icon('info')}<span>${esc(S.info.warning)}</span></div>` : ''}
            <div class="ytc-card"><h4>Recent performance</h4>
              ${rows.length ? `<div class="ytc-table-wrap"><table><thead><tr><th>Day</th><th>Views</th><th>Watch minutes</th><th>Subscribers +</th><th>Subscribers −</th></tr></thead>
                <tbody>${rows.slice(-7).reverse().map((r) => `<tr>${arr(r).map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
                : '<p class="ytc-muted">No analytics rows returned for the last 28 days.</p>'}
            </div>`}
          <div class="ytc-card"><div class="ytc-section-head"><h4>Channels owned by this Gmail</h4><span class="ytc-muted">${S.channels.length} saved</span></div>
            ${S.channels.length ? `<div class="ytc-channel-list">${S.channels.map((c) => `
              <article><div class="ytc-avatar">${esc((c.name || 'Y').charAt(0))}</div>
                <div><strong>${esc(c.name)}</strong><small>${esc(c.handle || c.id)} · ${esc(c.source || 'oauth')}</small></div>
                <button type="button" class="ytc-btn ytc-ghost" data-ytc-action="forget-channel" data-id="${esc(c.id)}">Forget</button></article>`).join('')}</div>`
              : '<p class="ytc-muted">No channels saved for this Gmail yet.</p>'}
          </div>
        </section>`;
    }

    function clipsSourceCard() {
        const state = obj(S.clipState);
        const counts = clipCounts(state);
        const storage = str(state.storagePath);
        return `<section class="ytc-card ytc-clips-source" aria-label="Source clips">
          <div class="ytc-section-head"><div><h4>Source clips</h4>
            <p class="ytc-muted">One global YouTube source. Only the remaining count is shown — never a clip list.</p></div>
            <span class="ytc-badge" id="ytc-clips-remaining">${num(counts.remaining)} / ${num(counts.total)} clips left</span></div>
          <div class="ytc-clips-source-row">
            <label class="ytc-field"><span>Source channel (videos)</span>
              <input id="ytc-clips-source-url" type="url" spellcheck="false" placeholder="https://www.youtube.com/@phdotnet888/videos" value="${esc(S.clipSourceDraft || str(state.sourceUrl))}" ${S.busy ? 'disabled' : ''} />
            </label>
            <button type="button" class="ytc-btn" data-ytc-action="clips-source-save" ${S.busy ? 'disabled' : ''}>${icon('save')}<span>Save source</span></button>
            <button type="button" class="ytc-btn ytc-ghost" data-ytc-action="clips-storage-reveal" ${storage ? '' : 'disabled'}>${icon('folder-open')}<span>Open storage</span></button>
          </div>
          ${storage ? `<p class="ytc-clips-path">Storage: ${esc(storage)}</p>` : ''}
        </section>`;
    }

    function clipsAutoCard() {
        const counts = clipCounts();
        const meta = obj(S.clipMeta);
        const status = meta.clipId
            ? `<p class="ytc-clip-status">Using clip: ${num(meta.duration)}s · ${esc(meta.sourceTitle || 'Unknown source')}</p>`
            : '';
        return `<div class="ytc-card ytc-auto-clip">
          <div class="ytc-auto-clip-main"><strong>${num(counts.remaining)} clip${counts.remaining === 1 ? '' : 's'} left</strong>${status}</div>
          <button type="button" class="ytc-btn" data-ytc-action="clips-pick-random" ${S.busy || S.clipBusy ? 'disabled' : ''}>${icon('shuffle')}<span>${S.clipBusy ? 'Picking…' : 'Pick random clip'}</span></button>
        </div>`;
    }

    function networkUploadPanel(account) {
        const channels = S.channels.length ? S.channels : [];
        return `<section class="ytc-panel">
          <div class="ytc-section-head"><div><h3>Upload video — network only</h3>
            <p>Choose any video from your PC and upload it to a channel created with this Gmail's network session. No Data API key or OAuth client JSON is used.</p></div></div>
          <div class="ytc-card ytc-session">
            <div><strong>${esc(account.email || 'Gmail')}</strong><p class="ytc-muted">Channels owned by this Gmail</p></div>
            <span class="ytc-badge">Network only</span>
          </div>
          ${clipsAutoCard()}
          <div class="ytc-form-grid">
            <label class="ytc-field"><span>Video from PC</span>
              <div class="ytc-file-row">
                <input id="ytc-network-video" type="text" readonly placeholder="No video selected" value="${esc(S.networkVideoPath)}" />
                <button type="button" class="ytc-btn" data-ytc-action="network-video-pick" ${S.busy ? 'disabled' : ''}>${icon('folder-open')}<span>Choose video</span></button>
              </div></label>
            <label class="ytc-field"><span>Channel</span><select id="ytc-network-upload-channel">
              ${channels.length ? channels.map((c) => `<option value="${esc(c.id)}">${esc(c.name || c.id)}</option>`).join('') : '<option value="">Fetch channel info first</option>'}
            </select></label>
            <label class="ytc-field"><span>Title</span><input id="ytc-network-upload-title" type="text" maxlength="100" placeholder="Video title" value="${esc(S.networkUploadTitle)}" /></label>
            <label class="ytc-field"><span>Visibility</span><select id="ytc-network-upload-privacy">
              <option value="private" ${S.networkUploadPrivacy === 'private' ? 'selected' : ''}>Private</option>
              <option value="unlisted" ${S.networkUploadPrivacy === 'unlisted' ? 'selected' : ''}>Unlisted</option>
              <option value="public" ${S.networkUploadPrivacy === 'public' ? 'selected' : ''}>Public</option>
            </select></label>
            <label class="ytc-field ytc-field-wide"><span>Description (optional)</span><textarea id="ytc-network-upload-description" rows="3" maxlength="5000" placeholder="Video description">${esc(S.networkUploadDescription)}</textarea></label>
          </div>
          <div class="ytc-actions">
            <button type="button" class="ytc-btn ytc-primary" data-ytc-action="network-upload" ${S.busy || !S.networkVideoPath || !channels.length ? 'disabled' : ''}>
              ${icon('upload-cloud')}<span>${S.busy === 'network-upload' ? 'Uploading…' : 'Upload — network only'}</span></button>
          </div>
          <div class="ytc-card"><h4>Uploads for this Gmail</h4>
            ${S.uploads.length ? `<div class="ytc-table-wrap"><table><thead><tr><th>Video</th><th>Channel</th><th>State</th><th>Result</th></tr></thead>
              <tbody>${S.uploads.map((u) => `<tr><td>${esc(u.title)}</td><td>${esc(u.channelId || '—')}</td><td>${esc(u.state)}</td><td>${u.url ? `<a href="${esc(u.url)}" target="_blank" rel="noreferrer">Open</a>` : esc(u.error || '—')}</td></tr>`).join('')}</tbody></table></div>`
              : '<p class="ytc-muted">No network uploads for this Gmail yet.</p>'}
          </div>
        </section>`;
    }

    function uploadPanel() {
        const account = selectedAccount();
        if (account && account.authMode === 'network') return networkUploadPanel(account);
        const jobs = finishedJobs();
        const selected = selectedUploadJob();
        if (selected) S.selectedJobId = selected.id;
        return `<section class="ytc-panel">
          <div class="ytc-section-head"><div><h3>Upload video</h3>
            <p>Queue a finished render to this Gmail's YouTube channel.</p></div></div>
          ${!jobs.length ? `<div class="ytc-empty">${icon('film')}<h3>No finished videos</h3>
              <p>Render a video first, then return here to upload it.</p></div>` : `
            <div class="ytc-form-grid">
              <label class="ytc-field"><span>Finished video</span><select id="ytc-job">
                ${jobs.map((j) => `<option value="${esc(j.id)}" ${j.id === S.selectedJobId ? 'selected' : ''}>${esc(j.title || j.id)}</option>`).join('')}
              </select></label>
              <label class="ytc-field"><span>Channel</span><select id="ytc-upload-channel">
                <option value="">Account default</option>
                ${S.channels.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
              </select></label>
              <label class="ytc-field"><span>Title</span><input id="ytc-upload-title" type="text" maxlength="100" placeholder="Video title" value="${esc(uploadTitleFor(selected))}" /></label>
              <label class="ytc-field"><span>Visibility</span><select id="ytc-upload-visibility">
                <option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option>
              </select></label>
            </div>
            <button type="button" class="ytc-btn ytc-primary" data-ytc-action="upload-queue" ${S.busy ? 'disabled' : ''}>
              ${icon('send')}<span>${S.busy === 'upload' ? 'Queueing…' : 'Add to upload queue'}</span></button>`}
          <div class="ytc-card"><h4>Uploads for this Gmail</h4>
            ${S.uploads.length ? `<div class="ytc-table-wrap"><table><thead><tr><th>Video</th><th>Channel</th><th>State</th><th>Result</th></tr></thead>
              <tbody>${S.uploads.map((u) => `<tr><td>${esc(u.title)}</td><td>${esc(u.channelId || 'default')}</td><td>${esc(u.state)}</td><td>${esc(u.youtubeUrl || u.error || '—')}</td></tr>`).join('')}</tbody></table></div>`
              : '<p class="ytc-muted">No uploads queued for this Gmail.</p>'}
          </div>
        </section>`;
    }

    function networkCreatePanel(account, session, ready) {
        ensureNetworkRows();
        const accounts = networkAccounts();
        const rows = S.networkRows.map((row, i) => `
          <div class="ytc-create-row" data-row="${i}">
            <label class="ytc-field"><span>Gmail</span>
              <select id="ytc-row-account-${i}" data-row-field="account" data-row-index="${i}">
                ${accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === row.accountId ? 'selected' : ''}>${esc(a.email || a.name || a.id)}</option>`).join('')}
              </select></label>
            <label class="ytc-field"><span>Channel name</span>
              <span class="ytc-inline-field">
                <input id="ytc-row-name-${i}" data-row-field="name" data-row-index="${i}" type="text" maxlength="100" placeholder="My new channel" value="${esc(row.name || '')}" />
                <button type="button" class="ytc-btn ytc-ghost" data-ytc-action="network-name-random" data-index="${i}" title="Assign a random American name">${icon('shuffle')}<span>Random</span></button>
              </span></label>
            <label class="ytc-field"><span>Handle (optional — YouTube suggests available ones)</span>
              <span class="ytc-inline-field">
                <input id="ytc-row-handle-${i}" data-row-field="handle" data-row-index="${i}" type="text" maxlength="60" placeholder="@mynewchannel" value="${esc(row.handle || '')}" />
                <button type="button" class="ytc-btn ytc-ghost" data-ytc-action="network-handle-check" data-index="${i}" title="Check availability with YouTube, network only">${icon('badge-check')}<span>Check</span></button>
              </span></label>
            <button type="button" class="ytc-btn ytc-ghost ytc-row-remove" data-ytc-action="network-row-remove" data-index="${i}" aria-label="Remove channel row">${icon('trash-2')}</button>
          </div>`).join('');
        const results = arr(S.networkResults).length ? `<div class="ytc-card"><h4>Creation results</h4>
          <ul class="ytc-results">${S.networkResults.map((r) => `<li class="${r.ok ? 'ok' : 'err'}">
            ${esc(r.email || '')} — ${esc(r.name || '')}: ${r.ok
              ? `${r.imported ? 'Imported existing channel' : 'Created'}: ${esc(r.channel && r.channel.name || 'YouTube channel')} (${esc(r.channel && r.channel.handle || r.handle || '')})`
              : esc(r.errorHint ? `${r.error || 'Failed'} — ${r.errorHint}` : (r.detail ? `${r.error || 'Failed'} — ${r.detail}` : (r.error || 'Failed')))}
          </li>`).join('')}</ul></div>` : '';
        return `<section class="ytc-panel">
          <div class="ytc-section-head"><div><h3>Create channel — network only</h3>
            <p>Create one or more channels with the Gmail sessions saved by Connect Gmail. No Data API key, OAuth client JSON, browser automation or imported cookie files are used.</p></div></div>
          <div class="ytc-card ytc-session">
            <div><strong>${ready ? 'Gmail network session ready' : 'No YouTube session'}</strong>
              <p class="ytc-muted">${esc(account.email || '')}</p></div>
            ${ready ? `<span class="ytc-badge">Connected</span>` : `<button type="button" class="ytc-btn ytc-primary" data-ytc-action="open-accounts">${icon('log-in')}<span>Connect Gmail</span></button>`}
          </div>
          ${!ready ? `<div class="ytc-note">${icon('info')}<span>Reconnect this Gmail in Connect Accounts to refresh its network session.</span></div>` : `
            <div class="ytc-create-rows">${rows}</div>
            <div class="ytc-actions">
              <button type="button" class="ytc-btn" data-ytc-action="network-row-add" ${S.busy ? 'disabled' : ''}>${icon('plus')}<span>Add another channel</span></button>
              <button type="button" class="ytc-btn" data-ytc-action="network-names-random" ${S.busy ? 'disabled' : ''}>${icon('shuffle')}<span>Fill all with random names</span></button>
              <button type="button" class="ytc-btn ytc-primary" data-ytc-action="network-create" ${S.busy ? 'disabled' : ''}>${icon('plus-circle')}<span>${S.busy === 'network-create' ? 'Creating…' : `Create ${S.networkRows.length} channel${S.networkRows.length === 1 ? '' : 's'} — network only`}</span></button>
            </div>
            ${results}`}
        </section>`;
    }

    function createPanel() {
        const account = selectedAccount();
        if (!account || !account.email) {
            return `<section class="ytc-panel"><div class="ytc-empty">${icon('mail')}<h3>Gmail address unavailable</h3>
                <p>Refresh the Gmail's OAuth connection in Connect Accounts so channel creation can be linked to it.</p>
                <button type="button" class="ytc-btn" data-ytc-action="refresh-identity">Refresh Gmail identity</button></div></section>`;
        }
        const session = obj(S.session);
        const isNetwork = account.authMode === 'network' || session.authMode === 'network';
        const ready = !!session.connected;
        if (isNetwork) return networkCreatePanel(account, session, ready);
        return `<section class="ytc-panel">
          <div class="ytc-section-head"><div><h3>Create channel</h3>
            <p>Channels are created through YouTube's web endpoints using an in-app session. No browser automation or imported cookie files are used.</p></div></div>
          <div class="ytc-card ytc-session">
            <div><strong>${ready ? 'Creator session ready' : 'Creator session not connected'}</strong>
              <p class="ytc-muted">${esc(account.email)}</p></div>
            <button type="button" class="ytc-btn ${ready ? 'ytc-ghost' : 'ytc-primary'}" data-ytc-action="${ready ? 'session-disconnect' : 'session-connect'}" ${S.busy ? 'disabled' : ''}>
              ${icon(ready ? 'log-out' : 'log-in')}<span>${S.busy === 'session' ? 'Opening sign-in…' : (ready ? 'Disconnect session' : 'Sign in to YouTube')}</span></button>
          </div>
          ${!ready ? `<div class="ytc-note">${icon('info')}<span>Sign in once for this Gmail before opening the creation form.</span></div>` : `
            <div class="ytc-form-grid">
              <label class="ytc-field"><span>Channel name</span><input id="ytc-new-name" type="text" maxlength="100" value="${esc(S.formDraft.name || (S.form && S.form.defaultName) || '')}" placeholder="My new channel" /></label>
              <label class="ytc-field"><span>Handle</span><input id="ytc-new-handle" type="text" maxlength="60" value="${esc(S.formDraft.handle || (S.form && S.form.defaultHandle) || '')}" placeholder="@mynewchannel" /></label>
            </div>
            <div class="ytc-actions">
              <button type="button" class="ytc-btn" data-ytc-action="form-open" ${S.busy ? 'disabled' : ''}>${icon('file-plus-2')}<span>Open creation form</span></button>
              ${S.form ? `<button type="button" class="ytc-btn" data-ytc-action="handle-validate" ${S.busy ? 'disabled' : ''}>${icon('badge-check')}<span>Check handle</span></button>
              <button type="button" class="ytc-btn ytc-primary" data-ytc-action="channel-create" ${S.busy ? 'disabled' : ''}>${icon('plus-circle')}<span>${S.busy === 'create' ? 'Creating…' : 'Create channel'}</span></button>` : ''}
            </div>
            ${S.handleResult ? `<div class="ytc-card"><h4>Handle check</h4><p>${esc(S.handleResult.message || S.handleResult.result || 'Handle checked.')}</p>
              ${arr(S.handleResult.variations).length ? `<p class="ytc-muted">Suggestions: ${S.handleResult.variations.map(esc).join(', ')}</p>` : ''}</div>` : ''}`}
        </section>`;
    }

    function render() {
        const host = document.getElementById(ROOT);
        if (!host) return;
        host.innerHTML = `<div class="ytc-root">
          <header class="ytc-head"><div><h2>YouTube Channels</h2>
            <p>Saved Gmails own their channels. Create channels, upload videos and read channel info with network-only sessions.</p></div>
            <button type="button" class="ytc-btn" data-ytc-action="refresh">${icon('refresh-cw')}<span>Refresh</span></button></header>
          ${alertBox()}
          ${clipsSourceCard()}
          ${accountBar()}
          ${S.accounts.length ? tabs() : ''}
          ${S.tab === 'info' ? infoPanel() : S.tab === 'upload' ? uploadPanel() : createPanel()}
        </div>`;
        if (window.lucide) window.lucide.createIcons();
    }

    async function loadChannels() {
        if (!S.accountId) { S.channels = []; S.info = null; return; }
        const result = await call('ytcChannels', { destinationId: S.accountId });
        S.channels = result.ok === false ? [] : arr(result.channels);
        S.info = result.ok === false ? null : (result.info || S.info);
    }

    async function loadUploads() {
        if (!S.accountId) { S.uploads = []; return; }
        const result = await call('ytcUploads', { destinationId: S.accountId });
        S.uploads = result.ok === false ? [] : arr(result.uploads);
    }

    async function loadJobs() {
        const result = await call('listJobs');
        S.jobs = result.ok === false ? [] : arr(result.items || result.jobs || result);
        const jobs = finishedJobs();
        if (!jobs.some((j) => j.id === S.selectedJobId)) S.selectedJobId = jobs.length ? jobs[0].id : '';
    }

    async function loadSession() {
        const account = selectedAccount();
        if (!account || !account.email) { S.session = { ok: true, connected: false }; return; }
        S.session = await call('ytcSessionStatus', { email: account.email, destinationId: account.id });
    }

    async function load() {
        const accounts = await call('ytcAccounts');
        S.accounts = accounts.ok === false ? [] : arr(accounts.accounts);
        const badge = document.getElementById('sidebar-ytchannels-badge');
        if (badge) {
            const count = S.accounts.length;
            badge.textContent = String(count);
            badge.style.display = count ? '' : 'none';
        }
        const saved = S.accounts.filter((a) => a && a.email);
        if (!saved.some((a) => a.id === S.accountId)) S.accountId = saved.length ? saved[0].id : '';
        ensureNetworkRows();
        await Promise.all([loadChannels(), loadUploads(), loadJobs(), loadSession(), loadClipState()]);
        render();
        maybeAutoPick();
    }

    async function refreshAll() {
        S.busy = 'refresh';
        render();
        await load();
        S.busy = '';
        render();
    }

    async function onAction(action, el) {
        const account = selectedAccount();
        if (action === 'network-name-random' || action === 'network-names-random') {
            syncNetworkRows();
            const indexes = action === 'network-names-random'
                ? S.networkRows.map((_, i) => i) : [Number(el.dataset.index)];
            let assigned = 0;
            indexes.filter((i) => Number.isInteger(i) && S.networkRows[i]).forEach((i) => {
                const row = S.networkRows[i];
                const name = randomAmericanName();
                if (!name) return;
                row.name = name;
                if (!str(row.handle).trim()) {
                    row.handle = name.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 26);
                }
                assigned += 1;
            });
            if (!assigned) { S.error = 'The bundled American-name list is unavailable in this build.'; S.message = ''; }
            else {
                S.message = `Random name picked from ${americanNames().length} bundled American names. You can edit any name or handle.`;
                S.error = '';
            }
            render(); return;
        }
        if (action === 'network-handle-check') {
            syncNetworkRows();
            const index = Number(el.dataset.index);
            const row = S.networkRows[index];
            if (!row) return;
            const owner = networkAccounts().find((a) => a.id === row.accountId);
            if (!owner || !owner.email) { S.error = 'Choose a connected Gmail first.'; render(); return; }
            const preferred = str(row.handle).trim().replace(/^@/, '') ||
                row.name.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 26);
            if (preferred.length < 3) { S.error = 'Enter a channel name or handle first.'; render(); return; }
            S.busy = 'handle'; render();
            const form = await call('ytcCreationForm', { email: owner.email });
            if (form.ok === false) {
                if (form.code === 'no-token') {
                    S.message = 'YouTube did not offer a creation form because this Gmail already has a channel. Click “Create channel — network only” to import the existing channel.';
                    S.error = '';
                } else setResult(form);
                S.busy = ''; render(); return;
            }
            const result = await call('ytcValidateHandle', { email: owner.email, handle: preferred, entityKey: form.entityKey });
            if (result.ok === false) {
                setResult(result);
            } else {
                const suggestion = result.result === 'CHANNEL_HANDLE_VALIDATION_RESULT_OK'
                    ? (result.handle || preferred)
                    : arr(result.variations).find((v) => str(v).trim());
                if (suggestion) {
                    row.handle = str(suggestion).replace(/^@/, '');
                    S.message = `Handle @${row.handle} is available. YouTube suggested it over the network session.`;
                    S.error = '';
                } else {
                    S.error = result.message || 'That handle is unavailable and YouTube suggested no alternative.';
                    S.message = '';
                }
            }
            S.busy = ''; render(); return;
        }
        if (action === 'network-row-add') {
            syncNetworkRows();
            ensureNetworkRows();
            const first = networkAccounts()[0];
            S.networkRows.push({ accountId: (account && account.authMode === 'network' && account.id) || (first && first.id) || '', name: '', handle: '' });
            S.message = ''; S.error = '';
            render(); return;
        }
        if (action === 'network-row-remove') {
            syncNetworkRows();
            const index = Number(el.dataset.index);
            if (Number.isInteger(index) && S.networkRows.length > 1) S.networkRows.splice(index, 1);
            render(); return;
        }
        if (action === 'network-create') {
            syncNetworkRows();
            const items = S.networkRows.map((row) => ({
                destinationId: row.accountId,
                email: (networkAccounts().find((a) => a.id === row.accountId) || {}).email || '',
                name: str(row.name).trim(),
                handle: str(row.handle).trim()
            }));
            S.busy = 'network-create'; S.networkResults = []; render();
            const result = await call('ytcNetworkCreateChannels', { items });
            if (result.ok === false) setResult(result);
            else {
                S.networkResults = Array.isArray(result.results) ? result.results : [];
                S.message = `Created ${result.created || 0} of ${items.length} channel(s) through the network session.`
                    + (result.imported ? ` Imported ${result.imported} existing YouTube channel(s).` : '');
                S.error = '';
                S.networkRows.forEach((row) => { row.name = ''; row.handle = ''; });
            }
            S.busy = '';
            await load();
            render(); return;
        }
        if (action === 'network-video-pick') {
            syncNetworkUploadDraft();
            const chosen = await call('selectVideoFile', {});
            if (chosen && chosen.ok === false) { setResult(chosen); render(); return; }
            const filePath = typeof chosen === 'string' ? chosen
                : str(chosen && (chosen.filePath || chosen.path || chosen.file || (Array.isArray(chosen.files) ? chosen.files[0] : '')));
            if (!filePath) return;
            S.networkVideoPath = filePath;
            S.clipMeta = null;
            S.clipManualVideo = true;
            S.clipAutoDone = true;
            if (!S.networkUploadTitle) S.networkUploadTitle = filePath.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
            S.message = ''; S.error = '';
            render(); return;
        }
        if (action === 'clips-source-save') {
            syncNetworkUploadDraft();
            const input = document.getElementById('ytc-clips-source-url');
            const url = str(input ? input.value : S.clipSourceDraft).trim();
            if (!url) { S.error = 'Enter a YouTube channel videos URL first.'; S.message = ''; render(); return; }
            S.busy = 'clips-source'; render();
            const result = await call('ytcClipsSourceSave', { url });
            S.busy = '';
            if (result && result.ok === false) setResult(result);
            else {
                S.clipSourceDraft = '';
                S.clipMeta = null; S.clipGenerated = null; S.clipManualVideo = false; S.clipAutoDone = false;
                // BUG-1609: a new source invalidates the old clip entirely.
                S.networkVideoPath = ''; S.networkUploadTitle = ''; S.networkUploadDescription = '';
                S.message = 'Source saved. Clips are prepared when you open the Upload network tab.';
                S.error = '';
            }
            await loadClipState();
            render(); return;
        }
        if (action === 'clips-storage-reveal') {
            const storagePath = str(obj(S.clipState).storagePath);
            const openFolder = api().openFolder;
            if (!storagePath) { S.error = 'No storage location is available yet.'; S.message = ''; render(); return; }
            if (typeof openFolder !== 'function') { S.error = 'Opening folders is unavailable in this build.'; S.message = ''; render(); return; }
            try {
                const result = await openFolder(storagePath);
                if (result && result.ok === false) setResult(result);
                else { S.message = `Opened storage: ${storagePath}`; S.error = ''; }
            } catch (e) {
                S.error = e && e.message ? e.message : 'Could not open the storage folder.';
                S.message = '';
            }
            render(); return;
        }
        if (action === 'clips-pick-random') {
            await runClipPick(true);
            return;
        }
        if (action === 'network-upload') {
            syncNetworkUploadDraft();
            const channelSelect = document.getElementById('ytc-network-upload-channel');
            const channelId = channelSelect ? channelSelect.value : '';
            if (!S.networkVideoPath) { S.error = 'Choose a video from your PC first.'; render(); return; }
            if (!channelId) { S.error = 'Fetch channel info first so the upload knows which channel to use.'; render(); return; }
            S.busy = 'network-upload'; render();
            const result = await call('ytcNetworkUpload', {
                destinationId: S.accountId,
                email: account && account.email,
                videoPath: S.networkVideoPath,
                channelId,
                title: S.networkUploadTitle,
                privacy: S.networkUploadPrivacy,
                description: S.networkUploadDescription,
                clipId: S.clipMeta && S.clipMeta.clipId || ''
            });
            S.busy = '';
            if (result.ok === false) {
                // Keep the selected clip and its metadata so the user can retry.
                setResult(result);
            } else {
                setResult(result, `Uploaded: ${result.upload && result.upload.url ? result.upload.url : result.videoId}${result.warning ? ` (${result.warning})` : ''}`);
                S.networkVideoPath = ''; S.networkUploadTitle = ''; S.networkUploadDescription = '';
                S.clipMeta = null; S.clipGenerated = null; S.clipManualVideo = false;
                S.clipAutoDone = false;
                const state = await loadClipState();
                // BUG-1608: repaint the cleared form before the next pick, or
                // syncNetworkUploadDraft() reads the previous clip's text.
                render();
                if (Number(state.remaining) > 0) maybeAutoPick();
            }
            await load(); render(); return;
        }
        if (action === 'network-recover') {
            const result = await call('ytcNetworkRecover');
            if (result && result.ok) {
                S.message = `Recovered ${result.email || 'Gmail'}`;
                S.error = '';
            } else {
                S.error = (result && result.error) || 'Could not recover a saved Gmail sign-in.';
                S.message = '';
            }
            await load();
            render(); return;
        }
        if (action === 'refresh') return refreshAll();
        if (action === 'open-accounts') return showView('antigravity');
        if (action === 'refresh-identity') {
            setResult(await call('ytcIdentityRefresh', { destinationId: S.accountId }), 'Gmail identity refreshed.');
            return refreshAll();
        }
        if (action === 'info-fetch') {
            S.busy = 'info'; render();
            const result = await call('ytcInfo', { destinationId: S.accountId });
            setResult(result, 'Channel info updated.');
            S.info = result.ok === false ? null : result;
            S.busy = ''; await loadChannels(); render(); return;
        }
        if (action === 'open-channel') {
            const channelId = el.dataset.id;
            if (!channelId) return;
            const result = await call('ytcNetworkOpenChannel', {
                destinationId: S.accountId,
                email: account && account.email,
                channelId
            });
            setResult(result, result && result.url ? `Opened live Studio session: ${result.url}` : 'Live channel session opened.');
            return;
        }
        if (action === 'forget-channel') {
            setResult(await call('ytcChannelForget', { destinationId: S.accountId, channelId: el.dataset.id }), 'Channel removed from this Gmail.');
            await loadChannels(); render(); return;
        }
        if (action === 'upload-queue') {
            const jobId = (document.getElementById('ytc-job') || {}).value || '';
            const title = (document.getElementById('ytc-upload-title') || {}).value || '';
            const channelId = (document.getElementById('ytc-upload-channel') || {}).value || '';
            const visibility = (document.getElementById('ytc-upload-visibility') || {}).value || 'private';
            syncUploadDraft();
            S.busy = 'upload'; render();
            const result = await call('ytcUpload', {
                jobId, destinationId: S.accountId, channelId,
                metadata: { title, visibility }
            });
            setResult(result, 'Video added to this Gmail\'s upload queue.');
            S.busy = ''; await loadUploads(); render(); return;
        }
        if (action === 'session-connect') {
            if (!account || !account.email) { S.error = 'No Gmail selected.'; render(); return; }
            S.busy = 'session'; render();
            const result = await call('ytcSessionConnect', { email: account.email });
            setResult(result, 'YouTube session connected for channel creation.');
            S.busy = ''; await loadSession(); render(); return;
        }
        if (action === 'session-disconnect') {
            if (!account || !account.email) return;
            setResult(await call('ytcSessionDisconnect', { email: account.email }), 'Creator session disconnected.');
            S.form = null; S.handleResult = null; await loadSession(); render(); return;
        }
        if (action === 'form-open') {
            if (!account || !account.email) return;
            syncFormDraft();
            S.busy = 'form'; render();
            const result = await call('ytcCreationForm', { email: account.email });
            if (result.ok === false) {
                if (result.code === 'no-token') {
                    S.message = 'YouTube did not offer a creation form because this Gmail already has a channel. Use the network Create tab to import the existing channel.';
                    S.error = '';
                } else setResult(result);
            }
            else { S.form = result; S.handleResult = null; S.message = 'Creation form ready. Check your handle, then create the channel.'; S.error = ''; }
            S.busy = ''; render(); return;
        }
        if (action === 'handle-validate') {
            if (!account || !account.email || !S.form) return;
            const handle = (document.getElementById('ytc-new-handle') || {}).value || '';
            syncFormDraft();
            S.busy = 'handle'; render();
            const result = await call('ytcValidateHandle', {
                email: account.email, handle, entityKey: S.form.entityKey
            });
            if (result.ok === false) { setResult(result); }
            else { S.handleResult = result; S.message = 'Handle checked.'; S.error = ''; }
            S.busy = ''; render(); return;
        }
        if (action === 'channel-create') {
            if (!account || !account.email || !S.form) return;
            const name = (document.getElementById('ytc-new-name') || {}).value || '';
            const handle = (document.getElementById('ytc-new-handle') || {}).value || '';
            syncFormDraft();
            S.busy = 'create'; render();
            const result = await call('ytcCreateChannel', {
                email: account.email, name, handle, token: S.form.token
            });
            setResult(result, result.ok === false ? '' : `Channel created: ${result.channel && result.channel.name || 'YouTube channel'}.`);
            S.busy = '';
            if (result.ok !== false) { S.form = null; S.handleResult = null; }
            await loadChannels(); render(); return;
        }
    }

    function bind() {
        if (S.bound) return;
        S.bound = true;
        const root = document.getElementById(ROOT);
        if (!root) return;
        root.addEventListener('click', (event) => {
            const tab = event.target.closest && event.target.closest('[data-ytc-tab]');
            if (tab) {
                S.tab = tab.dataset.ytcTab;
                S.message = ''; S.error = '';
                S.clipAutoDone = false;
                render();
                maybeAutoPick();
                return;
            }
            const button = event.target.closest && event.target.closest('[data-ytc-action]');
            if (button) onAction(button.dataset.ytcAction, button);
        });
        root.addEventListener('input', (event) => {
            const target = event.target;
            const id = target && target.id;
            if (target && target.dataset && target.dataset.rowField) {
                const row = S.networkRows[Number(target.dataset.rowIndex)];
                if (row) row[target.dataset.rowField] = target.value;
                return;
            }
            if (id === 'ytc-clips-source-url') S.clipSourceDraft = target.value;
            else if (id === 'ytc-new-name' || id === 'ytc-new-handle') syncFormDraft();
            else if (id === 'ytc-upload-title') syncUploadDraft();
            else if (id === 'ytc-network-upload-title' || id === 'ytc-network-upload-description') syncNetworkUploadDraft();
        });
        root.addEventListener('change', (event) => {
            const target = event.target;
            if (target && target.dataset && target.dataset.rowField === 'account') {
                const row = S.networkRows[Number(target.dataset.rowIndex)];
                if (row) row.accountId = target.value;
                return;
            }
            if (target && target.id === 'ytc-account-select') {
                S.accountId = target.value;
                S.form = null; S.handleResult = null; S.info = null;
                S.networkRows = [{ accountId: S.accountId, name: '', handle: '' }];
                S.networkResults = [];
                load();
                return;
            }
            if (target && target.id === 'ytc-network-upload-privacy') {
                syncNetworkUploadDraft();
                S.clipPrivacy = target.value;
                // BUG-1610: do not let an in-flight load() restore the old
                // saved value before this save settles.
                S.clipPrivacyPending = true;
                call('ytcClipsPrefsSave', { privacy: target.value }).then((result) => {
                    S.clipPrivacyPending = false;
                    if (result && result.ok === false) {
                        const code = str(result.code).trim();
                        const detail = str(result.error) || 'Could not save the privacy preference.';
                        S.error = code ? `${code}: ${detail}` : detail;
                        S.message = '';
                        render();
                        return;
                    }
                    const saved = str(result && result.privacy) || target.value;
                    S.clipPrivacy = saved;
                    S.networkUploadPrivacy = saved;
                    if (obj(S.clipState).privacy !== saved) S.clipState.privacy = saved;
                });
                return;
            }
            if (event.target && event.target.id === 'ytc-job') {
                // The title still belongs to the previous job at this point;
                // render() picks the new job's saved/manual title instead.
                S.selectedJobId = event.target.value;
                render();
            }
        });
        if (typeof api().onYtcEvent === 'function') {
            api().onYtcEvent((data) => {
                const type = obj(data).type;
                if (type === 'info' || type === 'channel-created' || type === 'channels-created' || type === 'upload' ||
                    type === 'network-upload' || type === 'account' || type === 'session') load();
            });
        }
    }

    window.YouTubeChannelsUI = {
        init: bind,
        load: async function () { bind(); await load(); }
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
}());
