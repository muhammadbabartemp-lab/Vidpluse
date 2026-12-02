/* VidPulse — Transcript Intelligence (reference a-b-v4 parity).
 * Pure, browser-side equivalents of:
 *   Brain/Autopilot/insight_metrics.py:73-124 (transcript_metrics / repeated_runs)
 *   Brain/Autopilot/autopilot.py:3148-3212 (_v430_fingerprint / _v430_precompute)
 *   static/autopilot_insights.js:260-300,463-470 (pacing / sharedVocabulary / pacingSparkline)
 * No DOM at import time, no IPC, no network. All text is treated as untrusted.
 */
(function () {
    'use strict';

    var TI = window.TranscriptIntelligence || (window.TranscriptIntelligence = {});

    function str(v) { return v === null || v === undefined ? '' : String(v); }
    function num(v, d) { var n = Number(v); return isFinite(n) ? n : (d === undefined ? 0 : d); }
    function rnd(v, places) { var p = Math.pow(10, places || 0); return Math.round(num(v) * p) / p; }
    function mean(list) {
        var a = arr(list).filter(function (v) { return isFinite(Number(v)); });
        if (!a.length) return 0;
        var s = 0;
        a.forEach(function (v) { s += Number(v); });
        return s / a.length;
    }
    function median(list) {
        var a = arr(list).map(function (v) { return num(v); }).sort(function (x, y) { return x - y; });
        if (!a.length) return 0;
        var m = Math.floor(a.length / 2);
        return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
    }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    function words(text) { return str(text).trim().split(/\s+/).filter(Boolean); }
    function clean(text) { return str(text).replace(/\s+/g, ' ').trim().slice(0, 24000); }

    function stateOf(t) {
        var s = str(obj(t).status).toLowerCase().replace(/[_\s]+/g, '-');
        if (s === 'ready' || s === 'complete' || s === 'ok') return 'ready';
        if (s === 'derived') return 'derived';
        if (s === 'rate-limited' || s === 'ratelimited') return 'rate-limited';
        if (s === 'unavailable') return 'unavailable';
        return s || 'unavailable';
    }
    function videoIdOf(t) {
        return str(obj(t).videoId || obj(t).video_id || obj(t).id || '').replace(/^tr-/, '');
    }

    /* Lower-cased 6-grams that occur more than once. Bounded to 8 entries. */
    function repeatedRuns(text, n) {
        var size = Math.max(2, num(n, 6));
        var ws = str(text).toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').split(/\s+/).filter(Boolean);
        var seen = {}, out = [];
        for (var i = 0; i + size <= ws.length; i++) {
            var key = ws.slice(i, i + size).join(' ');
            if (seen[key]) { if (out.indexOf(key) < 0) out.push(key); }
            else seen[key] = 1;
            if (out.length >= 8) break;
        }
        return out.slice(0, 8);
    }

    /* Exact transcript profile from insight_metrics.py:73-111. */
    TI.metrics = function (transcript, opts) {
        var o = obj(opts);
        var t = obj(transcript);
        var status = stateOf(t);
        var text = clean(t.text);
        var duration = num(o.durationSeconds, 0) > 0 ? num(o.durationSeconds, 0) : 0;
        var blank = {
            wordCount: 0, wpm: 0, wpmDelta: 0, hook: '', hookOk: false, sentences: 0,
            avgSentence: 0, longestSentence: 0, questionsPer1000: 0, fillers: 0,
            openLoops: 0, pacingThirds: [0, 0, 0], repeatedRuns: [],
            preview: str(t.error || 'Transcript unavailable').slice(0, 400), chars: 0, status: status
        };
        if (status !== 'ready' || !text) {
            blank.source = str(t.source || 'yt-dlp (failed)');
            return blank;
        }

        var wc = words(text).length;
        var sentences = (text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [])
            .map(function (s) { return str(s).trim(); }).filter(Boolean);
        var lengths = sentences.map(function (s) { return words(s).length; })
            .filter(function (n) { return n > 0; }).slice(0, 5000);
        var thirds = [[], [], []];
        lengths.forEach(function (n, i) {
            thirds[Math.min(2, Math.floor(i / Math.max(1, lengths.length) * 3))].push(n);
        });
        var wpm = duration > 0 ? rnd(wc / (duration / 60), 1) : 0;
        var target = num(o.benchmarkWpm, 0);
        var firstChars = Math.max(120, Math.floor(text.length * (30 / Math.max(60, duration || 600))));
        var hook = text.slice(0, Math.min(400, firstChars)) || text.slice(0, 400);
        var questions = (text.match(/\?/g) || []).length;
        var fillers = (text.match(/\b(um|uh|you know|basically|actually|sort of|kind of)\b/gi) || []).length;
        var openLoops = (text.match(/\b(but first|stay tuned|coming up|in a moment|wait until|here's the thing|the secret is)\b/gi) || []).length;
        var hookOk = /^\s*(how|why|what|when|who|imagine|stop|never|secret|here's|did you know)\b/i.test(hook) ||
            hook.slice(0, 120).indexOf('?') >= 0 || words(hook).length > 18;

        return {
            wordCount: wc,
            wpm: wpm,
            wpmDelta: target ? rnd(wpm - target, 1) : 0,
            source: str(t.source || 'yt-dlp subtitles'),
            hook: hook,
            hookOk: !!hookOk,
            sentences: lengths.length,
            avgSentence: rnd(mean(lengths), 1),
            longestSentence: lengths.length ? Math.max.apply(null, lengths) : 0,
            questionsPer1000: wc ? rnd(questions / wc * 1000, 1) : 0,
            fillers: fillers,
            openLoops: openLoops,
            pacingThirds: thirds.map(function (x) { return rnd(mean(x), 1); }),
            repeatedRuns: repeatedRuns(text, 6),
            preview: text.slice(0, 400),
            chars: text.length,
            status: status
        };
    };

    /* _v430_precompute, transcripts half (autopilot.py:3185-3212). */
    TI.summary = function (transcripts, videos, insights) {
        var list = arr(transcripts).filter(function (t) { return t && typeof t === 'object'; });
        var vmap = {};
        arr(videos).forEach(function (v) {
            var vv = obj(v);
            var k = str(vv.id || vv.video_id || '');
            if (k) vmap[k] = vv;
        });
        var speech = obj(obj(insights).transcript_patterns);
        var target = num(speech.average_words_per_minute, 0);
        var readyWpm = [], hooks = [], ready = 0;
        var byVideo = {};
        list.forEach(function (t) {
            var id = videoIdOf(t);
            var m = TI.metrics(t, {
                durationSeconds: vmap[id] ? (vmap[id].durationSeconds || vmap[id].duration_seconds) : 0,
                benchmarkWpm: target
            });
            // Both the raw YouTube id and the local `tr-` entry id must resolve:
            // cards carry the entry id while research videos use the raw id.
            byVideo[id] = m;
            byVideo[str(obj(t).id)] = m;
            byVideo[str(obj(t).videoId || obj(t).video_id)] = m;
            if (m.status === 'ready' && m.wordCount) {
                ready++;
                readyWpm.push(m.wpm);
                if (m.hookOk) hooks.push(words(m.hook).slice(0, 3).join(' ').toLowerCase());
            }
        });
        return {
            ready: ready,
            total: list.length,
            coverage: Math.round(ready / Math.max(1, arr(videos).length) * 100),
            medianWpm: rnd(median(readyWpm), 1),
            targetWpm: rnd(target, 1),
            wordsTarget: num(obj(insights).word_target, 0),
            hooksOk: hooks.length,
            hookDiversity: hooks.filter(function (h, i) { return !!h && hooks.indexOf(h) === i; }).length,
            measured: num(speech.transcripts_measured, 0) || ready,
            metricsByVideo: byVideo
        };
    };

    /* static/autopilot_insights.js sharedVocabulary + repeated 8-word runs. */
    TI.compare = function (a, b, opts) {
        var o = obj(opts);
        function bag(s) {
            var out = {};
            str(s).toLowerCase().replace(/[^a-z0-9'\s]/g, ' ').split(/\s+/).forEach(function (w) {
                if (w.length > 3) out[w] = 1;
            });
            return out;
        }
        var A = bag(obj(a).text), B = bag(obj(b).text);
        var ka = Object.keys(A), hit = 0;
        ka.forEach(function (k) { if (B[k]) hit++; });
        var wa = words(obj(a).text), wb = words(obj(b).text);
        var da = num(o.durationA, 0) > 0 ? num(o.durationA, 0) : 0;
        var db = num(o.durationB, 0) > 0 ? num(o.durationB, 0) : 0;
        var wpmA = da ? rnd(wa.length / (da / 60), 1) : 0;
        var wpmB = db ? rnd(wb.length / (db / 60), 1) : 0;
        // Reference apV43CompareHtml: repeated 8-word runs are counted on the
        // combined text, and WPM/words deltas are signed (A minus B).
        var repeated8 = repeatedRuns(str(obj(a).text) + ' ' + str(obj(b).text), 8).length;
        return {
            percent: ka.length ? Math.round(hit / ka.length * 100) : 0,
            // apV43CompareHtml rounds the WPM delta to a whole number.
            wpmDelta: Math.round(wpmA - wpmB),
            wordsDelta: wa.length - wb.length,
            repeated8: repeated8
        };
    };

    TI.pacingSparkline = function (thirds) {
        var xs = arr(thirds).slice(0, 3).map(function (x) { return Math.max(0, num(x)); });
        while (xs.length < 3) xs.push(0);
        var max = Math.max(1, Math.max.apply(null, xs));
        return '<svg viewBox="0 0 120 30" role="img" aria-label="Words per sentence across transcript thirds" style="width:120px;height:30px">' +
            xs.map(function (v, i) {
                var bh = rnd(v / max * 26, 1);
                return '<rect x="' + (i * 40 + 4) + '" y="' + rnd(28 - bh, 1) + '" width="32" height="' + bh +
                    '" rx="2" fill="' + (i === 1 ? '#5aa9ff' : '#3b6c9e') + '"></rect>';
            }).join('') + '</svg>';
    };

    function csvCell(value) {
        var s = str(value);
        return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    TI.reportCsv = function (transcripts, metricsByVideo, videos) {
        var map = obj(metricsByVideo);
        var vmap = {};
        arr(videos).forEach(function (v) {
            var vv = obj(v), k = str(vv.id || vv.video_id || '');
            if (k) vmap[k] = vv;
        });
        var head = ['rank', 'video_id', 'title', 'status', 'source', 'words', 'wpm', 'wpm_delta',
            'sentences', 'avg_sentence', 'longest_sentence', 'questions_per_1000', 'fillers',
            'open_loops', 'hook_ok', 'views', 'duration_seconds'];
        var lines = [head.join(',')];
        arr(transcripts).forEach(function (t, i) {
            var tt = obj(t), id = videoIdOf(t), v = vmap[id] || {};
            var m = map[id] || TI.metrics(t, { durationSeconds: v.duration_seconds || v.durationSeconds });
            lines.push([
                i + 1, id, tt.title, m.status, m.source, m.wordCount, m.wpm, m.wpmDelta,
                m.sentences, m.avgSentence, m.longestSentence, m.questionsPer1000, m.fillers,
                m.openLoops, m.hookOk ? 'yes' : 'no', v.view_count || v.views || '',
                v.duration_seconds || v.durationSeconds || ''
            ].map(csvCell).join(','));
        });
        return lines.join('\r\n');
    };

    TI.bundle = function (transcripts) {
        var sep = '======================================================================';
        return arr(transcripts).map(function (t, i) {
            var tt = obj(t);
            return sep + '\n#' + (i + 1) + ' ' + str(tt.title) +
                '\nsource: ' + str(tt.source || '') +
                '\nstatus: ' + str(tt.status || '') +
                '\n\n' + str(tt.text || tt.error || '');
        }).join('\n\n');
    };

    /* Highlight on plain text first, so already-escaped entities are untouched. */
    TI.highlight = function (plainText, query) {
        var q = str(query).trim();
        function esc(v) {
            return str(v).replace(/[&<>"']/g, function (c) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c];
            });
        }
        var text = str(plainText);
        if (q.length < 2) return esc(text);
        var lower = text.toLowerCase(), needle = q.toLowerCase(), out = '', at = 0, hit;
        while ((hit = lower.indexOf(needle, at)) >= 0 && out.length < 40000) {
            out += esc(text.slice(at, hit)) + '<mark>' + esc(text.slice(hit, hit + needle.length)) + '</mark>';
            at = hit + needle.length;
        }
        return out + esc(text.slice(at));
    };

    TI.transcriptRows = function (transcripts, opts) {
        var o = obj(opts);
        var vmap = {};
        arr(o.videos).forEach(function (v) {
            var vv = obj(v), k = str(vv.id || vv.video_id || '');
            if (k) vmap[k] = vv;
        });
        var map = obj(o.metricsByVideo);
        var selected = {};
        arr(o.selectedIds).forEach(function (id) { selected[str(id)] = true; });
        var query = str(o.query).trim().toLowerCase();
        var filter = str(o.filter || 'all');
        var rows = arr(transcripts).map(function (t, i) {
            var tt = obj(t), id = str(tt.id || tt.videoId || tt.video_id || '');
            var vid = videoIdOf(t), v = vmap[vid] || {};
            var m = map[vid] || map[id] || TI.metrics(t, {
                durationSeconds: v.duration_seconds || v.durationSeconds,
                benchmarkWpm: num(o.benchmarkWpm, 0)
            });
            return {
                id: id, videoId: vid, title: str(tt.title || 'Untitled'), text: str(tt.text),
                status: m.status, source: str(tt.source || m.source || ''), error: str(tt.error),
                views: num(v.view_count || v.views, 0),
                durationSeconds: num(v.duration_seconds || v.durationSeconds, 0),
                rank: i + 1, words: m.wordCount, wpm: m.wpm, metrics: m,
                selected: !!(selected[id] || selected[vid])
            };
        }).filter(function (r) {
            if (query && r.title.toLowerCase().indexOf(query) < 0 && r.text.toLowerCase().indexOf(query) < 0) return false;
            if (filter === 'all') return true;
            if (filter === 'selected') return r.selected;
            return r.status === filter;
        });
        var key = function (r) {
            if (o.sort === 'words') return -r.words;
            if (o.sort === 'wpm') return -r.wpm;
            if (o.sort === 'views') return -r.views;
            return r.rank;
        };
        rows.sort(function (a, b) { var x = key(a), y = key(b); return x < y ? -1 : (x > y ? 1 : 0); });
        return rows.slice(0, 500);
    };

    TI.stateOf = stateOf;
    TI.videoIdOf = videoIdOf;
}());
