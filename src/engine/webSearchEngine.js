/**
 * VidPulse AI Desktop - Universal Web Image Search Engine
 * 
 * Provides real-time, highly relevant open-web image search natively on the user's PC:
 * 1. DuckDuckGo Image Search (#1 Priority - ultra-fast, real-time web imagery)
 * 2. Bing Async Search (#2 Priority - deep commercial & editorial web imagery)
 * 
 * Includes universal anti-junk filtering (blocks watermarked stock, charts, diagrams,
 * anatomy bones, coloring pages, e-commerce listings) and semantic keyword relevance ranking.
 */

const { spawn } = require('child_process');
const https = require('https');
const http = require('http');
const path = require('path');
const fs = require('fs');

const JUNK_DOMAINS = [
    'disneyfoodblog.com',
    'gunfacts.info',
    'earthslab.com',
    'm.media-amazon.com',
    'images-amazon.com',
    'amazon.com',
    'cdn.shopify.com',
    'myshopify.com',
    'bigcommerce.com',
    'etsy.com',
    'aliexpress.com',
    'ebay.com',
    'walmart.com',
    'walmartimages.com',
    'coloringbook.com',
    'coloringpage',
    'coloring-page',
    'teepublic.com',
    'redbubble.com',
    'medicalartlibrary.com',
    'footcare.com',
    'orthopaedics'
];

const WATERMARKS = [
    'shutterstock', 'gettyimages', 'istockphoto', 'vecteezy', 'alamy',
    'adobestock', 'stock.adobe', 'dreamstime', 'depositphotos', '123rf',
    'pond5', 'bigstockphoto', 'canstockphoto', 'freepik.com/premium',
    'elements.envato'
];

// Web searches running at once across the whole app (Bing/DuckDuckGo rate-limit a PC that asks too fast)
const MAX_PARALLEL_SEARCHES = 2;

const JUNK_PATTERNS =/\b(coloring\s*book|coloring\s*page|clipart|vector\s*icon|stock\s*vector|t-shirt|hoodie|buy\s*online|add\s*to\s*cart|free\s*shipping|infographic|diagram|anatomy|metatarsal|phalanx|skeletal|bone\s*structure|fracture|bar\s*chart|pie\s*chart|flow\s*chart|locator-map|world-map|country-map)\b/i;

class WebSearchEngine {
    /**
     * Clean and normalize a search query
     */
    static cleanQuery(rawQuery, topic = '') {
        let q = String(rawQuery || '').trim();
        if (!q && topic) q = String(topic).trim();

        // Strip leading question/filler prefixes
        q = q.replace(/^(how\s+to|how|why|what\s+happens\s+when|what\s+is|the\s+story\s+of|the\s+history\s+of|the\s+truth\s+about|the\s+rise\s+and\s+fall\s+of|inside|top\s+\d+|who\s+was|who\s+is|can|is|are|the|a|an)\s+/i, '');
        // Strip trailing filler phrases
        q = q.replace(/\s+(in\s+the\s+world|in\s+history|ever|explained|revealed|full\s+documentary|documentary|overview|analysis|breakdown|review)$/i, '');

        // Deduplicate repeated consecutive words (e.g. "GTA GTA Luxury Yacht" -> "GTA Luxury Yacht")
        const words = q.split(/\s+/).filter(Boolean);
        const deduped = [];
        for (let i = 0; i < words.length; i++) {
            if (i === 0 || words[i].toLowerCase() !== words[i - 1].toLowerCase()) {
                deduped.push(words[i]);
            }
        }
        return deduped.join(' ').trim();
    }

    /**
     * Universal subject anchor derivation for any query
     */
    static anchorQuery(query, topic = '') {
        const cleanQ = WebSearchEngine.cleanQuery(query, topic);
        if (!topic) return cleanQ;

        const cleanTopic = WebSearchEngine.cleanQuery(topic);
        const topicWords = cleanTopic.toLowerCase().split(/\s+/).filter(w => w.length >= 3);
        const qLower = cleanQ.toLowerCase();

        const hasOverlap = topicWords.some(tw => qLower.includes(tw));
        if (!hasOverlap && cleanTopic) {
            // Prepend main topic anchor word(s)
            const anchor = topicWords.slice(0, 2).join(' ');
            return `${anchor} ${cleanQ}`.trim();
        }
        return cleanQ;
    }

