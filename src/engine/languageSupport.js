/**
 * VidPulse AI Desktop - Language & Script Support
 * Detects the writing system / language of a script so the voice, speech recognition and captions
 * can follow it (Urdu, Arabic, Persian, Hindi, Bengali, Chinese, Japanese, Korean, Thai, Hebrew,
 * Russian, Greek, ...). Latin-script text keeps today's behaviour everywhere: lang 'en' unless a
 * cheap heuristic is confident, and callers only change things for non-Latin scripts.
 *
 * Pure Node (fs/path only); every helper is defensive and never throws.
 */

const fs = require('fs');
const path = require('path');

const FONT_DIR = path.join(__dirname, '..', 'app', 'assets', 'fonts');
const WINDOWS_FONT_DIR = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');

// ---------------------------------------------------------------------------
// Sentence / clause punctuation for every script
// ---------------------------------------------------------------------------
// . ! ? …  Urdu full stop ۔  Arabic question ؟  Devanagari danda । ॥  CJK 。！？  Arabic semicolon ؛  newline
const SENTENCE_END_CHARS = '.!?\u2026\u06D4\u061F\u0964\u0965\u3002\uFF01\uFF1F\u061B\n';
// , ; :  Arabic comma ،  fullwidth comma ，  ideographic comma 、  fullwidth ；：  em/en dash
const CLAUSE_CHARS = SENTENCE_END_CHARS + ',;:\u060C\uFF0C\u3001\uFF1B\uFF1A\u2013\u2014';
const escapeClass = (s) => s.replace(/[\\\]\[^-]/g, '\\$&').replace(/\n/g, '\\n');
const SENTENCE_END = new RegExp(`[${escapeClass(SENTENCE_END_CHARS)}]`);
const CLAUSE = new RegExp(`[${escapeClass(CLAUSE_CHARS)}]`);
// Text whose last visible character ends a sentence (closing quotes/brackets allowed after it)
const ENDS_SENTENCE = new RegExp(`[${escapeClass(SENTENCE_END_CHARS)}]["'\u201D\u2019\u00BB)\\]\u300D\u300F]*\\s*$`);
const ENDS_CLAUSE = new RegExp(`[${escapeClass(CLAUSE_CHARS)}]["'\u201D\u2019\u00BB)\\]\u300D\u300F]*\\s*$`);

// ---------------------------------------------------------------------------
// Script detection
// ---------------------------------------------------------------------------
// [script name, Unicode script property, default lang]
const SCRIPTS = [
    ['arabic', 'Arabic', 'ar'],
    ['devanagari', 'Devanagari', 'hi'],
    ['bengali', 'Bengali', 'bn'],
    ['gurmukhi', 'Gurmukhi', 'pa'],
    ['gujarati', 'Gujarati', 'gu'],
    ['tamil', 'Tamil', 'ta'],
    ['telugu', 'Telugu', 'te'],
    ['kannada', 'Kannada', 'kn'],
    ['malayalam', 'Malayalam', 'ml'],
    ['sinhala', 'Sinhala', 'si'],
    ['thai', 'Thai', 'th'],
    ['lao', 'Lao', 'lo'],
    ['khmer', 'Khmer', 'km'],
    ['myanmar', 'Myanmar', 'my'],
    ['hebrew', 'Hebrew', 'he'],
    ['thaana', 'Thaana', 'dv'],
    ['syriac', 'Syriac', 'syr'],
    ['georgian', 'Georgian', 'ka'],
    ['armenian', 'Armenian', 'hy'],
    ['ethiopic', 'Ethiopic', 'am'],
    ['hangul', 'Hangul', 'ko'],
    ['hiragana', 'Hiragana', 'ja'],
    ['katakana', 'Katakana', 'ja'],
    ['han', 'Han', 'zh'],
    ['cyrillic', 'Cyrillic', 'ru'],
    ['greek', 'Greek', 'el'],
    ['latin', 'Latin', 'en']
];
let SCRIPT_RES = null;
function scriptRegexes() {
    if (SCRIPT_RES) return SCRIPT_RES;
    SCRIPT_RES = [];
    for (const [name, prop, lang] of SCRIPTS) {
        try { SCRIPT_RES.push([name, new RegExp(`\\p{Script=${prop}}`, 'u'), lang]); } catch (e) { /* old engine */ }
    }
    return SCRIPT_RES;
}

const RTL_SCRIPTS = new Set(['arabic', 'hebrew', 'thaana', 'syriac']);
// Scripts without upper/lower case (uppercase transforms are skipped for them)
const CASED_SCRIPTS = new Set(['latin', 'cyrillic', 'greek', 'armenian', 'georgian']);
// Scripts whose shaping/stacking needs extra care (no aggressive horizontal squeeze, taller bands)
const COMPLEX_SCRIPTS = new Set(['arabic', 'devanagari', 'bengali', 'gurmukhi', 'gujarati', 'tamil', 'telugu', 'kannada',
    'malayalam', 'sinhala', 'thai', 'lao', 'khmer', 'myanmar', 'hebrew', 'thaana', 'syriac', 'ethiopic']);

