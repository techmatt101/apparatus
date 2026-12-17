/*
 * Bytes as text and back, in base64: the very text the browser's `btoa` makes of them (each byte a
 * character), and read back as its `atob` reads it. Plain code, so the same under asc, which has neither
 * (`base64.test.ts` holds it to both over random and edge inputs).
 */

const ALPHABET : string = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const EQUALS : i32 = 61;
/** Where `=` stood, among the sextets read (see base64ToBytes). */
const PADDING : i32 = 64;
/** Not a letter of the alphabet (see sextetOf). */
const NOT_BASE64 : i32 = -1;

/** The bytes as base64 text, padded with `=` to a multiple of four, as `btoa` gives them. */
export function bytesToBase64(bytes : Uint8Array) : string {
    let text = '';
    const whole = bytes.length - bytes.length % 3;
    for (let i = 0; i < whole; i += 3) {
        const bits : i32 = (i32(bytes[i]) << 16) | (i32(bytes[i + 1]) << 8) | i32(bytes[i + 2]);
        text += ALPHABET.charAt((bits >> 18) & 63) + ALPHABET.charAt((bits >> 12) & 63) + ALPHABET.charAt((bits >> 6) & 63) + ALPHABET.charAt(bits & 63);
    }
    const left = bytes.length - whole;
    if (left === 1) {
        const bits : i32 = i32(bytes[whole]) << 16;
        text += `${ALPHABET.charAt((bits >> 18) & 63) + ALPHABET.charAt((bits >> 12) & 63)}==`;
    } else if (left === 2) {
        const bits : i32 = (i32(bytes[whole]) << 16) | (i32(bytes[whole + 1]) << 8);
        text += `${ALPHABET.charAt((bits >> 18) & 63) + ALPHABET.charAt((bits >> 12) & 63) + ALPHABET.charAt((bits >> 6) & 63)}=`;
    }
    return text;
}

/** What a letter of the alphabet stands for, 0 to 63, or NOT_BASE64. */
function sextetOf(code : i32) : i32 {
    if (code >= 65 && code <= 90) return code - 65; // A-Z
    if (code >= 97 && code <= 122) return code - 71; // a-z
    if (code >= 48 && code <= 57) return code + 4; // 0-9
    if (code === 43) return 62; // +
    if (code === 47) return 63; // /
    return NOT_BASE64;
}

/** Whether a character is the white space `atob` skips: tab, line feed, form feed, carriage return or space. */
function isSkipped(code : i32) : bool {
    return code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
}

/**
 * The bytes base64 text stands for, read as `atob` reads it: white space skipped, the padding optional,
 * the bits left over at the end dropped. Null for text `atob` would refuse (a character outside the
 * alphabet, padding anywhere but the end, or a length no bytes give).
 */
export function base64ToBytes(text : string) : Uint8Array | null {
    const sextets : i32[] = [];
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (!isSkipped(code)) sextets.push(code === EQUALS ? PADDING : sextetOf(code));
    }
    // Up to two `=` at the end of a whole number of fours, and nowhere else.
    let count = sextets.length;
    if (count % 4 === 0 && count > 0 && sextets[count - 1] === PADDING) {
        count--;
        if (sextets[count - 1] === PADDING) count--;
    }
    if (count % 4 === 1) return null;
    for (let i = 0; i < count; i++) {
        if (sextets[i] === PADDING || sextets[i] === NOT_BASE64) return null;
    }
    const bytes = new Uint8Array(i32(count * 3 / 4));
    let bits : i32 = 0, held : i32 = 0, out : i32 = 0;
    for (let i = 0; i < count; i++) {
        bits = (bits << 6) | sextets[i];
        held += 6;
        if (held >= 8) {
            held -= 8;
            bytes[out++] = (bits >> held) & 255;
        }
    }
    return bytes;
}
