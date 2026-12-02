'use strict';
/**
 * Tools Hub > Image Generator (ROUND 22).
 * Additive UI only: owns #view-image-generator and the ig-* class prefix.
 * All IPC goes through the batch channels declared in CONTRACT.md.
 */
(function () {
    const IDS = {
        view: 'view-image-generator',
        prompts: 'ig-prompts',
        count: 'ig-count',
        ratio: 'ig-ratio',
        generate: 'ig-generate',
        progress: 'ig-progress',
        bar: 'ig-bar',
        msg: 'ig-msg',
        status: 'ig-status',
        results: 'ig-results',
        error: 'ig-error',
        retry: 'ig-retry',
        openFolder: 'ig-open-folder'
    };
    const EMPTY_COPY = 'No images yet. Add one visual prompt per line, then choose Generate images.';
    const VALID_RATIOS = ['16:9', '9:16', '1:1'];
    const CONNECT_CODES = ['flow_cookies_needed', 'signed_out', 'STOPPED', 'HALTED'];
    const DEFAULT_RATIO = '16:9';

    const state = {
        busy: false,
        aspectRatio: DEFAULT_RATIO,
        outputDir: '',
        buttonHTML: '',
        connectButton: null,
        connectHint: null
    };

    const byId = (id) => document.getElementById(id);
    const esc = (value) => String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    function refreshIcons() {
        if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
    }

    function show(el, display) {
        if (!el) return;
        el.hidden = false;
        el.style.display = display || 'block';
    }

    function hide(el) {
        if (!el) return;
        el.hidden = true;
        el.style.display = 'none';
    }

    // Bind once per element; re-opening the tool must not stack handlers.
    function bindOnce(el, key, type, handler) {
        if (!el || el.dataset[key]) return;
        el.dataset[key] = '1';
        el.addEventListener(type, handler);
    }

    function parsePrompts(raw) {
        return String(raw == null ? '' : raw)
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
    }

    function updateCount() {
        const counter = byId(IDS.count);
        if (!counter) return;
        const n = parsePrompts(byId(IDS.prompts) && byId(IDS.prompts).value).length;
        counter.textContent = `${n} ${n === 1 ? 'prompt' : 'prompts'} · one line each`;
    }

    function syncRatio() {
        const group = byId(IDS.ratio);
        if (!group) return;
        Array.prototype.forEach.call(group.querySelectorAll('button[data-ratio]'), (btn) => {
            const active = btn.getAttribute('data-ratio') === state.aspectRatio;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function onRatioClick(event) {
        const target = event && event.target;
        const btn = target && target.closest ? target.closest('button[data-ratio]') : null;
        if (!btn) return;
        const ratio = btn.getAttribute('data-ratio');
        if (VALID_RATIOS.indexOf(ratio) === -1) return;
        state.aspectRatio = ratio;
        syncRatio();
    }

    // Results are rendered into a dedicated child so shell-provided siblings
    // (e.g. the folder button) are never destroyed by a re-render.
    function resultsBody() {
        const results = byId(IDS.results);
        if (!results) return null;
        let body = results.querySelector('.ig-results-body');
        if (!body) {
            // Drop only an empty-state placeholder, never a shell-provided control.
            Array.prototype.forEach.call(results.querySelectorAll('.ig-empty'), (node) => node.remove());
            if (!results.children.length) results.textContent = '';
            body = document.createElement('div');
            body.className = 'ig-results-body';
            results.appendChild(body);
        }
        return body;
    }

    function renderEmpty() {
        const body = resultsBody();
        if (body) body.innerHTML = `<p class="ig-empty">${esc(EMPTY_COPY)}</p>`;
    }

    function fileUrl(filePath) {
        if (!filePath) return '';
        if (window.DesktopAdapter && typeof window.DesktopAdapter.fileUrl === 'function') {
            return window.DesktopAdapter.fileUrl(filePath);
        }
        return String(filePath);
    }

    function renderStatus(items, prompts) {
        const list = byId(IDS.status);
        if (!list) return;
        list.innerHTML = items.map((item, i) => {
            const data = item || {};
            const ok = !data.error && !!data.path;
            const prompt = typeof data.prompt === 'string' ? data.prompt : (prompts[i] || '');
            const icon = ok ? 'check-circle-2' : 'alert-circle';
            const error = ok ? '' : `<span class="ig-status-error">${esc(data.error || 'Image was not created.')}</span>`;
            return `<li class="ig-status-row ${ok ? 'is-ok' : 'is-fail'}">`
                + `<span class="ig-status-icon" aria-hidden="true"><i data-lucide="${icon}"></i></span>`
                + `<span class="ig-status-text">${esc(prompt)}</span>${error}</li>`;
        }).join('');
    }

    function renderResults(items, prompts) {
        const body = resultsBody();
        if (!body) return;
        body.style.setProperty('--ig-thumb-ratio', state.aspectRatio.replace(':', ' / '));
        if (!items.length) {
            renderEmpty();
            return;
        }
        body.innerHTML = items.map((item, i) => {
            const data = item || {};
            const error = data.error ? String(data.error) : '';
            const path = data.path ? String(data.path) : '';
            if (error || !path) {
                return `<div class="ig-thumb ig-thumb-failed">`
                    + `<span class="ig-failed-icon" aria-hidden="true"><i data-lucide="alert-circle"></i></span>`
                    + `<p class="ig-failed-text">${esc(error || 'Image was not created.')}</p></div>`;
            }
            const prompt = typeof data.prompt === 'string' ? data.prompt : (prompts[i] || '');
            return `<figure class="ig-thumb"><img src="${esc(fileUrl(path))}" alt="${esc(prompt)}" loading="lazy">`
                + `<figcaption class="ig-thumb-cap">${esc(prompt)}</figcaption></figure>`;
        }).join('');
    }

    function errorTextNode() {
        const box = byId(IDS.error);
        if (!box) return null;
        let node = box.querySelector('.ig-error-text');
        if (!node) {
            node = document.createElement('span');
            node.className = 'ig-error-text';
            box.insertBefore(node, box.firstChild);
        }
        return node;
    }

    function setErrorText(message) {
        const box = byId(IDS.error);
        const node = errorTextNode();
        if (!box || !node) return;
        // Clear stray text placeholders without touching shell-provided buttons.
        Array.prototype.forEach.call(box.childNodes, (child) => {
            if (child.nodeType === 3 && child !== node && child.textContent) child.textContent = '';
        });
        node.textContent = String(message == null ? '' : message);
    }

    function removeConnectButton() {
        if (state.connectButton) {
            state.connectButton.remove();
            state.connectButton = null;
        }
        if (state.connectHint) {
            state.connectHint.remove();
            state.connectHint = null;
        }
    }

    function addConnectButton(box) {
        removeConnectButton();
        if (!box) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ig-btn ig-btn-secondary ig-connect';
        btn.innerHTML = '<i data-lucide="log-in" aria-hidden="true"></i><span>Connect Google Flow</span>';
        btn.addEventListener('click', () => {
            if (typeof window.showView === 'function') window.showView('antigravity');
        });
        box.appendChild(btn);
        const hint = document.createElement('span');
        hint.className = 'ig-connect-hint';
        hint.textContent = 'Opens Connect Accounts & AI Models.';
        box.appendChild(hint);
        state.connectButton = btn;
        state.connectHint = hint;
    }

    function showError(message, needsConnect, allowRetry) {
        const text = String(message == null ? '' : message);
        const msg = byId(IDS.msg);
        if (msg) msg.textContent = text;
        const box = byId(IDS.error);
        if (!box) return;
        setErrorText(text);
        if (needsConnect) addConnectButton(box);
        else removeConnectButton();
        show(box, 'flex');
        if (allowRetry === false) hide(byId(IDS.retry));
        else show(byId(IDS.retry), 'inline-flex');
        refreshIcons();
    }

    function clearError() {
        setErrorText('');
        removeConnectButton();
        hide(byId(IDS.error));
        hide(byId(IDS.retry));
    }

    const ImageGeneratorTool = {
        open() {
            if (typeof window.showView === 'function') window.showView('image-generator');

            const view = byId(IDS.view);
            const prompts = byId(IDS.prompts);
            const ratio = byId(IDS.ratio);
            const gen = byId(IDS.generate);
            const retry = byId(IDS.retry);
            const folder = byId(IDS.openFolder);
            const msg = byId(IDS.msg);
            const status = byId(IDS.status);
            const results = byId(IDS.results);

            if (prompts) {
                bindOnce(prompts, 'igInputBound', 'input', updateCount);
                bindOnce(prompts, 'igKeyBound', 'keydown', (event) => {
                    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                        event.preventDefault();
                        ImageGeneratorTool.generate();
                    }
                });
            }
            if (ratio) bindOnce(ratio, 'igRatioBound', 'click', onRatioClick);
            if (gen) {
                bindOnce(gen, 'igGenerateBound', 'click', () => ImageGeneratorTool.generate());
                if (!state.buttonHTML) state.buttonHTML = gen.innerHTML;
            }
            if (retry) bindOnce(retry, 'igRetryBound', 'click', () => ImageGeneratorTool.generate());
            if (folder) {
                bindOnce(folder, 'igFolderBound', 'click', () => {
                    if (!state.outputDir) return;
                    if (window.electronAPI && typeof window.electronAPI.openFolder === 'function') {
                        window.electronAPI.openFolder(state.outputDir);
                    }
                });
            }

            // Live regions are an a11y requirement even if markup omits them.
            if (msg && !msg.getAttribute('aria-live')) msg.setAttribute('aria-live', 'polite');
            if (status && !status.getAttribute('aria-live')) status.setAttribute('aria-live', 'polite');
            if (results && !results.getAttribute('aria-live')) results.setAttribute('aria-live', 'polite');

            syncRatio();
            updateCount();
            // Fill the empty state only; a previous batch's results stay intact.
            if (results && !results.querySelector('.ig-results-body')) renderEmpty();
            if (view && !view.dataset.igReady) view.dataset.igReady = '1';
            refreshIcons();
        },

        async generate() {
            if (state.busy) return;
            const prompts = parsePrompts(byId(IDS.prompts) && byId(IDS.prompts).value);
            if (!prompts.length) {
                showError('Add at least one visual prompt.', false, false);
                return;
            }

            state.busy = true;
            const btn = byId(IDS.generate);
            const bar = byId(IDS.bar);
            const msg = byId(IDS.msg);
            const progress = byId(IDS.progress);

            if (btn) {
                if (!state.buttonHTML) state.buttonHTML = btn.innerHTML;
                btn.disabled = true;
                btn.innerHTML = '<span class="ig-busy-label">Generating…</span>';
            }
            clearError();
            const list = byId(IDS.status);
            if (list) list.innerHTML = '';
            renderEmpty();
            hide(byId(IDS.openFolder));
            state.outputDir = '';
            if (bar) bar.style.width = '0%';
            if (msg) msg.textContent = 'Preparing your images…';
            show(progress, 'block');

            let unsubscribe = null;
            try {
                const api = window.electronAPI;
                if (!api || typeof api.aiImageGenerateBatch !== 'function') {
                    throw new Error('AI image generation is not available in this build.');
                }
                if (typeof api.onAiImageBatchProgress === 'function') {
                    unsubscribe = api.onAiImageBatchProgress((data) => {
                        if (!data) return;
                        const total = Number(data.total) || 0;
                        const done = Number(data.done) || 0;
                        if (total > 0 && bar) {
                            const pct = Math.max(0, Math.min(100, (done / total) * 100));
                            bar.style.width = `${pct.toFixed(1)}%`;
                        }
                        if (data.message && msg) msg.textContent = String(data.message);
                    });
                }

                const res = await api.aiImageGenerateBatch({
                    prompts,
                    aspectRatio: state.aspectRatio,
                    style: ''
                });

                if (!res || res.ok === false) {
                    const message = res && res.message ? String(res.message) : 'Image generation could not be completed.';
                    const code = res && res.code ? String(res.code) : '';
                    showError(message, CONNECT_CODES.indexOf(code) !== -1);
                    if (window.Toast) Toast.error(message);
                    return;
                }

                const items = Array.isArray(res.items) ? res.items : [];
                state.outputDir = res.outputDir ? String(res.outputDir) : '';
                renderStatus(items, prompts);
                renderResults(items, prompts);
                if (state.outputDir) show(byId(IDS.openFolder), 'inline-flex');
                const made = items.filter((item) => item && item.path && !item.error).length;
                if (window.Toast) Toast.success(`Generated ${made} image${made === 1 ? '' : 's'}.`);
            } catch (err) {
                const message = err && err.message ? String(err.message) : 'Image generation could not be completed.';
                const code = err && err.code ? String(err.code) : '';
                showError(message, CONNECT_CODES.indexOf(code) !== -1);
                if (window.Toast) Toast.error(message);
            } finally {
                if (typeof unsubscribe === 'function') {
                    try { unsubscribe(); } catch (_) { /* listener already gone */ }
                }
                state.busy = false;
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = state.buttonHTML || 'Generate images';
                }
                hide(progress);
                if (bar) bar.style.width = '0%';
                refreshIcons();
            }
        }
    };

    window.ImageGeneratorTool = ImageGeneratorTool;
})();