// Urdu-only letters: ٹ ڈ ڑ ں ھ ہ ے ۓ ۃ
const URDU_MARKS = /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2\u06D3\u06C3]/g;
// Persian (also used by Urdu): پ چ ژ گ ک ی
const PERSIAN_MARKS = /[\u067E\u0686\u0698\u06AF\u06A9\u06CC]/g;
// Arabic-only spellings: ي ك ة ى
const ARABIC_MARKS = /[\u064A\u0643\u0629\u0649]/g;
// Ukrainian / Serbian / Kazakh specific Cyrillic letters
const UKRAINIAN_MARKS = /[\u0456\u0457\u0454\u0491\u0406\u0407\u0404\u0490]/g;
const SERBIAN_MARKS = /[\u0452\u045B\u045F\u0459\u045A\u0458\u0402\u040B\u040F\u0409\u040A\u0408]/g;
const KAZAKH_MARKS = /[\u04D9\u0493\u049B\u04A3\u04E9\u04B1\u04AF\u04BB\u04D8\u0492\u049A\u04A2\u04E8\u04B0\u04AE\u04BA]/g;

const count = (text, re) => (String(text).match(re) || []).length;

// Light Latin-language heuristic: distinctive letters + very common function words
const LATIN_HINTS = [
    ['vi', /[\u01A1\u01B0\u0111\u1EA0-\u1EF9]/gi, null],
    ['tr', /[\u011F\u015F\u0131\u0130]/g, /\b(ve|bir|bu|i\u00E7in|ile|da|de|ne|\u00E7ok|olan)\b/gi],
    ['pl', /[\u0105\u0119\u0142\u0144\u015B\u017A\u017C]/gi, /\b(i|w|nie|si\u0119|na|\u017Ce|jest|do|to|jak)\b/gi],
    ['es', /[\u00F1\u00BF\u00A1]/gi, /\b(el|la|los|las|de|que|y|en|un|una|es|por|con|para|del|se)\b/gi],
    ['pt', /[\u00E3\u00F5]/gi, /\b(o|a|os|as|de|que|e|em|um|uma|\u00E9|n\u00E3o|com|para|do|da)\b/gi],
    ['fr', /[\u0153\u00E6]|\b(c'|l'|d'|qu')/gi, /\b(le|la|les|de|des|et|est|un|une|du|que|pour|dans|pas|vous)\b/gi],
    ['de', /\u00DF/g, /\b(der|die|das|und|ist|nicht|ein|eine|zu|mit|sich|auf|f\u00FCr|ich|sie)\b/gi],
    ['it', null, /\b(il|lo|la|gli|di|che|e|\u00E8|un|una|per|non|con|del|della)\b/gi],
    ['nl', /\bij/gi, /\b(de|het|een|en|van|is|niet|dat|op|te|voor|met|zijn)\b/gi],
    ['id', null, /\b(yang|dan|di|ini|itu|dengan|untuk|tidak|dari|ada|akan|kami)\b/gi],
    ['en', null, /\b(the|and|is|of|to|in|that|it|you|for|with|this|are|was|on)\b/gi]
];
function guessLatinLang(text) {
    try {
        const t = ` ${String(text).toLowerCase()} `;
        const words = (t.match(/\p{L}+/gu) || []).length || 1;
        let best = 'en', bestScore = 0, enScore = 0;
        for (const [lang, marks, stop] of LATIN_HINTS) {
            const m = marks ? count(t, marks) : 0;
            const s = stop ? count(t, stop) : 0;
            const score = m * 3 + s;
            if (lang === 'en') enScore = s;
            if (score > bestScore) { best = lang; bestScore = score; }
        }
        // Only leave English when the evidence is clear (keeps English the default)
        if (best !== 'en' && bestScore >= Math.max(2, words * 0.08) && bestScore > enScore * 1.5) return best;
        return 'en';
    } catch (e) {
        return 'en';
    }
}

const DEFAULT_LOCALE = {
    ur: 'ur-PK', ar: 'ar-SA', fa: 'fa-IR', ps: 'ps-AF', hi: 'hi-IN', mr: 'mr-IN', ne: 'ne-NP', bn: 'bn-BD', pa: 'pa-IN',
    gu: 'gu-IN', ta: 'ta-IN', te: 'te-IN', kn: 'kn-IN', ml: 'ml-IN', si: 'si-LK', th: 'th-TH', lo: 'lo-LA', km: 'km-KH',
    my: 'my-MM', he: 'he-IL', dv: 'dv-MV', syr: 'syr-SY', ka: 'ka-GE', hy: 'hy-AM', am: 'am-ET', ko: 'ko-KR', ja: 'ja-JP',
    zh: 'zh-CN', ru: 'ru-RU', uk: 'uk-UA', sr: 'sr-RS', kk: 'kk-KZ', bg: 'bg-BG', el: 'el-GR', en: 'en-US', es: 'es-ES',
    fr: 'fr-FR', de: 'de-DE', pt: 'pt-BR', it: 'it-IT', tr: 'tr-TR', id: 'id-ID', vi: 'vi-VN', pl: 'pl-PL', nl: 'nl-NL'
};

const LATIN_RESULT = Object.freeze({ script: 'latin', lang: 'en', locale: 'en-US', rtl: false, cased: true, complex: false, latin: true, confidence: 0 });

/**
 * Dominant writing system of a text.
 * @returns {{ script, lang, locale, rtl, cased, complex, latin, confidence }}
 */
