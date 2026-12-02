/*!
 * ap-research-insights.js — ROUND 59 research-only insight engine
 *
 * Copied from the reference Control Room's autopilot_insights.js. Pure,
 * dependency-free, deterministic: no DOM, no network, no CDN, no transcript
 * or settings logic. Exposed as window.AP2.researchInsights and via CommonJS.
 *
 * Rules:
 *   - never throw on missing / hostile input (research data is user data)
 *   - every number is finite (no NaN / Infinity ever reaches the UI)
 *   - a "best slot" with fewer than 2 samples is never called best
 *   - inline SVG only, with a light-theme-safe palette
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) {
    root.AP2 = root.AP2 || {};
    root.AP2.researchInsights = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  var DAY_INDEX = {};
  DAYS.forEach(function (d, i) {
    DAY_INDEX[d.toLowerCase()] = i;
    DAY_INDEX[d.slice(0, 3).toLowerCase()] = i;
  });

  function num(v, fallback) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, num(v))); }
  /* Our saved research uses camelCase; the reference used snake_case. Read
   * either form without double-counting or inventing a missing metric. */
  function pick(obj, names) {
    if (!obj || typeof obj !== 'object') return undefined;
    for (var i = 0; i < names.length; i++) {
      var key = names[i];
      if (obj[key] !== undefined && obj[key] !== null) return obj[key];
    }
    return undefined;
  }
  function viewsOf(v) { return pick(v, ['view_count', 'views', 'viewCount']); }
  function likesOf(v) { return pick(v, ['like_count', 'likeCount']); }
  function commentsOf(v) { return pick(v, ['comment_count', 'commentCount']); }
  function publishedOf(v) { return pick(v, ['published_at', 'publishedAt']); }
  function durationOf(v) { return pick(v, ['duration_seconds', 'durationSeconds']); }
  function mean(xs) {
    if (!xs || !xs.length) return 0;
    var s = 0;
    for (var i = 0; i < xs.length; i++) s += num(xs[i]);
    return s / xs.length;
  }
  function median(xs) {
    if (!xs || !xs.length) return 0;
    var a = xs.slice().map(function (x) { return num(x); }).sort(function (x, y) { return x - y; });
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function percentile(xs, p) {
    if (!xs || !xs.length) return 0;
    var a = xs.slice().map(function (x) { return num(x); }).sort(function (x, y) { return x - y; });
    var pos = clamp(p, 0, 1) * (a.length - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
    return lo === hi ? a[lo] : a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }
  function round(v, dp) { var f = Math.pow(10, dp === undefined ? 1 : dp); return Math.round(num(v) * f) / f; }
  function words(text) {
    var t = String(text == null ? '' : text).trim();
    return t ? t.split(/\s+/).length : 0;
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* Bayesian shrinkage: one viral upload must not outrank a repeatable slot. */
  function shrunkScore(n, avg, globalAvg, k) {
    n = Math.max(0, num(n)); k = Math.max(0.0001, num(k, 3));
    if (!n) return 0;
    return (n * num(avg) + k * num(globalAvg)) / (n + k);
  }

  function parseHour(time) {
    var m = /^(\d{1,2})\s*:\s*(\d{2})/.exec(String(time == null ? '' : time));
    if (m) return clamp(parseInt(m[1], 10), 0, 23);
    var h = parseInt(time, 10);
    return Number.isFinite(h) ? clamp(h, 0, 23) : null;
  }
  function dayIndex(name) {
    var k = String(name == null ? '' : name).trim().toLowerCase();
    if (DAY_INDEX[k] !== undefined) return DAY_INDEX[k];
    // Numeric 0=Monday .. 6=Sunday, and 1=Sunday .. 7=Saturday tolerance.
    if (/^\d$/.test(k)) { var n = parseInt(k, 10); return n >= 0 && n <= 6 ? n : null; }
    return null;
  }

  /* Join the (already Pakistan-time converted) timetable with video metrics.
   * Returns [7][24] cells. Never re-convert timezones here. */
  function slotMatrix(timetable, videos, opts) {
    opts = opts || {};
    var byId = {}, subscribers = num(opts.subscribers), now = opts.now || Date.now();
    (videos || []).forEach(function (v) { if (v && (v.id || v.video_id)) byId[String(v.id || v.video_id)] = v; });
    var matrix = [];
    for (var d = 0; d < 7; d++) {
      var row = [];
      for (var h = 0; h < 24; h++) {
        row.push({ day: d, hour: h, n: 0, views: [], avgViews: 0, medianViews: 0,
          viewsPerDay: 0, viewsPerSub: 0, engagement: 0, videoIds: [], videos: [],
          outliers: 0, confidence: 'none' });
      }
      matrix.push(row);
    }
    (timetable || []).forEach(function (t) {
      if (!t) return;
      var di = dayIndex(t.weekday), hi = parseHour(t.time);
      if (di === null || hi === null) return;
      var key = String(pick(t, ['video_id', 'videoId', 'id']) || '');
      var v = byId[key] || {};
      var rawViews = viewsOf(v);
      var views = rawViews === undefined ? 0 : num(rawViews);
      var likes = num(likesOf(v)), comments = num(commentsOf(v));
      var vpd = viewsPerDay(v, now);
      var cell = matrix[di][hi];
      cell.n += 1;
      cell.views.push(views);
      cell.videoIds.push(key || String(v.id || ''));
      cell.videos.push({
        id: key || String(v.id || ''), title: String(t.title || v.title || 'Untitled video'),
        views: views, views_per_day: vpd, duration_seconds: num(durationOf(v)),
        published_at: String(publishedOf(v) || t.date || ''),
        date: String(t.date || ''), time: String(t.time || ''),
        thumbnail_url: String(pick(v, ['thumbnail_url', 'thumbnailUrl', 'thumbnail']) || ''),
        url: String(v.url || ''), likes: likes, comments: comments
      });
      cell.viewsPerDay += vpd;
      cell.viewsPerSub += subscribers > 0 ? views / subscribers : 0;
      cell.engagement += views > 0 ? (likes + comments) / views * 100 : 0;
    });
    var allViews = [];
    matrix.forEach(function (row) { row.forEach(function (cell) {
      if (!cell.n) return;
      cell.avgViews = mean(cell.views);
      cell.medianViews = median(cell.views);
      cell.viewsPerDay = round(cell.viewsPerDay / cell.n, 1);
      cell.viewsPerSub = round(cell.viewsPerSub / cell.n, 3);
      cell.engagement = round(cell.engagement / cell.n, 2);
      cell.outliers = cell.views.filter(function (x) { return x > cell.medianViews * 3 && cell.medianViews > 0; }).length;
      cell.confidence = cell.n >= 6 ? 'strong' : cell.n >= 2 ? 'indicative' : 'thin';
      allViews = allViews.concat(cell.views);
    }); });
    var globalMedian = median(allViews);
    matrix.forEach(function (row) { row.forEach(function (cell) {
      cell.shrunkScore = cell.n ? shrunkScore(cell.n, cell.medianViews, globalMedian, 3) : 0;
    }); });
    return { cells: matrix, globalMedian: globalMedian, globalMean: mean(allViews),
      total: (timetable || []).length, days: DAYS };
  }

  function cellValue(cell, metric) {
    switch (metric) {
      case 'avg': return cell.avgViews;
      case 'median': return cell.medianViews;
      case 'perday': return cell.viewsPerDay;
      case 'persub': return cell.viewsPerSub;
      case 'engagement': return cell.engagement;
      case 'shrunk': return cell.shrunkScore || 0;
      default: return cell.n;
    }
  }

  /* Best slot uses a robust median + shrinkage, and refuses thin evidence. */
  function bestSlot(matrix, opts) {
    opts = opts || {};
    var minSamples = opts.minSamples === undefined ? 2 : opts.minSamples;
    var k = opts.k === undefined ? 3 : opts.k;
    var cells = (matrix && matrix.cells) || [];
    var globalMed = num(matrix && matrix.globalMedian);
    var ranked = [];
    cells.forEach(function (row) { row.forEach(function (c) {
      if (!c.n || c.n < minSamples) return;
      var robust = c.medianViews;
      ranked.push({ day: c.day, hour: c.hour, n: c.n, medianViews: robust,
        avgViews: c.avgViews, score: shrunkScore(c.n, robust, globalMed, k),
        confidence: c.confidence, outliers: c.outliers, videos: c.videos,
        wins: c.views.filter(function (v) { return v >= globalMed && globalMed > 0; }).length });
    }); });
    ranked.sort(function (a, b) { return b.score - a.score || b.n - a.n || a.day - b.day || a.hour - b.hour; });
    if (!ranked.length) {
      return { ok: false, reason: 'Not enough evidence yet', needed: minSamples,
        label: 'Not enough evidence yet — no slot has ' + minSamples + '+ uploads.' };
    }
    var best = ranked[0];
    return {
      ok: true, best: best, runnerUp: ranked[1] || null, ranked: ranked.slice(0, 12),
      confidence: best.confidence,
      label: DAYS[best.day] + ' ' + String(best.hour).padStart(2, '0') + ':00–' +
        String((best.hour + 1) % 24).padStart(2, '0') + ':00',
      why: best.wins + ' of ' + best.n + ' uploads here met or beat the channel median (' +
        Math.round(globalMed).toLocaleString() + ' views). ' +
        (best.outliers ? best.outliers + ' outlier(s) excluded from the robust median.' :
          'Not carried by a single outlier.')
    };
  }

  function gapStats(gaps, opts) {
    opts = opts || {};
    var xs = (gaps || []).map(function (g) { return num(g); }).filter(function (g) { return g > 0; });
    var med = median(xs), histogram = [
      { label: '0–12h', n: 0 }, { label: '12–24h', n: 0 }, { label: '1–2d', n: 0 },
      { label: '2–4d', n: 0 }, { label: '1–2w', n: 0 }, { label: '2w+', n: 0 }
    ];
    xs.forEach(function (g) {
      var i = g <= 12 ? 0 : g <= 24 ? 1 : g <= 48 ? 2 : g <= 96 ? 3 : g <= 336 ? 4 : 5;
      histogram[i].n += 1;
    });
    var hiatuses = xs.filter(function (g) { return med > 0 && g > med * 2.5; });
    var perWeek = med > 0 ? 168 / med : 0;
    return {
      count: xs.length, mean: round(mean(xs)), median: round(med),
      p10: round(percentile(xs, 0.1)), p90: round(percentile(xs, 0.9)),
      shortest: xs.length ? round(Math.min.apply(null, xs)) : 0,
      longest: xs.length ? round(Math.max.apply(null, xs)) : 0,
      histogram: histogram, hiatuses: hiatuses.length,
      rhythmLabel: !xs.length ? 'No cadence yet' :
        'about ' + round(perWeek, 1) + ' uploads per week (one every ' + round(med) + ' h)',
      nextSlotISO: xs.length && opts.lastISO ?
        new Date(new Date(opts.lastISO).getTime() + med * 3600000).toISOString() : ''
    };
  }

  function viewsPerDay(video, now) {
    var v = video || {}, rawViews = viewsOf(v), views = rawViews === undefined ? 0 : num(rawViews);
    var published = publishedOf(v);
    if (!views || !published) return 0;
    var t = Date.parse(published);
    if (!Number.isFinite(t)) return 0;
    var days = Math.max(1, ((now || Date.now()) - t) / 86400000);
    return round(views / days, 1);
  }
  function exploding(videos, days, now) {
    days = days || 30; now = now || Date.now();
    return (videos || []).filter(function (v) {
      if (!v || !publishedOf(v)) return false;
      var t = Date.parse(publishedOf(v));
      return Number.isFinite(t) && (now - t) / 86400000 <= days;
    }).map(function (v) {
      var rawViews = viewsOf(v);
      return { id: pick(v, ['id', 'video_id', 'videoId']), title: v.title,
        views: rawViews === undefined ? 0 : num(rawViews),
        views_per_day: viewsPerDay(v, now), published_at: publishedOf(v) };
    }).sort(function (a, b) { return b.views_per_day - a.views_per_day; });
  }
  function lengthBands(videos) {
    var bands = [{ label: 'Shorts ≤3m', n: 0, views: [] }, { label: '3–8m', n: 0, views: [] },
      { label: '8–15m', n: 0, views: [] }, { label: '15m+', n: 0, views: [] }];
    (videos || []).forEach(function (v) {
      var d = num(durationOf(v)) / 60, i = d <= 3 ? 0 : d <= 8 ? 1 : d <= 15 ? 2 : 3;
      var rawViews = viewsOf(v);
      bands[i].n += 1; bands[i].views.push(rawViews === undefined ? 0 : num(rawViews));
    });
    bands.forEach(function (b) { b.avgViews = round(mean(b.views)); });
    return bands;
  }
  function titlePatterns(titles) {
    var rules = [
      ['Number / list', /\b\d+\b/], ['Question', /\?|^(how|why|what|when|who|can|should)\b/i],
      ['How-to', /\b(how to|guide|steps|tips)\b/i], ['Negation', /\b(never|avoid|don't|mistake|wrong)\b/i],
      ['Colon / split', /[:|–—]/], ['Superlative', /\b(best|worst|most|secret|ultimate)\b/i]
    ];
    var list = (titles || []).filter(Boolean);
    return rules.map(function (r) {
      var n = list.filter(function (t) { return r[1].test(String(t)); }).length;
      return { label: r[0], n: n, percent: list.length ? Math.round(n / list.length * 100) : 0 };
    }).sort(function (a, b) { return b.n - a.n; });
  }

  /* RFC-4180 quoting, UTF-8 BOM handled by csvDownload() in the UI. */
  function csvCell(v) {
    var s = v === null || v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csv(rows) {
    return (rows || []).map(function (r) { return (r || []).map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }
  function safeFilename(name) {
    return String(name || 'export').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, '_').slice(0, 80) || 'export';
  }

  /* Light-theme-safe defaults. Callers can override via opts.colors. */
  var LIGHT_PALETTE = {
    grid: '#e5e7eb', empty: '#f3f4f6', text: '#334155', muted: '#64748b',
    accent: '#2563eb', accentSoft: '#93c5fd', track: '#e8eef7', area: 'rgba(37,99,235,.13)'
  };
  function palette(opts) {
    var p = LIGHT_PALETTE, custom = opts && opts.colors;
    if (!custom || typeof custom !== 'object') return p;
    var out = {};
    Object.keys(p).forEach(function (k) { out[k] = custom[k] !== undefined ? custom[k] : p[k]; });
    return out;
  }
  function colour(alpha) { return 'rgba(37,99,235,' + round(clamp(alpha, 0, 1), 3) + ')'; }
  /* Inline SVG heatmap. Every cell carries a keyboard label and a title tooltip. */
  function svgHeatmap(matrix, opts) {
    opts = opts || {};
    var metric = opts.metric || 'count', cells = (matrix && matrix.cells) || [];
    var p = palette(opts);
    var flat = [];
    cells.forEach(function (row) { row.forEach(function (c) { if (c.n) flat.push(cellValue(c, metric)); }); });
    var max = Math.max.apply(null, flat.concat([0])), min = Math.min.apply(null, flat.concat([0]));
    var cw = 26, ch = 22, left = 44, top = 18;
    var s = ['<svg viewBox="0 0 ' + (left + 24 * cw) + ' ' + (top + 7 * ch + 16) + '" role="img" aria-label="Upload slot heatmap" style="width:100%;height:auto;max-width:760px">'];
    for (var h = 0; h < 24; h += 2) s.push('<text x="' + (left + h * cw) + '" y="12" fill="' + p.muted + '" font-size="9">' + String(h).padStart(2, '0') + '</text>');
    for (var d = 0; d < 7; d++) {
      s.push('<text x="2" y="' + (top + d * ch + 15) + '" fill="' + p.text + '" font-size="10">' + DAYS[d].slice(0, 3) + '</text>');
      for (var j = 0; j < 24; j++) {
        var c = cells[d] && cells[d][j]; if (!c) continue;
        var value = c.n ? cellValue(c, metric) : 0;
        var a = max > min && c.n ? 0.10 + 0.80 * ((value - min) / (max - min)) : 0;
        var thin = metric === 'shrunk' && c.n < 2;
        var fill = !c.n ? p.empty : thin ? p.track : colour(a);
        var tip = DAYS[d] + ' ' + String(j).padStart(2, '0') + ':00 · ' + c.n + ' uploads · ' +
          Math.round(c.avgViews).toLocaleString() + ' avg views · ' + c.medianViews.toLocaleString() + ' median';
        s.push('<g data-ap-slot="' + d + '_' + j + '" tabindex="0" role="button" aria-label="' + escapeHtml(tip) + '">' +
          '<title>' + escapeHtml(tip) + '</title>' +
          '<rect x="' + (left + j * cw + 1) + '" y="' + (top + d * ch + 1) + '" width="' + (cw - 2) + '" height="' + (ch - 2) + '" rx="2" fill="' + fill + '" ' +
          (thin ? 'stroke="#b45309" stroke-dasharray="2 2"' : 'stroke="' + p.grid + '"') + '></rect>' +
          (c.n ? '<text x="' + (left + j * cw + cw / 2) + '" y="' + (top + d * ch + 15) + '" text-anchor="middle" fill="' + p.text + '" font-size="9">' + c.n + '</text>' : '') +
          '</g>');
      }
    }
    s.push('</svg>');
    return s.join('');
  }
  function svgBars(rows, opts) {
    opts = opts || {};
    var max = Math.max(1, (rows || []).reduce(function (m, r) { return Math.max(m, num(r.value)); }, 0));
    var p = palette(opts);
    var w = 100, rowH = 26;
    var s = ['<svg viewBox="0 0 480 ' + Math.max(rowH, (rows || []).length * rowH) + '" role="img" aria-label="Ranked slots" style="width:100%;height:auto">'];
    (rows || []).slice(0, opts.limit || 12).forEach(function (r, i) {
      var bw = num(r.value) / max * 300;
      s.push('<text x="2" y="' + (i * rowH + 16) + '" fill="' + p.text + '" font-size="10">' + escapeHtml(r.label) + '</text>');
      s.push('<rect x="120" y="' + (i * rowH + 6) + '" width="300" height="12" rx="3" fill="' + p.track + '"></rect>');
      s.push('<rect x="120" y="' + (i * rowH + 6) + '" width="' + round(bw, 2) + '" height="12" rx="3" fill="' + (r.top ? p.accent : p.accentSoft) + '"></rect>');
      s.push('<text x="426" y="' + (i * rowH + 16) + '" fill="' + p.muted + '" font-size="10">' + escapeHtml(r.note || '') + '</text>');
    });
    s.push('</svg>');
    return s.join('');
  }
  function svgTimeline(points, opts) {
    opts = opts || {};
    var pts = (points || []).map(function (p) { return num(p.value !== undefined ? p.value : p); });
    var max = Math.max(1, Math.max.apply(null, pts.concat([1]))), w = 460, h = 90;
    var p = palette(opts);
    var step = pts.length > 1 ? w / (pts.length - 1) : w;
    var path = pts.map(function (v, i) { return (i ? 'L' : 'M') + round(i * step, 1) + ',' + round(h - v / max * (h - 10), 1); }).join(' ');
    return '<svg viewBox="0 0 ' + w + ' ' + (h + 6) + '" role="img" aria-label="Uploads per week" style="width:100%;height:auto">' +
      '<path d="' + path + ' L' + w + ',' + h + ' L0,' + h + ' Z" fill="' + p.area + '"></path>' +
      '<path d="' + path + '" fill="none" stroke="' + p.accent + '" stroke-width="2"></path></svg>';
  }

  return {
    DAYS: DAYS, num: num, mean: mean, median: median, percentile: percentile, round: round,
    words: words, escapeHtml: escapeHtml, shrunkScore: shrunkScore, slotMatrix: slotMatrix,
    bestSlot: bestSlot, cellValue: cellValue, gapStats: gapStats, viewsPerDay: viewsPerDay,
    exploding: exploding, lengthBands: lengthBands, titlePatterns: titlePatterns,
    csv: csv, csvCell: csvCell, safeFilename: safeFilename,
    svgHeatmap: svgHeatmap, svgBars: svgBars, svgTimeline: svgTimeline,
    palette: palette
  };
});
