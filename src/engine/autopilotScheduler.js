/**
 * VidPulse AI Desktop - Autopilot scheduler.
 * Uses one cancellable timer, honours the global enabled flag and each channel's
 * schedule, and reports through the injected engine emitter (no state polling).
 */
'use strict';
const Engine = require('./autopilotEngine');

const DEFAULT_INTERVAL_MS = 60000;
let timer = null;
let running = false;
const fired = new Set();

function intervalMs() {
    const value = Number(process.env.VIDPULSE_AP_SCHEDULER_MS);
    return Number.isFinite(value) && value > 0 ? Math.max(10, Math.round(value)) : DEFAULT_INTERVAL_MS;
}

function obj(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function arr(value) { return Array.isArray(value) ? value : []; }
function int(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
}

/** Wall-clock parts in a channel's IANA timezone, with a safe UTC fallback. */
function partsIn(timezone, date) {
    const zone = obj(timezone) ? 'UTC' : String(timezone || 'UTC');
    try {
        const fmt = new Intl.DateTimeFormat('en-US', {
            timeZone: zone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hourCycle: 'h23', hour12: false,
        });
        const parts = {};
        for (const part of fmt.formatToParts(date || new Date())) parts[part.type] = part.value;
        return {
            weekday: String(parts.weekday || 'mon').toLowerCase().slice(0, 3),
            date: `${parts.year || '1970'}-${parts.month || '01'}-${parts.day || '01'}`,
            time: `${String(parts.hour === '24' ? '00' : parts.hour || '00').padStart(2, '0')}:` +
                String(parts.minute || '00').padStart(2, '0'),
        };
    } catch (e) {
        const now = date || new Date();
        return {
            weekday: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][now.getDay()],
            date: now.toISOString().slice(0, 10),
            time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        };
    }
}

function jobDate(value) {
    const text = String(value || '');
    return /^\d{4}-\d\d-\d\d/.test(text) ? text.slice(0, 10) : '';
}

/** One pass over the saved schedule; emits events, never mutates state directly. */
function evaluate() {
    const state = Engine.getState();
    if (fired.size > 500) fired.clear();
    if (!state.enabled) {
        Engine.emitLog('Scheduler tick: autopilot is disabled, no run started.', 'info');
        return;
    }
    if (state.run.status === 'running' || state.run.status === 'paused') return;

    const channels = [];
    for (const channel of arr(state.channels)) {
        channels.push(channel);
        for (const child of arr(channel.children)) channels.push(child);
    }
    for (const channel of channels) {
        if (channel.auto === false) continue;
        const schedule = obj(channel.schedule);
        const local = partsIn(schedule.timezone, new Date());
        if (!arr(schedule.days).includes(local.weekday) || !arr(schedule.times).includes(local.time)) continue;
        const slot = `${channel.id}|${local.date}|${local.time}`;
        if (fired.has(slot)) continue;
        const perDay = int(schedule.videosPerDay, 0, 0, 50);
        if (perDay <= 0) continue;
        const doneToday = arr(state.jobs).filter(job => String(job.channelId) === String(channel.id) &&
            jobDate(job.createdAt) === local.date).length;
        if (doneToday >= perDay) continue;
        const ready = arr(channel.ideas).filter(idea => idea.status === 'approved' || idea.status === 'new');
        if (!ready.length) {
            Engine.emitLog(`Scheduler: "${channel.name}" has no approved ideas for ${local.time}.`, 'warn', channel.id);
            continue;
        }
        fired.add(slot);
        Engine.emitLog(`Scheduler: starting ${channel.name} at ${local.time} (${ready.length} idea(s) ready).`,
            'info', channel.id);
        Promise.resolve(Engine.dispatch('run-start', { channelIds: [channel.id], settings: {} }))
            .then(result => {
                if (!result || !result.ok) {
                    Engine.emit('run', { status: 'idle', error: result && result.error });
                } else {
                    const run = Engine.getState().run;
                    Engine.emit('run', {
                        status: run.status, progress: run.progress,
                        startedAt: run.startedAt, finishedAt: run.finishedAt,
                    });
                }
            })
            .catch(error => Engine.emitLog(`Scheduler run failed: ${String(error && error.message || error).slice(0, 200)}`,
                'error', channel.id));
        break; // one run at a time
    }
}

function scheduleNext() {
    if (!running) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        if (!running) return;
        try { evaluate(); } catch (e) { /* a bad saved value must not kill the timer */ }
        scheduleNext();
    }, intervalMs());
    if (timer && typeof timer.unref === 'function') timer.unref();
}

function start() {
    if (running) return { ok: true, running: true, already: true };
    running = true;
    Engine.emitLog(`Autopilot scheduler started (${intervalMs()}ms tick).`);
    scheduleNext();
    return { ok: true, running: true };
}

function stop() {
    if (timer) clearTimeout(timer);
    timer = null;
    running = false;
    Engine.emitLog('Autopilot scheduler stopped.');
    return { ok: true, running: false };
}

/** Re-read settings/schedule immediately and move the next tick. */
function refresh() {
    if (!running) return { ok: true, running: false };
    for (const key of [...fired]) fired.delete(key);
    if (timer) clearTimeout(timer);
    timer = null;
    try { evaluate(); } catch (e) { /* ignore malformed saved values */ }
    scheduleNext();
    return { ok: true, running: true };
}

module.exports = { start, stop, refresh };