function detectScript(text) {
    try {
        const str = String(text || '');
        if (!str.trim()) return { ...LATIN_RESULT };
        const res = scriptRegexes();
        const counts = {};
        let letters = 0;
        // Letters only (marks, digits and punctuation carry no script vote)
        for (const ch of str) {
            if (!/\p{L}/u.test(ch)) continue;
            letters++;
            for (const [name, re] of res) {
                if (re.test(ch)) { counts[name] = (counts[name] || 0) + 1; break; }
            }
        }
        if (!letters) return { ...LATIN_RESULT };

        // Japanese = kana present; kana + kanji count together
        const kana = (counts.hiragana || 0) + (counts.katakana || 0);
        if (kana) {
            counts.japanese = kana + (counts.han || 0);
            delete counts.hiragana; delete counts.katakana; delete counts.han;
        }
        // A Han character carries roughly a word: weight it so a few English words don't outvote Chinese
        const weighted = { ...counts };
        if (weighted.han) weighted.han *= 2;
        if (weighted.japanese) weighted.japanese *= 2;
        if (weighted.hangul) weighted.hangul *= 1.5;

        // Dominant non-Latin script; it wins when it holds a meaningful share of the letters
        // (English words embedded in Urdu/Hindi scripts are common and long in letters)
        let script = 'latin', best = 0;
        for (const [name, n] of Object.entries(weighted)) {
            if (name === 'latin') continue;
            if (n > best) { best = n; script = name; }
        }
        const latinN = weighted.latin || 0;
        const total = Object.values(weighted).reduce((a, b) => a + b, 0) || 1;
        if (script === 'latin' || best < latinN * 0.43) {
            // Latin dominant (or only Latin)
            if (!latinN) return { ...LATIN_RESULT };
            const lang = guessLatinLang(str);
            return {
                script: 'latin', lang, locale: DEFAULT_LOCALE[lang] || 'en-US', rtl: false, cased: true,
                complex: false, latin: true, confidence: +(latinN / total).toFixed(2)
            };
        }

        let lang = (res.find(r => r[0] === script) || [])[2] || 'en';
        if (script === 'japanese') { lang = 'ja'; script = 'cjk'; }
        else if (script === 'han') { lang = 'zh'; script = 'cjk'; }
        else if (script === 'arabic') {
            const urdu = count(str, URDU_MARKS);
            const persian = count(str, PERSIAN_MARKS);
            const arabic = count(str, ARABIC_MARKS);
            const arabicLetters = counts.arabic || 1;
            if (urdu >= Math.max(1, arabicLetters * 0.01)) lang = 'ur';
            else if (persian > 0 && persian >= arabic) lang = 'fa';
            else lang = 'ar';
        } else if (script === 'cyrillic') {
            if (count(str, KAZAKH_MARKS) >= 2) lang = 'kk';
            else if (count(str, UKRAINIAN_MARKS) >= 2) lang = 'uk';
            else if (count(str, SERBIAN_MARKS) >= 2) lang = 'sr';
            else lang = 'ru';
        }
        const rtl = RTL_SCRIPTS.has(script);
        return {
            script, lang, locale: DEFAULT_LOCALE[lang] || `${lang}`, rtl,
            cased: CASED_SCRIPTS.has(script), complex: COMPLEX_SCRIPTS.has(script), latin: false,
            confidence: +(best / total).toFixed(2)
        };
    } catch (e) {
        return { ...LATIN_RESULT };
    }
}

/**
 * Accepts what callers may pass (detectScript result, 'ur', 'ur-PK', 'urdu', { lang }) and returns a
 * detectScript-shaped object, or null when nothing usable was given.
 */
function normalizeLanguage(value) {
    try {
        if (!value) return null;
        if (typeof value === 'object' && value.script && value.lang) return value;
        const raw = String(typeof value === 'object' ? (value.lang || value.locale || '') : value).trim();
        if (!raw || raw === 'auto') return null;
        const NAMES = { urdu: 'ur', arabic: 'ar', persian: 'fa', farsi: 'fa', hindi: 'hi', bengali: 'bn', bangla: 'bn', chinese: 'zh', japanese: 'ja', korean: 'ko', thai: 'th', hebrew: 'he', russian: 'ru', greek: 'el', english: 'en', spanish: 'es', french: 'fr', german: 'de', portuguese: 'pt', italian: 'it', turkish: 'tr', indonesian: 'id' };
        const lower = raw.toLowerCase();
        const lang = NAMES[lower] || lower.split(/[-_]/)[0];
        const SCRIPT_OF = {
            ur: 'arabic', ar: 'arabic', fa: 'arabic', ps: 'arabic', sd: 'arabic', ug: 'arabic', hi: 'devanagari', mr: 'devanagari', ne: 'devanagari',
            bn: 'bengali', as: 'bengali', pa: 'gurmukhi', gu: 'gujarati', ta: 'tamil', te: 'telugu', kn: 'kannada', ml: 'malayalam', si: 'sinhala',
            th: 'thai', lo: 'lao', km: 'khmer', my: 'myanmar', he: 'hebrew', yi: 'hebrew', dv: 'thaana', ka: 'georgian', hy: 'armenian', am: 'ethiopic',
            ko: 'hangul', ja: 'cjk', zh: 'cjk', yue: 'cjk', ru: 'cyrillic', uk: 'cyrillic', bg: 'cyrillic', sr: 'cyrillic', kk: 'cyrillic', mk: 'cyrillic', be: 'cyrillic', el: 'greek'
        };
        const script = SCRIPT_OF[lang] || 'latin';
        const locale = /^[a-z]{2,3}-[A-Z]{2}$/.test(raw) ? raw : (DEFAULT_LOCALE[lang] || 'en-US');
        return {
            script, lang, locale, rtl: RTL_SCRIPTS.has(script), cased: CASED_SCRIPTS.has(script),
            complex: COMPLEX_SCRIPTS.has(script), latin: script === 'latin', confidence: 1
        };
    } catch (e) {
        return null;
    }
}