    /**
     * Check if a candidate image URL or title is junk/spam/unrelated
     */
    static isJunk(url, title = '', domain = '') {
        const full = `${url} ${title} ${domain}`.toLowerCase();

        for (const d of JUNK_DOMAINS) {
            if (full.includes(d)) return true;
        }

        for (const wm of WATERMARKS) {
            if (full.includes(wm)) return true;
        }

        if (JUNK_PATTERNS.test(full)) return true;

        // Skip svg or icons
        if (/\.svg($|\?)/i.test(url) || url.startsWith('data:image/svg')) return true;

        return false;
    }

    /**
     * DuckDuckGo Native Image Search via Pure Node.js HTTPS (zero Python / zero external CLI)
     */
    static async searchDuckDuckGo(query, limit = 35) {
        return new Promise((resolve) => {
            const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

            // Step 1: Fetch HTML to retrieve the vqd token
            const vqdUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}&t=h_&iar=images&iax=images&ia=images`;
            const vqdReq = https.get(vqdUrl, {
                headers: {
                    'User-Agent': ua,
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.9'
                },
                timeout: 7000
            }, (res) => {
                let html = '';
                res.on('data', chunk => html += chunk);
                res.on('end', () => {
                    const match = html.match(/vqd=['"]?([0-9-]+)['"]?/) ||
                                  html.match(/vqd=([0-9-]+)/) ||
                                  html.match(/data-vqd="([^"]+)"/) ||
                                  html.match(/"vqd":\s*"([^"]+)"/);
                    const vqd = match ? match[1] : null;
                    if (!vqd) {
                        if ((res.statusCode || 0) >= 400 || WebSearchEngine.looksLikeCaptcha(html)) {
                            WebSearchEngine.stats.blocked++;
                            console.warn(`[WebSearchEngine] DuckDuckGo image search looks blocked (HTTP ${res.statusCode}) for "${query}"`);
                        }
                        return resolve([]);
                    }

                    // Step 2: Fetch image search JSON results using vqd token
                    const apiUrl = `https://duckduckgo.com/i.js?l=wt-wt&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(vqd)}&f=,,,&p=1`;
                    const apiReq = https.get(apiUrl, {
                        headers: {
                            'User-Agent': ua,
                            'Accept': 'application/json, text/javascript, */*; q=0.01',
                            'Referer': 'https://duckduckgo.com/',
                            'Accept-Language': 'en-US,en;q=0.9'
                        },
                        timeout: 9000
                    }, (apiRes) => {
                        let jsonStr = '';
                        apiRes.on('data', chunk => jsonStr += chunk);
                        apiRes.on('end', () => {
                            try {
                                const parsed = JSON.parse(jsonStr);
                                if (parsed && Array.isArray(parsed.results)) {
                                    const items = parsed.results
                                        .filter(r => r.image && !WebSearchEngine.isJunk(r.image, r.title, r.url))
                                        .slice(0, limit)
                                        .map(r => ({
                                            url: r.image,
                                            thumb: r.thumbnail || r.image,
                                            type: 'image',
                                            width: r.width || 0,
                                            height: r.height || 0,
                                            title: r.title || '',
                                            domain: r.url || '',
                                            provider: 'DuckDuckGo'
                                        }));
                                    return resolve(items);
                                }
                            } catch (_) {}
                            resolve([]);
                        });
                    });

                    apiReq.on('error', () => resolve([]));
                    apiReq.on('timeout', () => {
                        apiReq.destroy();
                        resolve([]);
                    });
                });
            });

            vqdReq.on('error', () => resolve([]));
            vqdReq.on('timeout', () => {
                vqdReq.destroy();
                resolve([]);
            });
        });
    }

    /**
     * Priority 2: Bing Async Image Search via Node HTTP
     */
    /**
     * Bing with a status/captcha check: a blocked answer (429, 403, 5xx, redirect, captcha page) is tried
     * again after a pause instead of silently counting as "no pictures"
     */
    static async searchBing(query, limit = 35) {
        const delays = [1500, 4000];
        for (let attempt = 0; ; attempt++) {
            const { items, blocked } = await WebSearchEngine.searchBingOnce(query, limit);
            if (!blocked || items.length) return items;
            if (attempt >= delays.length) {
                WebSearchEngine.stats.blocked++;
                console.warn(`[WebSearchEngine] Bing image search looks blocked (${blocked}) for "${query}"`);
                return items;
            }
            await new Promise(r => setTimeout(r, delays[attempt] + Math.random() * 1000));
        }
    }

    /** One Bing request: { items, blocked: false | 'reason' } */
    static searchBingOnce(query, limit = 35) {
        return new Promise((resolve) => {
            const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
            const url = `https://www.bing.com/images/async?q=${encodeURIComponent(query)}&mmasync=1`;

            const req = https.get(url, {
                headers: {
                    'User-Agent': ua,
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.9'
                },
                timeout: 10000
            }, (res) => {
                const status = res.statusCode || 0;
                let html = '';
                res.on('data', chunk => html += chunk);
                res.on('error', () => resolve({ items: [], blocked: 'connection error' }));
                res.on('end', () => {
                    const results = [];
                    const regex = /m="({[^"]+})"/g;
                    let match;
                    while ((match = regex.exec(html)) !== null && results.length < limit) {
                        try {
                            const raw = match[1].replace(/&quot;/g, '"');
                            const data = JSON.parse(raw);
                            if (data.murl && !WebSearchEngine.isJunk(data.murl, data.t, data.desc)) {
                                results.push({
                                    url: data.murl,
                                    thumb: data.turl || data.murl,
                                    type: 'image',
                                    width: data.mw || 0,
                                    height: data.mh || 0,
                                    title: data.t || '',
                                    domain: data.desc || '',
                                    provider: 'Bing'
                                });
                            }
                        } catch (_) {}
                    }
                    let blocked = false;
                    if (!results.length) {
                        if (status === 429 || status === 403 || status >= 500) blocked = `HTTP ${status}`;
                        else if (status >= 300 && status < 400) blocked = `redirect ${status}`;
                        else if (WebSearchEngine.looksLikeCaptcha(html)) blocked = 'captcha page';
                    }
                    resolve({ items: results, blocked });
                });
            });

            req.on('error', (err) => {
                console.warn(`[WebSearchEngine] Bing search error: ${err.message}`);
                resolve({ items: [], blocked: false });
            });
            req.on('timeout', () => {
                req.destroy();
                resolve({ items: [], blocked: 'timeout' });
            });
        });
    }

    /** An HTML page that asks to prove you are human instead of giving results */
    static looksLikeCaptcha(html) {
        return /captcha|are you a robot|unusual traffic|verify you are a human|challenge-form|cf-challenge|anomaly-modal/i.test(String(html || '').slice(0, 200000));
    }

    /** At most MAX_PARALLEL_SEARCHES web searches run at once (more gets the PC rate-limited) */
    static async withSearchSlot(fn) {
        const S = WebSearchEngine;
        if (S.activeSearches >= MAX_PARALLEL_SEARCHES) {
            // The slot is handed over by the search that finishes (the count stays the same)
            await new Promise(resolve => S.searchQueue.push(resolve));
        } else {
            S.activeSearches++;
        }
        try {
            return await fn();
        } finally {
            const nextWaiter = S.searchQueue.shift();
            if (nextWaiter) nextWaiter();
            else S.activeSearches--;
        }
    }

    /**
     * Rank candidates by keyword relevance and target aspect ratio
     */
    static rankCandidates(candidates, query, aspectRatio = '16:9') {
        if (!candidates.length) return [];

        const targetRatio = aspectRatio === '9:16' ? (9 / 16) : (aspectRatio === '1:1' ? 1.0 : (16 / 9));
        const queryWords = query.toLowerCase().split(/\s+/).filter(w => w.length >= 3 && !['the', 'and', 'for', 'with', 'from', 'into', 'night', 'photo', 'image', 'video'].includes(w));

        const scored = candidates.map(c => {
            const titleAndUrl = `${c.title} ${c.url} ${c.domain}`.toLowerCase();
            let matches = 0;
            for (const qw of queryWords) {
                if (titleAndUrl.includes(qw)) matches++;
            }

            // Aspect ratio score
            let ratioScore = 1.0;
            if (c.width > 0 && c.height > 0) {
                const ratio = c.width / c.height;
                ratioScore = Math.abs(Math.log(ratio / targetRatio));
            }

            // Keyword match is primary; zero match gets heavily penalized
            let finalScore = ratioScore * 0.4;
            if (matches > 0) {
                finalScore -= Math.min(5.0, matches * 2.0);
            } else if (queryWords.length > 0) {
                finalScore += 10.0; // Huge penalty for zero keyword matches!
            }

            return { item: c, score: finalScore, matches };
        });

        // Filter out candidates with zero keyword matches if any candidate has matches
        const hasMatchingCandidates = scored.some(s => s.matches > 0);
        const filtered = hasMatchingCandidates ? scored.filter(s => s.matches > 0) : scored;

        filtered.sort((a, b) => a.score - b.score);
        return filtered.map(s => s.item);
    }

    /**
     * Primary entry point: search the web for images
     * @param {string} rawQuery
     * @param {{ aspectRatio?: string, page?: number, limit?: number, topic?: string }} opts
     */
    static async searchWeb(rawQuery, opts = {}) {
        return WebSearchEngine.withSearchSlot(() => WebSearchEngine.searchWebNow(rawQuery, opts));
    }

    static async searchWebNow(rawQuery, opts = {}) {
        const { aspectRatio = '16:9', limit = 35, topic = '' } = opts;
        const query = WebSearchEngine.anchorQuery(rawQuery, topic);
        if (!query) return [];

        console.log(`[WebSearchEngine] Searching web images for: "${query}" (aspect ratio: ${aspectRatio})`);

        // Priority 1: 100% Native Pure Node.js Bing Image Search (Fast, zero dependencies, zero Python requirement)
        let results = await WebSearchEngine.searchBing(query, limit);
        console.log(`[WebSearchEngine] Native Bing search returned ${results.length} valid images`);

        // Priority 2: DuckDuckGo supplement (Pure Node.js, zero Python)
        if (results.length < limit) {
            const ddgResults = await WebSearchEngine.searchDuckDuckGo(query, limit).catch(() => []);
            const seenUrls = new Set(results.map(r => r.url));
            for (const d of ddgResults) {
                if (!seenUrls.has(d.url)) {
                    seenUrls.add(d.url);
                    results.push(d);
                }
            }
        }

        // Rank and return
        const ranked = WebSearchEngine.rankCandidates(results, query, aspectRatio);
        return ranked.slice(0, limit);
    }

    /**
     * Batch search for local pipeline storyboard scenes
     */
    static async searchForScenes(scenes, opts = {}) {
        const { topic = '', aspectRatio = '16:9' } = opts;
        const results = [];

        // Searches are also capped app-wide (withSearchSlot)
        const CONCURRENCY = 2;
        let index = 0;

        const worker = async () => {
            while (index < scenes.length) {
                const s = scenes[index++];
                let query = '';
                if (Array.isArray(s.search_terms) && s.search_terms[0]) {
                    query = s.search_terms[0];
                } else {
                    const narration = String(s.narration || s.text || '').replace(/\s+/g, ' ').trim();
                    const words = narration.split(' ').slice(0, 10).join(' ');
                    query = words;
                }

                try {
                    let items = await WebSearchEngine.searchWeb(query, { topic, aspectRatio, limit: 10 });
                    // Nothing found: a generic query from the planner's (English) picture prompt
                    const backupQuery = items.length ? '' : WebSearchEngine.promptQuery(s.image_prompt);
                    if (backupQuery && backupQuery.toLowerCase() !== String(query).toLowerCase()) {
                        items = await WebSearchEngine.searchWeb(backupQuery, { aspectRatio, limit: 10 }).catch(() => []);
                        if (items.length) console.warn(`[WebSearchEngine] Scene ${s.scene_number}: no pictures for "${query}", used "${backupQuery}"`);
                    }
                    if (items.length > 0) {
                        results.push({
                            scene_number: s.scene_number,
                            url: items[0].url,
                            type: 'image',
                            alternate_urls: items.slice(1, 5).map(i => i.url),
                            search_terms: [query]
                        });
                    } else {
                        results.push({
                            scene_number: s.scene_number,
                            url: null,
                            type: 'image',
                            alternate_urls: [],
                            search_terms: [query]
                        });
                    }
                } catch (err) {
                    console.warn(`[WebSearchEngine] Scene ${s.scene_number} search failed: ${err.message}`);
                    results.push({
                        scene_number: s.scene_number,
                        url: null,
                        type: 'image',
                        alternate_urls: [],
                        search_terms: [query]
                    });
                }
            }
        };

        const workers = Array.from({ length: Math.min(CONCURRENCY, scenes.length) }, worker);
        await Promise.all(workers);

        return results;
    }

    /** A short stock-style query from an AI picture prompt: its first clause, camera/quality words removed */
    static promptQuery(prompt) {
        const first = String(prompt || '').replace(/\s+/g, ' ').trim().split(/[,.;:()]/)[0] || '';
        const skip = /^(a|an|the|of|with|in|on|at|and|shot|photo|photograph|image|picture|cinematic|wide|close-up|closeup|aerial|view|scene|showing|depicting|detailed|ultra|highly|hyper|realistic|photorealistic|\d+mm|8k|4k|anamorphic|lens|angle|low|high)$/i;
        return first.split(' ').filter(w => w && !skip.test(w)).slice(0, 5).join(' ').trim();
    }
}

WebSearchEngine.stats = { blocked: 0 };
WebSearchEngine.activeSearches = 0;
WebSearchEngine.searchQueue = [];

module.exports = WebSearchEngine;
