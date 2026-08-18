/**
 * arabicShaper.js
 * Standalone Arabic Shaping and Bidirectional (BiDi) Layout Engine.
 * 
 * Converts logical Unicode Arabic characters into connected Presentation Forms-B glyphs
 * (Isolated, Initial, Medial, Final) with full support for Lam-Alef ligatures and BiDi visual reordering.
 */

// Regular expressions for Arabic and RTL character detection
export const RTL_REGEX = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
export const ARABIC_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Checks if a string contains any Right-to-Left (Arabic/Hebrew) characters.
 */
export function isRTL(text) {
    if (!text || typeof text !== 'string') return false;
    return RTL_REGEX.test(text);
}

// Arabic character table: [code, isolated, final, medial, initial]
// Forms: 0: Isolated, 1: Final (End), 2: Medial (Middle), 3: Initial (Beginning)
const ARABIC_FORMS = {
    0x0621: [0xFE80, null, null, null], // Hamza ء (Isolated only)
    0x0622: [0xFE81, 0xFE82, null, null], // Alef with Madda Above آ
    0x0623: [0xFE83, 0xFE84, null, null], // Alef with Hamza Above أ
    0x0624: [0xFE85, 0xFE86, null, null], // Waw with Hamza Above ؤ
    0x0625: [0xFE87, 0xFE88, null, null], // Alef with Hamza Below إ
    0x0626: [0xFE89, 0xFE8A, 0xFE8C, 0xFE8B], // Yeh with Hamza Above ئ
    0x0627: [0xFE8D, 0xFE8E, null, null], // Alef ا
    0x0628: [0xFE8F, 0xFE90, 0xFE92, 0xFE91], // Beh ب
    0x0629: [0xFE93, 0xFE94, null, null], // Teh Marbuta ة
    0x062A: [0xFE95, 0xFE96, 0xFE98, 0xFE97], // Teh ت
    0x062B: [0xFE99, 0xFE9A, 0xFE9C, 0xFE9B], // Theh ث
    0x062C: [0xFE9D, 0xFE9E, 0xFEA0, 0xFE9F], // Jeem ج
    0x062D: [0xFEA1, 0xFEA2, 0xFEA4, 0xFEA3], // Hah ح
    0x062E: [0xFEA5, 0xFEA6, 0xFEA8, 0xFEA7], // Khah خ
    0x062F: [0xFEA9, 0xFEAA, null, null], // Dal د
    0x0630: [0xFEAB, 0xFEAC, null, null], // Thal ذ
    0x0631: [0xFEAD, 0xFEAE, null, null], // Reh ر
    0x0632: [0xFEAF, 0xFEB0, null, null], // Zain ز
    0x0633: [0xFEB1, 0xFEB2, 0xFEB4, 0xFEB3], // Seen س
    0x0634: [0xFEB5, 0xFEB6, 0xFEB8, 0xFEB7], // Sheen ش
    0x0635: [0xFEB9, 0xFEBA, 0xFEBC, 0xFEBB], // Sad ص
    0x0636: [0xFEBD, 0xFEBE, 0xFEC0, 0xFEBF], // Dad ض
    0x0637: [0xFEC1, 0xFEC2, 0xFEC4, 0xFEC3], // Tah ط
    0x0638: [0xFEC5, 0xFEC6, 0xFEC8, 0xFEC7], // Zah ظ
    0x0639: [0xFEC9, 0xFECA, 0xFECC, 0xFECB], // Ain ع
    0x063A: [0xFECD, 0xFECE, 0xFED0, 0xFECF], // Ghain غ
    0x0641: [0xFED1, 0xFED2, 0xFED4, 0xFED3], // Feh ف
    0x0642: [0xFED5, 0xFED6, 0xFED8, 0xFED7], // Qaf ق
    0x0643: [0xFED9, 0xFEDA, 0xFEDC, 0xFEDB], // Kaf ك
    0x0644: [0xFEDD, 0xFEDE, 0xFEE0, 0xFEDF], // Lam ل
    0x0645: [0xFEE1, 0xFEE2, 0xFEE4, 0xFEE3], // Meem م
    0x0646: [0xFEE5, 0xFEE6, 0xFEE8, 0xFEE7], // Noon ن
    0x0647: [0xFEE9, 0xFEEA, 0xFEEC, 0xFEEB], // Heh ه
    0x0648: [0xFEED, 0xFEEE, null, null], // Waw و
    0x0649: [0xFEEF, 0xFEF0, null, null], // Alef Maksura ى
    0x064A: [0xFEF1, 0xFEF2, 0xFEF4, 0xFEF3], // Yeh ي
    0x0671: [0xFB50, 0xFB51, null, null], // Alef Wasla
    0x067E: [0xFB56, 0xFB57, 0xFB59, 0xFB58], // Peh پ
    0x0686: [0xFB7A, 0xFB7B, 0xFB7D, 0xFB7C], // Tcheh چ
    0x0698: [0xFB8A, 0xFB8B, null, null], // Jeh ژ
    0x06AF: [0xFB92, 0xFB93, 0xFB95, 0xFB94], // Gaf گ
    0x06CC: [0xFBFC, 0xFBFD, 0xFBFF, 0xFBFE], // Farsi Yeh ی
};

// Tashkeel / Harakat characters (diacritics)
const TASHKEEL = new Set([
    0x064B, 0x064C, 0x064D, 0x064E, 0x064F, 0x0650, 0x0651, 0x0652, 0x0670
]);

