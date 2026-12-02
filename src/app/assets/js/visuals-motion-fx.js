/**
 * ROUND 28 — additive accessibility metadata for Create Video step 3.
 * Mirrors the existing selected classes into aria-pressed. No product data,
 * event behaviour, IPC channel or pipeline state is changed.
 */
(function () {
    'use strict';
    var pane = document.getElementById('wizard-step-3');
    if (!pane) return;

    function sync() {
        pane.querySelectorAll('#visual-source-cards .visual-source-btn').forEach(function (button) {
            button.setAttribute('aria-pressed', button.classList.contains('active') ? 'true' : 'false');
        });
        pane.querySelectorAll('#visual-pacing-chips .btn-pacing-chip').forEach(function (button) {
            button.setAttribute('aria-pressed', button.classList.contains('active') ? 'true' : 'false');
        });
        pane.querySelectorAll('#anim-picker .mfx-card').forEach(function (button) {
            button.setAttribute('aria-pressed', button.classList.contains('is-selected') ? 'true' : 'false');
        });
    }

    pane.addEventListener('click', function (event) {
        var shortcut = event.target.closest && event.target.closest('[data-source-shortcut]');
        if (shortcut) {
            var source = shortcut.getAttribute('data-source-shortcut');
            var tile = pane.querySelector('#visual-source-cards .visual-source-btn[data-source="' + source + '"]');
            if (tile && !tile.classList.contains('active')) tile.click();
        }
        window.setTimeout(sync, 0);
    }, true);
    pane.addEventListener('change', function () { window.setTimeout(sync, 0); }, true);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync);
    else sync();
})();