/** Language option if given, otherwise detected from the text */
function resolveLanguage(option, text) {
    return normalizeLanguage(option) || detectScript(text);
}

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------
let segmenter = null;
try { segmenter = new Intl.Segmenter('und', { granularity: 'grapheme' }); } catch (e) { segmenter = null; }

/** User-perceived characters (a consonant + vowel sign, or an emoji, counts as one) */
function countGraphemes(text) {
    const s = String(text || '');
    if (!s) return 0;
    try {
        if (segmenter) {
            let n = 0;
            for (const _ of segmenter.segment(s)) n++;
            return n;
        }
    } catch (e) { /* fall through */ }
    return Array.from(s.replace(/[\p{M}\u200B-\u200F\u202A-\u202E]/gu, '')).length;
}

/** Sentences, punctuation kept (works for every script listed in SENTENCE_END_CHARS) */
function splitSentences(text) {
    const s = String(text || '');
    const out = [];
    let cur = '';
    const chars = Array.from(s);
    for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        cur += ch;
        if (SENTENCE_END_CHARS.includes(ch)) {
            // keep runs ("?!", "...") and closing quotes/brackets with the sentence
            while (i + 1 < chars.length && (SENTENCE_END_CHARS.includes(chars[i + 1]) && chars[i + 1] !== '\n' || /["'\u201D\u2019\u00BB)\]\u300D\u300F]/.test(chars[i + 1]))) {
                cur += chars[++i];
            }
            // "3.5" / "e.g." stay inside the sentence: a Latin period must be followed by space/end
            if (ch === '.' && i + 1 < chars.length && !/\s/.test(chars[i + 1])) continue;
            if (cur.trim()) out.push(cur.trim());
            cur = '';
        }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

// Scripts written without spaces between words
const NO_SPACE_SCRIPTS = new Set(['cjk', 'thai', 'lao', 'khmer', 'myanmar']);

/**
 * Caption words. Spaced scripts: split on whitespace (as before). Chinese/Japanese/Thai...: dictionary
 * word segmentation (Intl.Segmenter), punctuation kept on the preceding word.
 */
function splitWords(text, info = null) {
    const s = String(text || '').trim();
    if (!s) return [];
    const spaced = s.split(/\s+/).filter(Boolean);
    try {
        const inf = info || detectScript(s);
        if (!inf || !NO_SPACE_SCRIPTS.has(inf.script) || typeof Intl.Segmenter !== 'function') return spaced;
        const seg = new Intl.Segmenter(inf.lang || 'zh', { granularity: 'word' });
        const out = [];
        for (const part of spaced) {
            for (const p of seg.segment(part)) {
                if (!p.segment.trim()) continue;
                if (!p.isWordLike && out.length) out[out.length - 1] += p.segment;
                else out.push(p.segment);
            }
        }
        return out.length ? out : spaced;
    } catch (e) {
        return spaced;
    }
}

/** True when the text ends a sentence in any script */
function endsSentence(text) {
    return ENDS_SENTENCE.test(String(text || ''));
}

/** Unicode-aware word key for matching (letters, marks, digits) */
function normalizeWord(word) {
    return String(word || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

// ---------------------------------------------------------------------------
// Voices
// ---------------------------------------------------------------------------
// Microsoft Edge neural voices per locale: [male, female]
const EDGE_VOICES = {
    'ur-PK': ['ur-PK-AsadNeural', 'ur-PK-UzmaNeural'],
    'ur-IN': ['ur-IN-SalmanNeural', 'ur-IN-GulNeural'],
    'ar-SA': ['ar-SA-HamedNeural', 'ar-SA-ZariyahNeural'],
    'ar-EG': ['ar-EG-ShakirNeural', 'ar-EG-SalmaNeural'],
    'ar-AE': ['ar-AE-HamdanNeural', 'ar-AE-FatimaNeural'],
    'fa-IR': ['fa-IR-FaridNeural', 'fa-IR-DilaraNeural'],
    'ps-AF': ['ps-AF-GulNawazNeural', 'ps-AF-LatifaNeural'],
    'hi-IN': ['hi-IN-MadhurNeural', 'hi-IN-SwaraNeural'],
    'mr-IN': ['mr-IN-ManoharNeural', 'mr-IN-AarohiNeural'],
    'ne-NP': ['ne-NP-SagarNeural', 'ne-NP-HemkalaNeural'],
    'bn-BD': ['bn-BD-PradeepNeural', 'bn-BD-NabanitaNeural'],
    'bn-IN': ['bn-IN-BashkarNeural', 'bn-IN-TanishaaNeural'],
    'gu-IN': ['gu-IN-NiranjanNeural', 'gu-IN-DhwaniNeural'],
    'ta-IN': ['ta-IN-ValluvarNeural', 'ta-IN-PallaviNeural'],
    'te-IN': ['te-IN-MohanNeural', 'te-IN-ShrutiNeural'],
    'kn-IN': ['kn-IN-GaganNeural', 'kn-IN-SapnaNeural'],
    'ml-IN': ['ml-IN-MidhunNeural', 'ml-IN-SobhanaNeural'],
    'si-LK': ['si-LK-SameeraNeural', 'si-LK-ThiliniNeural'],
    'th-TH': ['th-TH-NiwatNeural', 'th-TH-PremwadeeNeural'],
    'lo-LA': ['lo-LA-ChanthavongNeural', 'lo-LA-KeomanyNeural'],
    'km-KH': ['km-KH-PisethNeural', 'km-KH-SreymomNeural'],
    'my-MM': ['my-MM-ThihaNeural', 'my-MM-NilarNeural'],
    'he-IL': ['he-IL-AvriNeural', 'he-IL-HilaNeural'],
    'ka-GE': ['ka-GE-GiorgiNeural', 'ka-GE-EkaNeural'],
    'am-ET': ['am-ET-AmehaNeural', 'am-ET-MekdesNeural'],
    'zh-CN': ['zh-CN-YunxiNeural', 'zh-CN-XiaoxiaoNeural'],
    'zh-TW': ['zh-TW-YunJheNeural', 'zh-TW-HsiaoChenNeural'],
    'ja-JP': ['ja-JP-KeitaNeural', 'ja-JP-NanamiNeural'],
    'ko-KR': ['ko-KR-InJoonNeural', 'ko-KR-SunHiNeural'],
    'ru-RU': ['ru-RU-DmitryNeural', 'ru-RU-SvetlanaNeural'],
    'uk-UA': ['uk-UA-OstapNeural', 'uk-UA-PolinaNeural'],
    'bg-BG': ['bg-BG-BorislavNeural', 'bg-BG-KalinaNeural'],
    'sr-RS': ['sr-RS-NicholasNeural', 'sr-RS-SophieNeural'],
    'kk-KZ': ['kk-KZ-DauletNeural', 'kk-KZ-AigulNeural'],
    'el-GR': ['el-GR-NestorasNeural', 'el-GR-AthinaNeural'],
    'en-US': ['en-US-AndrewMultilingualNeural', 'en-US-AvaMultilingualNeural'],
    'es-ES': ['es-ES-AlvaroNeural', 'es-ES-ElviraNeural'],
    'es-MX': ['es-MX-JorgeNeural', 'es-MX-DaliaNeural'],
    'fr-FR': ['fr-FR-HenriNeural', 'fr-FR-DeniseNeural'],
    'de-DE': ['de-DE-ConradNeural', 'de-DE-KatjaNeural'],
    'pt-BR': ['pt-BR-AntonioNeural', 'pt-BR-FranciscaNeural'],
    'pt-PT': ['pt-PT-DuarteNeural', 'pt-PT-RaquelNeural'],
    'it-IT': ['it-IT-DiegoNeural', 'it-IT-ElsaNeural'],
    'tr-TR': ['tr-TR-AhmetNeural', 'tr-TR-EmelNeural'],
    'id-ID': ['id-ID-ArdiNeural', 'id-ID-GadisNeural'],
    'ms-MY': ['ms-MY-OsmanNeural', 'ms-MY-YasminNeural'],
    'vi-VN': ['vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural'],
    'pl-PL': ['pl-PL-MarekNeural', 'pl-PL-ZofiaNeural'],
    'nl-NL': ['nl-NL-MaartenNeural', 'nl-NL-ColetteNeural'],
    'fil-PH': ['fil-PH-AngeloNeural', 'fil-PH-BlessicaNeural'],
    'sw-KE': ['sw-KE-RafikiNeural', 'sw-KE-ZuriNeural']
};

/**
 * Edge neural voice for a locale ('ur-PK', 'ur', ...). gender: 'male' | 'female' | null (male default).
 * @returns {string|null}
 */
function defaultEdgeVoice(locale, gender = null) {
    try {
        let loc = String(locale || '');
        if (!EDGE_VOICES[loc]) {
            const lang = loc.split(/[-_]/)[0].toLowerCase();
            loc = DEFAULT_LOCALE[lang] && EDGE_VOICES[DEFAULT_LOCALE[lang]] ? DEFAULT_LOCALE[lang]
                : Object.keys(EDGE_VOICES).find(k => k.toLowerCase().startsWith(`${lang}-`));
        }
        const pair = loc && EDGE_VOICES[loc];
        if (!pair) return null;
        return String(gender || '').toLowerCase() === 'female' ? pair[1] : pair[0];
    } catch (e) {
        return null;
    }
}

const LANGUAGE_NAMES = {
    ur: 'Urdu', ar: 'Arabic', fa: 'Persian', ps: 'Pashto', hi: 'Hindi', mr: 'Marathi', ne: 'Nepali', bn: 'Bengali', pa: 'Punjabi',
    gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', si: 'Sinhala', th: 'Thai', lo: 'Lao', km: 'Khmer',
    my: 'Burmese', he: 'Hebrew', dv: 'Dhivehi', ka: 'Georgian', hy: 'Armenian', am: 'Amharic', ko: 'Korean', ja: 'Japanese',
    zh: 'Chinese', ru: 'Russian', uk: 'Ukrainian', sr: 'Serbian', kk: 'Kazakh', bg: 'Bulgarian', el: 'Greek', en: 'English',
    es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', it: 'Italian', tr: 'Turkish', id: 'Indonesian', vi: 'Vietnamese',
    pl: 'Polish', nl: 'Dutch'
};
function languageName(lang) {
    return LANGUAGE_NAMES[String(lang || '').toLowerCase()] || String(lang || '');
}

// Languages the multilingual whisper models know
const WHISPER_LANGS = new Set(('en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su yue').split(' '));
/** whisper.cpp -l value: the language code when whisper knows it, otherwise 'auto' */
function whisperLang(lang) {
    const l = String(lang || '').toLowerCase().split(/[-_]/)[0];
    return WHISPER_LANGS.has(l) ? l : 'auto';
}

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------
// [regular file, bold file, Windows fallback family, Windows fallback files (regular, bold)]
const SCRIPT_FONTS = {
    nastaliq: { files: ['NotoNastaliqUrdu-Regular.ttf', 'NotoNastaliqUrdu-Bold.ttf'], system: 'Segoe UI', systemFiles: ['segoeui.ttf', 'segoeuib.ttf'] },
    arabic: { files: ['NotoNaskhArabic-Regular.ttf', 'NotoNaskhArabic-Bold.ttf'], system: 'Segoe UI', systemFiles: ['segoeui.ttf', 'segoeuib.ttf'] },
    devanagari: { files: ['NotoSansDevanagari-Regular.ttf', 'NotoSansDevanagari-Bold.ttf'], system: 'Nirmala UI', systemFiles: ['Nirmala.ttf', 'NirmalaB.ttf'] },
    bengali: { files: [null, 'NotoSansBengali-Bold.ttf'], system: 'Nirmala UI', systemFiles: ['Nirmala.ttf', 'NirmalaB.ttf'] },
    gurmukhi: { files: [null, null], system: 'Nirmala UI', systemFiles: ['Nirmala.ttf', 'NirmalaB.ttf'] },
    gujarati: { files: [null, null], system: 'Nirmala UI', systemFiles: ['Nirmala.ttf', 'NirmalaB.ttf'] },
    tamil: { files: [null, null], system: 'Nirmala UI', systemFiles: ['Nirmala.ttf', 'NirmalaB.ttf'] },
    telugu: { files: [null, null], system: 'Nirmala UI', systemFiles: ['Nirmala.ttf', 'NirmalaB.ttf'] },
    kannada: { files: [null, null], system: 'Nirmala UI', systemFiles: ['Nirmala.ttf', 'NirmalaB.ttf'] },
    malayalam: { files: [null, null], system: 'Nirmala UI', systemFiles: ['Nirmala.ttf', 'NirmalaB.ttf'] },
    sinhala: { files: [null, null], system: 'Nirmala UI', systemFiles: ['Nirmala.ttf', 'NirmalaB.ttf'] },
    thai: { files: [null, 'NotoSansThai-Bold.ttf'], system: 'Leelawadee UI', systemFiles: ['LeelawUI.ttf', 'LeelaUIb.ttf'] },
    lao: { files: [null, null], system: 'Leelawadee UI', systemFiles: ['LeelawUI.ttf', 'LeelaUIb.ttf'] },
    khmer: { files: [null, null], system: 'Leelawadee UI', systemFiles: ['LeelawUI.ttf', 'LeelaUIb.ttf'] },
    myanmar: { files: [null, null], system: 'Myanmar Text', systemFiles: ['mmrtext.ttf', 'mmrtextb.ttf'] },
    hebrew: { files: [null, 'NotoSansHebrew-Bold.ttf'], system: 'Segoe UI', systemFiles: ['segoeui.ttf', 'segoeuib.ttf'] },
    thaana: { files: [null, null], system: 'MV Boli', systemFiles: ['mvboli.ttf', 'mvboli.ttf'] },
    syriac: { files: [null, null], system: 'Estrangelo Edessa', systemFiles: ['estre.ttf', 'estre.ttf'] },
    ethiopic: { files: [null, null], system: 'Ebrima', systemFiles: ['ebrima.ttf', 'ebrimabd.ttf'] },
    georgian: { files: [null, null], system: 'Sylfaen', systemFiles: ['sylfaen.ttf', 'sylfaen.ttf'] },
    armenian: { files: [null, null], system: 'Segoe UI', systemFiles: ['segoeui.ttf', 'segoeuib.ttf'] },
    cjk: { files: [null, 'NotoSansSC-Bold.ttf'], system: 'Microsoft YaHei', systemFiles: ['msyh.ttc', 'msyhbd.ttc'] },
    cjk_ja: { files: [null, 'NotoSansSC-Bold.ttf'], system: 'Yu Gothic', systemFiles: ['YuGothR.ttc', 'YuGothB.ttc'] },
    hangul: { files: [null, null], system: 'Malgun Gothic', systemFiles: ['malgun.ttf', 'malgunbd.ttf'] },
    cyrillic: { files: [null, null], system: 'Segoe UI', systemFiles: ['segoeui.ttf', 'segoeuib.ttf'] },
    greek: { files: [null, null], system: 'Segoe UI', systemFiles: ['segoeui.ttf', 'segoeuib.ttf'] },
    latin: { files: [null, null], system: 'Segoe UI', systemFiles: ['segoeui.ttf', 'segoeuib.ttf'] }
};

// Average glyph width per grapheme as a fraction of font size (keeps captions on one line)
const SCRIPT_WIDTH = {
    arabic: 0.5, nastaliq: 0.46, devanagari: 0.62, bengali: 0.62, gurmukhi: 0.6, gujarati: 0.6, tamil: 0.72, telugu: 0.66,
    kannada: 0.66, malayalam: 0.72, sinhala: 0.66, thai: 0.56, lao: 0.56, khmer: 0.62, myanmar: 0.66, hebrew: 0.56, thaana: 0.56,
    syriac: 0.56, georgian: 0.62, armenian: 0.62, ethiopic: 0.7, cjk: 1.0, hangul: 1.0, cyrillic: 0.62, greek: 0.6
};

const nameCache = {};
/** Family name (name ID 1) and whether the face is bold, read from a TTF/OTF/TTC file */
function readFontName(file) {
    if (nameCache[file] !== undefined) return nameCache[file];
    let result = null;
    try {
        const buf = fs.readFileSync(file);
        let base = 0;
        if (buf.toString('ascii', 0, 4) === 'ttcf') base = buf.readUInt32BE(12);
        const numTables = buf.readUInt16BE(base + 4);
        let nameOff = -1;
        for (let i = 0; i < numTables; i++) {
            const rec = base + 12 + i * 16;
            if (buf.toString('ascii', rec, rec + 4) === 'name') nameOff = buf.readUInt32BE(rec + 8);
        }
        if (nameOff >= 0) {
            const countN = buf.readUInt16BE(nameOff + 2);
            const strOff = nameOff + buf.readUInt16BE(nameOff + 4);
            const names = {};
            for (let i = 0; i < countN; i++) {
                const r = nameOff + 6 + i * 12;
                const platform = buf.readUInt16BE(r);
                const lang = buf.readUInt16BE(r + 4);
                const id = buf.readUInt16BE(r + 6);
                const len = buf.readUInt16BE(r + 8);
                const off = buf.readUInt16BE(r + 10);
                if (platform !== 3 || (lang !== 0x0409 && names[id])) continue;
                const raw = buf.slice(strOff + off, strOff + off + len);
                let s = '';
                for (let k = 0; k + 1 < raw.length; k += 2) s += String.fromCharCode(raw.readUInt16BE(k));
                names[id] = s;
            }
            if (names[1]) result = { family: names[1], bold: /bold|black|heavy/i.test(names[2] || '') };
        }
    } catch (e) {
        result = null;
    }
    nameCache[file] = result;
    return result;
}

const existsCache = {};
function exists(file) {
    if (existsCache[file] === undefined) {
        try { existsCache[file] = fs.existsSync(file); } catch (e) { existsCache[file] = false; }
    }
    return existsCache[file];
}

/**
 * Font for captions in a script. Bundled Noto file when present in assets/fonts, otherwise a
 * Windows system family (libass finds it through fontconfig / the system font folder).
 * @param {string} script - detectScript().script
 * @param {boolean} bold
 * @param {string} [lang] - 'ur' selects Nastaliq for Arabic script, 'ja' Japanese CJK
 * @returns {{ family, file: string|null, systemFile: string|null, bold: boolean, bundled: boolean, nastaliq: boolean, widthFactor: number, script }}
 */
function fontForScript(script, bold = true, lang = null) {
    try {
        let key = String(script || 'latin');
        if (key === 'arabic' && lang === 'ur') key = 'nastaliq';
        if (key === 'cjk' && lang === 'ja') key = 'cjk_ja';
        const def = SCRIPT_FONTS[key] || SCRIPT_FONTS.latin;
        // Preferred weight first, then the other one
        const order = bold ? [def.files[1], def.files[0]] : [def.files[0], def.files[1]];
        for (const f of order) {
            if (!f || !exists(path.join(FONT_DIR, f))) continue;
            const info = readFontName(path.join(FONT_DIR, f));
            if (!info) continue;
            return {
                family: info.family, file: f, systemFile: null, bold: info.bold, bundled: true,
                nastaliq: key === 'nastaliq', widthFactor: SCRIPT_WIDTH[key] || SCRIPT_WIDTH[script] || 0.6, script
            };
        }
        // Nastaliq not bundled: Urdu falls back to the Naskh Noto font if that one is bundled
        if (key === 'nastaliq') {
            const naskh = fontForScript('arabic', bold, 'ar');
            if (naskh.bundled) return naskh;
        }
        const sysFile = def.systemFiles ? def.systemFiles[bold ? 1 : 0] : null;
        return {
            family: def.system, file: null, systemFile: sysFile && exists(path.join(WINDOWS_FONT_DIR, sysFile)) ? sysFile : null,
            bold: !!bold, bundled: false, nastaliq: false,
            widthFactor: SCRIPT_WIDTH[key === 'nastaliq' ? 'arabic' : key] || SCRIPT_WIDTH[script] || 0.6, script
        };
    } catch (e) {
        return { family: 'Segoe UI', file: null, systemFile: null, bold: !!bold, bundled: false, nastaliq: false, widthFactor: 0.6, script };
    }
}

/** CSS font-family stack for previews: bundled Noto (if any) then the system family */
function cssFontStack(script, bold = true, lang = null, styleFamily = null) {
    const f = fontForScript(script, bold, lang);
    const def = SCRIPT_FONTS[f.nastaliq ? 'nastaliq' : script] || SCRIPT_FONTS.latin;
    const parts = [];
    if (f.bundled) parts.push(f.family);
    parts.push(def.system);
    if (styleFamily) parts.push(styleFamily);
    parts.push('Segoe UI', 'Tahoma', 'sans-serif');
    return [...new Set(parts)].map(p => (p === 'sans-serif' ? p : `'${p.replace(/'/g, '')}'`)).join(', ');
}

/** Bundled Noto files that exist (for @font-face in previews and for the render fonts dir) */
function bundledScriptFonts() {
    const out = [];
    const seen = new Set();
    for (const def of Object.values(SCRIPT_FONTS)) {
        for (const f of def.files) {
            if (!f || seen.has(f)) continue;
            seen.add(f);
            const full = path.join(FONT_DIR, f);
            if (!exists(full)) continue;
            const info = readFontName(full);
            if (info) out.push({ file: f, family: info.family, weight: info.bold ? 700 : 400 });
        }
    }
    return out;
}

const cmapCache = {};
/** Set-like check: does the font file contain a glyph for every given code point? (null = unknown) */
function fontCovers(file, codePoints) {
    try {
        let ranges = cmapCache[file];
        if (ranges === undefined) {
            ranges = null;
            const buf = fs.readFileSync(file);
            let base = 0;
            if (buf.toString('ascii', 0, 4) === 'ttcf') base = buf.readUInt32BE(12);
            const numTables = buf.readUInt16BE(base + 4);
            let cmap = -1;
            for (let i = 0; i < numTables; i++) {
                const rec = base + 12 + i * 16;
                if (buf.toString('ascii', rec, rec + 4) === 'cmap') cmap = buf.readUInt32BE(rec + 8);
            }
            if (cmap >= 0) {
                const n = buf.readUInt16BE(cmap + 2);
                let sub4 = -1, sub12 = -1;
                for (let i = 0; i < n; i++) {
                    const r = cmap + 4 + i * 8;
                    const pid = buf.readUInt16BE(r), eid = buf.readUInt16BE(r + 2), off = cmap + buf.readUInt32BE(r + 4);
                    const fmt = buf.readUInt16BE(off);
                    if (fmt === 12 && (pid === 3 || pid === 0)) sub12 = off;
                    if (fmt === 4 && (pid === 3 || pid === 0) && eid !== 0) sub4 = off;
                }
                ranges = [];
                if (sub12 >= 0) {
                    const groups = buf.readUInt32BE(sub12 + 12);
                    for (let g = 0; g < groups; g++) {
                        const r = sub12 + 16 + g * 12;
                        ranges.push([buf.readUInt32BE(r), buf.readUInt32BE(r + 4)]);
                    }
                } else if (sub4 >= 0) {
                    const segX2 = buf.readUInt16BE(sub4 + 6);
                    const ends = sub4 + 14;
                    const starts = ends + segX2 + 2;
                    const deltas = starts + segX2;
                    const rangeOffs = deltas + segX2;
                    for (let s = 0; s < segX2 / 2; s++) {
                        const end = buf.readUInt16BE(ends + s * 2);
                        const start = buf.readUInt16BE(starts + s * 2);
                        if (start === 0xFFFF) continue;
                        const ro = buf.readUInt16BE(rangeOffs + s * 2);
                        if (ro === 0) { ranges.push([start, end]); continue; }
                        // glyph id lookup: skip code points mapped to glyph 0
                        const delta = buf.readInt16BE(deltas + s * 2);
                        for (let c = start; c <= end; c++) {
                            const addr = rangeOffs + s * 2 + ro + (c - start) * 2;
                            if (addr + 1 >= buf.length) break;
                            const gid = buf.readUInt16BE(addr);
                            if (gid !== 0 && ((gid + delta) & 0xFFFF) !== 0) ranges.push([c, c]);
                        }
                    }
                }
            }
            cmapCache[file] = ranges;
        }
        if (!ranges) return null;
        return codePoints.every(cp => ranges.some(([a, b]) => cp >= a && cp <= b));
    } catch (e) {
        return null;
    }
}

/**
 * Letters in the text that need a check of the caption font (anything beyond Latin-1).
 * English/Latin-1 text returns [] so it never changes the font.
 */
function extendedLetters(text) {
    const set = new Set();
    for (const ch of String(text || '')) {
        const cp = ch.codePointAt(0);
        if (cp > 0xFF && /\p{L}/u.test(ch)) set.add(cp);
        if (set.size > 400) break;
    }
    return [...set];
}

module.exports = {
    FONT_DIR,
    SENTENCE_END_CHARS, CLAUSE_CHARS, SENTENCE_END, CLAUSE, ENDS_SENTENCE, ENDS_CLAUSE,
    RTL_SCRIPTS, CASED_SCRIPTS, COMPLEX_SCRIPTS, EDGE_VOICES, DEFAULT_LOCALE,
    detectScript, normalizeLanguage, resolveLanguage, guessLatinLang,
    NO_SPACE_SCRIPTS, splitWords, splitSentences, endsSentence, countGraphemes, normalizeWord,
    defaultEdgeVoice, languageName, whisperLang,
    fontForScript, cssFontStack, bundledScriptFonts, readFontName, fontCovers, extendedLetters
};