function isTashkeel(code) {
    return TASHKEEL.has(code);
}

// Letters that can connect to the left/following letter (have initial/medial forms)
function canConnectNext(code) {
    const forms = ARABIC_FORMS[code];
    return forms && (forms[3] !== null || forms[2] !== null);
}

// Letters that can connect to the right/previous letter (have final/medial forms)
function canConnectPrev(code) {
    const forms = ARABIC_FORMS[code];
    return forms && (forms[1] !== null || forms[2] !== null);
}

// Lam-Alef Ligatures lookup [AlefCode] -> [Isolated, Final]
const LAM_ALEF_MAP = {
    0x0622: [0xFEF5, 0xFEF6], // Lam + Alef with Madda Above (لآ)
    0x0623: [0xFEF7, 0xFEF8], // Lam + Alef with Hamza Above (لأ)
    0x0625: [0xFEF9, 0xFEFA], // Lam + Alef with Hamza Below (لإ)
    0x0627: [0xFEFB, 0xFEFC], // Lam + Alef (لا)
};

/**
 * Shapes logical Arabic text into connected presentation glyphs.
 * Handles Initial, Medial, Final, Isolated forms and Lam-Alef ligatures.
 */
export function shapeArabic(text) {
    if (!text || typeof text !== 'string') return text;
    if (!ARABIC_REGEX.test(text)) return text;

    const chars = Array.from(text);
    const codes = chars.map(c => c.charCodeAt(0));
    const result = [];
    const len = codes.length;

    for (let i = 0; i < len; i++) {
        const cur = codes[i];

        // Skip tashkeel in shaping context (carry through unchanged)
        if (isTashkeel(cur)) {
            result.push(chars[i]);
            continue;
        }

        const forms = ARABIC_FORMS[cur];
        if (!forms) {
            result.push(chars[i]);
            continue;
        }

        // Find previous non-tashkeel Arabic character
        let prevCode = null;
        for (let p = i - 1; p >= 0; p--) {
            if (!isTashkeel(codes[p])) {
                prevCode = codes[p];
                break;
            }
        }

        // Find next non-tashkeel Arabic character
        let nextCode = null;
        let nextIdx = -1;
        for (let n = i + 1; n < len; n++) {
            if (!isTashkeel(codes[n])) {
                nextCode = codes[n];
                nextIdx = n;
                break;
            }
        }

        // Check for Lam-Alef ligature (0x0644 followed by an Alef variant)
        if (cur === 0x0644 && nextCode && LAM_ALEF_MAP[nextCode]) {
            const connectsPrev = prevCode && canConnectNext(prevCode);
            const laForms = LAM_ALEF_MAP[nextCode];
            const laGlyph = connectsPrev ? laForms[1] : laForms[0];
            result.push(String.fromCharCode(laGlyph));
            // Skip the alef character in the loop
            i = nextIdx;
            continue;
        }

        const connectsToPrev = prevCode && canConnectNext(prevCode) && canConnectPrev(cur);
        const connectsToNext = nextCode && canConnectPrev(nextCode) && canConnectNext(cur);

        let shapedCode;
        if (connectsToPrev && connectsToNext) {
            // Medial
            shapedCode = forms[2] || forms[1] || forms[0];
        } else if (connectsToPrev) {
            // Final
            shapedCode = forms[1] || forms[0];
        } else if (connectsToNext) {
            // Initial
            shapedCode = forms[3] || forms[0];
        } else {
            // Isolated
            shapedCode = forms[0];
        }

        result.push(String.fromCharCode(shapedCode || cur));
    }

    return result.join('');
}

/**
 * BiDi Layout processor:
 * Takes a line of text (which may contain mixed RTL and LTR words or numbers),
 * shapes the Arabic segments, and arranges all segments in visual display order.
 */
export function processBiDiText(line) {
    if (!line || typeof line !== 'string') return line;
    if (!RTL_REGEX.test(line)) return line;

    // First shape the Arabic characters in the line
    const shaped = shapeArabic(line);

    // Split line into tokens of LTR (English/numbers/punctuation) and RTL runs
    // Tokenizer regex matches sequences of Arabic presentation forms / Arabic letters vs LTR words/numbers
    const tokens = [];
    const rtlBlockRegex = /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\s\u0020-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u007E]+)/g;

    // Use a robust segmentation approach:
    // Split into words, identify script direction of each word, and reverse the sequence of visual words
    const words = shaped.split(/(\s+)/);
    const hasRtl = words.some(w => RTL_REGEX.test(w));

    if (!hasRtl) return shaped;

    // For RTL lines, reverse the word order and within each RTL word, reverse the letters
    // so that left-to-right rendering produces correct visual Arabic
    const visualWords = [];
    for (let w = words.length - 1; w >= 0; w--) {
        const word = words[w];
        if (RTL_REGEX.test(word)) {
            // Reverse characters within an RTL word because canvas advances LTR
            visualWords.push(Array.from(word).reverse().join(''));
        } else {
            // Preserve LTR words (English, numbers) as-is
            visualWords.push(word);
        }
    }

    return visualWords.join('');
}

/**
 * Returns grapheme clusters for character-level animations.
 * Keeps shaped ligatures (e.g. Lam-Alef) intact as single drawable units.
 */
export function getVisualCharClusters(text) {
    if (!text || typeof text !== 'string') return [];
    if (!RTL_REGEX.test(text)) return text.split('');

    const processed = processBiDiText(text);
    return Array.from(processed);
}
