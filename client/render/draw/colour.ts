/*
 * A colour in the draw list is one number, never a CSS string: its red, green and blue (0 to 255 each)
 * and its alpha, straight (not premultiplied), packed as `0xRRGGBB * 4096 + alpha in thousandths`. The
 * thousandths keep every alpha the client writes (`rgba(150, 80, 110, 0.16)`, never more than three
 * places) exactly, which an 8-bit alpha would not, so a canvas executor can write the very colour a
 * painter wrote. A fade worked out each frame is a command's own `alpha`, a float, multiplied in.
 *
 * Make one with `rgb(0xd7f0cb)` or `rgba(0x96506e, 0.16)`, or from a CSS string a call site already
 * holds with `cssColour(text)` (parsed once and kept). Nothing else reads the packing: a command's
 * record keeps its colours unpacked, as four floats (red, green, blue, alpha, each 0 to 1).
 */

/** A colour: see the top of this file. */
export type Colour = number;

const ALPHA_STEPS = 1000;
const RGB_SHIFT = 4096;

/** An opaque colour from `0xRRGGBB`. */
export function rgb(hex : number) : Colour {
    return hex * RGB_SHIFT + ALPHA_STEPS;
}

/** A colour from `0xRRGGBB` and an alpha (0 to 1, kept to a thousandth). */
export function rgba(hex : number, alpha : number) : Colour {
    const steps = Math.round(Math.min(Math.max(alpha, 0), 1) * ALPHA_STEPS);
    return hex * RGB_SHIFT + steps;
}

/** A colour from its channels (0 to 255 each) and an alpha (0 to 1). */
export function channels(red : number, green : number, blue : number, alpha = 1) : Colour {
    return rgba(((red & 255) << 16 | (green & 255) << 8 | (blue & 255)) >>> 0, alpha);
}

/** The colour's `0xRRGGBB`. */
export function colourRgb(colour : Colour) : number {
    return Math.floor(colour / RGB_SHIFT);
}

export function colourRed(colour : Colour) : number {
    return colourRgb(colour) >>> 16 & 255;
}

export function colourGreen(colour : Colour) : number {
    return colourRgb(colour) >>> 8 & 255;
}

export function colourBlue(colour : Colour) : number {
    return colourRgb(colour) & 255;
}

/** The colour's alpha, 0 to 1. */
export function colourAlpha(colour : Colour) : number {
    return (colour % RGB_SHIFT) / ALPHA_STEPS;
}

/** The colours named in the client's CSS strings, by name. */
const NAMED = new Map<string, Colour>([
    ['white', rgb(0xffffff)],
    ['black', rgb(0x000000)],
    ['transparent', rgba(0x000000, 0)],
]);

const HEX = /^#([0-9a-f]{3,8})$/i;
const FUNCTION = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i;

function parse(text : string) : Colour {
    const named = NAMED.get(text.trim().toLowerCase());
    if (named !== undefined) return named;
    const hex = HEX.exec(text.trim());
    if (hex !== null) {
        let digits = hex[1];
        if (digits.length === 3 || digits.length === 4) digits = digits.replace(/./g, (digit) => digit + digit);
        if (digits.length === 6) return rgb(Number.parseInt(digits, 16));
        if (digits.length === 8) return rgba(Number.parseInt(digits.slice(0, 6), 16), Number.parseInt(digits.slice(6), 16) / 255);
    }
    const call = FUNCTION.exec(text.trim());
    if (call !== null) {
        const alphaText = call[4];
        const alpha = alphaText === undefined ? 1 : alphaText.endsWith('%') ? Number(alphaText.slice(0, -1)) / 100 : Number(alphaText);
        return channels(Math.round(Number(call[1])), Math.round(Number(call[2])), Math.round(Number(call[3])), alpha);
    }
    throw new Error(`Not a colour the draw list reads: ${text}`);
}

/** The most CSS colours kept parsed before the cache starts again (a colour worked out as text each frame would grow it). */
const MAX_PARSED = 1024;
const parsed = new Map<string, Colour>();

/**
 * A CSS colour as the client writes them (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(…)`, `rgba(…)`, `white`,
 * `black`, `transparent`) as a Colour, parsed once and kept. For call sites that already hold a string;
 * new code writes `rgb(…)`/`rgba(…)`.
 */
export function cssColour(text : string) : Colour {
    let colour = parsed.get(text);
    if (colour === undefined) {
        colour = parse(text);
        if (parsed.size >= MAX_PARSED) parsed.clear();
        parsed.set(text, colour);
    }
    return colour;
}

const HEX_DIGITS = 6;
const ALPHA_PLACES = 1e6;

/**
 * A colour given as four floats (0 to 1, straight) as CSS writes it back: `#rrggbb` when opaque,
 * `rgba(r, g, b, a)` otherwise, as a browser serialises a fill style. For a canvas executor.
 */
export function cssOf(red : number, green : number, blue : number, alpha : number) : string {
    const r = Math.round(red * 255), g = Math.round(green * 255), b = Math.round(blue * 255);
    if (alpha >= 1) return `#${(r << 16 | g << 8 | b).toString(16).padStart(HEX_DIGITS, '0')}`;
    return `rgba(${r}, ${g}, ${b}, ${Math.round(Math.max(alpha, 0) * ALPHA_PLACES) / ALPHA_PLACES})`;
}

/** A Colour as CSS, as `cssOf` writes it. */
export function colourCss(colour : Colour) : string {
    return cssOf(colourRed(colour) / 255, colourGreen(colour) / 255, colourBlue(colour) / 255, colourAlpha(colour));
}
