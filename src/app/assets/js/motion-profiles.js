/**
 * VidPulse motion profile registry.
 *
 * Single source of truth for the 18 Create Video motion picks, their renderer
 * modes and the template/AI/manual precedence. Plain UMD: no dependencies.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.MotionProfiles = api;
})(typeof window !== 'undefined' ? window : null, function () {
    'use strict';

    // Labels, icons and hints are the exact strings used by the Create Video picker.
    const MOTIONS = [
        { value: 'random', label: 'Auto Mix', icon: 'shuffle', hint: 'A different cinematic move on every scene', promptCue: 'vary the framing between scenes for a natural rhythm', searchHint: 'cinematic camera move', intensity: 'medium' },
        { value: 'zoom_in', label: 'Zoom In', icon: 'zoom-in', hint: 'Slow push into the picture', promptCue: 'leave headroom above the subject for a gentle push-in', searchHint: 'slow push-in shot', intensity: 'low' },
        { value: 'zoom_out', label: 'Zoom Out', icon: 'zoom-out', hint: 'Slow pull back to reveal the picture', promptCue: 'frame wide so the pull-back reveals context', searchHint: 'wide pull-back shot', intensity: 'low' },
        { value: 'pan_right', label: 'Pan Right', icon: 'arrow-right', hint: 'Camera glides to the right', promptCue: 'place the subject left of center with room to the right', searchHint: 'rightward pan view', intensity: 'low' },
        { value: 'pan_left', label: 'Pan Left', icon: 'arrow-left', hint: 'Camera glides to the left', promptCue: 'place the subject right of center with room to the left', searchHint: 'leftward pan view', intensity: 'low' },
        { value: 'pan_up', label: 'Pan Up', icon: 'arrow-up', hint: 'Camera tilts upward', promptCue: 'anchor the lower frame and leave sky above', searchHint: 'upward tilt shot', intensity: 'low' },
        { value: 'pan_down', label: 'Pan Down', icon: 'arrow-down', hint: 'Camera tilts downward', promptCue: 'anchor the top of frame and leave foreground below', searchHint: 'downward tilt shot', intensity: 'low' },
        { value: 'dynamic_pan', label: 'Diagonal', icon: 'move-up-right', hint: 'Zoom while moving diagonally', promptCue: 'keep the subject centered while the frame drifts diagonally', searchHint: 'diagonal dolly shot', intensity: 'medium' },
        { value: 'camera_push', label: 'Push In', icon: 'scan', hint: 'Steady, subtle dolly push', promptCue: 'keep the subject steady with clear space ahead for the dolly', searchHint: 'steady dolly push', intensity: 'low' },
        { value: 'punch_in', label: 'Punch In', icon: 'maximize-2', hint: 'Quick zoom on the scene start', promptCue: 'start wide on the subject then tighten on the detail', searchHint: 'quick punch-in shot', intensity: 'medium' },
        { value: 'crash_zoom', label: 'Crash Zoom', icon: 'zap', hint: 'Fast dramatic zoom', promptCue: 'center the subject with clean margins for a fast zoom', searchHint: 'fast zoom shot', intensity: 'high' },
        { value: 'whip_pan', label: 'Whip Pan', icon: 'wind', hint: 'Fast swipe into the shot', promptCue: 'place the subject near the edge so the swipe reads clearly', searchHint: 'whip pan transition', intensity: 'medium' },
        { value: 'drift', label: 'Drift', icon: 'waves', hint: 'Gentle floating movement', promptCue: 'give the subject breathing room on all sides', searchHint: 'gentle drone drift', intensity: 'low' },
        { value: 'shake', label: 'Handheld', icon: 'vibrate', hint: 'Natural handheld camera shake', promptCue: 'keep the horizon level and the subject upright', searchHint: 'handheld documentary shot', intensity: 'high' },
        { value: 'pulse', label: 'Pulse', icon: 'activity', hint: 'Rhythmic zoom in and out', promptCue: 'center the subject with symmetrical margins', searchHint: 'rhythmic zoom loop', intensity: 'medium' },
        { value: 'rotation_spin', label: 'Sway', icon: 'rotate-cw', hint: 'Soft rotating sway', promptCue: 'keep the subject near center so the sway stays subtle', searchHint: 'subtle rotating sway', intensity: 'medium' },
        { value: 'glitch', label: 'Glitch', icon: 'sparkles', hint: 'Zoom with quick glitch jumps', promptCue: 'frame the subject centrally with clean edges for jump cuts', searchHint: 'glitch transition shot', intensity: 'high' },
        { value: 'none', label: 'Static', icon: 'square', hint: 'No camera movement', promptCue: 'lock a clean, balanced frame with no movement', searchHint: 'static wide shot', intensity: 'low' }
    ];

    // Only the modes actually handled by the ffmpegRenderer zoompan switch.
    const RENDER_MODES = [
        'zoom_in', 'zoom_out', 'pan_right', 'pan_left', 'pan_up', 'pan_down',
        'dynamic_pan', 'camera_push', 'punch_in', 'crash_zoom', 'whip_pan',
        'drift', 'shake', 'pulse', 'glitch', 'rotation_spin'
    ];
    const RENDER_MODE_SET = new Set(RENDER_MODES);

    // Catalogue-base regexes. Direction words mirror shot-template-ui.js motionKind()
    // so a template's preview and its renderer mode agree; all other bases keep their
    // historical mapping.
    const MOTION_MODES = [
        [/^(zoomout|pullslow|pullfast|pullleft|pullright|pullback|cranepull|pullultra|kenburnsrev)/, 'zoom_out'],
        [/^(zoomin|pushslow|pushfast|pushultra|pushleft|pushright|pushup|pushdown|dronepush|cranepush|rushforward|speedramp|snapzoom|stepzoom|vertigo|kenburns)/, 'zoom_in'],
        [/panleft|dollyleft|orbitleft|tracking|reveal|glide|backdolly|followleft|walkleft/, 'pan_left'],
        [/panright|dollyright|orbitright|followright|follow|telepan/, 'pan_right'],
        [/panup|craneup|rise|lowtiltup/, 'pan_up'],
        [/pandown|cranedown|escalator|sink/, 'pan_down'],
        [/crashzoom/, 'crash_zoom'],
        [/whipin|whippan/, 'whip_pan'],
        [/punch|heartbeat|settle|rackfocus/, 'punch_in'],
        [/rotate|roll|spiral|dutch|tilt/, 'rotation_spin'],
        [/handheld|walk|quake|wobble|shake/, 'shake'],
        [/diag|sweep|skew|corner(tl|tr|bl|br)|aerialorbit|topdown/, 'dynamic_pan'],
        [/breathe|float|sway|drift|parallax|shoulder/, 'drift'],
        [/bounce/, 'pulse']
    ];

    const RANDOM_CYCLE = ['zoom_in', 'pan_right', 'zoom_out', 'pan_left', 'camera_push', 'pan_up', 'dynamic_pan', 'pan_down'];
    const CALM_DOWNGRADE = { crash_zoom: 'camera_push', shake: 'drift', glitch: 'zoom_in' };
    const ALTERNATES = ['camera_push', 'drift', 'zoom_out', 'pan_right', 'zoom_in', 'none'];

    // Id-keyed lookup while keeping MOTIONS iterable like the existing UI array.
    // Null prototype + explicit own-key guard: inherited keys such as __proto__ or
    // constructor must never be accepted as motion ids.
    const MOTION_BY_ID = Object.create(null);
    const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
    MOTIONS.forEach((m) => {
        MOTION_BY_ID[m.value] = m;
        Object.defineProperty(MOTIONS, m.value, { value: m, enumerable: false, configurable: true, writable: false });
    });

    function policy(payload) {
        const p = payload && typeof payload === 'object' ? payload : {};
        const templateEnabled = p.shot_templates_enabled === true;
        const aiEnabled = p.ai_motion_enabled === true;
        return {
            source: templateEnabled ? 'template' : aiEnabled ? 'ai' : 'manual',
            templateEnabled: templateEnabled,
            aiEnabled: aiEnabled
        };
    }

    function normalize(value) {
        if (value == null) return [];
        const raw = Array.isArray(value) ? value.join(',') : String(value);
        const out = [];
        raw.split(',').forEach((part) => {
            const id = String(part || '').trim().toLowerCase();
            if (id && hasOwn(MOTION_BY_ID, id) && out.indexOf(id) < 0) out.push(id);
        });
        return out;
    }

    function entry(id) {
        const ids = normalize(id);
        return ids.length ? MOTION_BY_ID[ids[0]] : null;
    }

    function promptCue(id) {
        const m = entry(id);
        return m ? m.promptCue : '';
    }

    function searchHint(id) {
        const m = entry(id);
        return m ? m.searchHint : '';
    }

    function label(id) {
        const m = entry(id);
        return m ? m.label : '';
    }

    function modeOf(id) {
        let key = id;
        if (key && typeof key === 'object') key = key.base || key.motion || key.camera_motion || '';
        key = String(key == null ? '' : key).trim().toLowerCase().split('|')[0];
        if (!key) return '';
        if (RENDER_MODE_SET.has(key)) return key;
        if (key === 'none') return '';
        if (key === 'random') return RANDOM_CYCLE[0];
        for (let i = 0; i < MOTION_MODES.length; i++) {
            if (MOTION_MODES[i][0].test(key)) return MOTION_MODES[i][1];
        }
        return '';
    }

    function constrain(ids, opts) {
        const mood = String((opts && opts.mood) || '').toLowerCase();
        const calm = mood === 'calm' || mood === 'serious';
        const out = [];
        const source = Array.isArray(ids) ? ids.join(',') : String(ids == null ? '' : ids);
        source.split(',').forEach((part) => {
            let id = String(part || '').trim().toLowerCase();
            const m = hasOwn(MOTION_BY_ID, id) ? MOTION_BY_ID[id] : null;
            if (!m) return;
            if (calm && m && m.intensity === 'high') id = CALM_DOWNGRADE[id] || 'camera_push';
            const n = out.length;
            if (n >= 3 && out[n - 1] === id && out[n - 2] === id && out[n - 3] === id) {
                for (let i = 0; i < ALTERNATES.length; i++) {
                    if (ALTERNATES[i] !== id && ALTERNATES[i] !== out[n - 1]) { id = ALTERNATES[i]; break; }
                }
            }
            out.push(id);
        });
        return out;
    }

    const api = {
        MOTIONS: MOTIONS,
        MOTION_BY_ID: MOTION_BY_ID,
        RENDER_MODES: RENDER_MODES,
        policy: policy,
        normalize: normalize,
        promptCue: promptCue,
        searchHint: searchHint,
        modeOf: modeOf,
        label: label,
        constrain: constrain
    };
    return api;
});
