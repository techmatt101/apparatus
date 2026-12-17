/**
 * Text as a canvas draws it, with each emoji in it swapped for a picture of one's own: emojis are
 * drawn differently by every device, so a line set with these draws each emoji as the glyph
 * `glyphFor` gives it, set in the line like a letter, and leaves out an emoji it gives none for.
 *
 * `createCanvasText` makes one set of the functions, with its own remembered lines: use its
 * `wrapCanvasText`, `measureCanvasText` and `fillCanvasText` in place of the context's own
 * `fillText` and `measureText` for anything that could have an emoji in it.
 */

/** Draws a picture set in a line of text in place of an emoji, centred on (x, y), `size` across. */
export type InlineGlyph = (ctx : CanvasRenderingContext2D, x : number, y : number, size : number) => void;

/** The text functions one `createCanvasText` makes, sharing their remembered lines. */
export interface CanvasText {
    /** The text with every emoji that has no glyph left out, and the gaps they'd leave closed up. */
    canvasText(text : string) : string;
    /** How wide a line of text comes out in the context's font, glyphs and all. */
    measureCanvasText(ctx : CanvasRenderingContext2D, text : string) : number;
    /**
     * Fills a line of text at (x, y) as the context's own `fillText` would (its font, colour, alignment
     * and baseline), with glyphs where its emojis are. `outlined` strokes the letters first, in
     * the context's stroke style, for words that float over a picture.
     */
    fillCanvasText(ctx : CanvasRenderingContext2D, text : string, x : number, y : number, outlined? : boolean) : void;
    /** Breaks text into lines no wider than `maxWidth` in the context's font, between words: each line is ready for `fillCanvasText`. */
    wrapCanvasText(ctx : CanvasRenderingContext2D, text : string, maxWidth : number) : string[];
}

/** One emoji, however it's put together: with a variation selector, a skin tone, or joined to others. */
const EMOJI = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}])*/gu;
const VARIATION = /️/g;
/** Stands in for an emoji being left out, until the space before it has gone too. */
const LEFT_OUT = '\u0000';
/** How big a glyph is drawn in a line of text, against the font's size: a little taller than a capital. */
const ICON_EM = 1.15;
const FONT_SIZE = /(\d*\.?\d+)px/;
const MAX_REMEMBERED = 600;

/** A run of words, or a glyph set among them. */
type Part = string | { readonly glyph : InlineGlyph };

/**
 * Makes the text functions for one table of glyphs. `glyphFor` is asked for each emoji without any
 * variation selector, and gives the glyph to draw for it, or nothing to leave it out.
 */
export function createCanvasText(glyphFor : (emoji : string) => InlineGlyph | undefined) : CanvasText {
    const partsOf = new Map<string, readonly Part[]>();
    const tidied = new Map<string, string>();
    const fontSizes = new Map<string, number>();

    function inlineGlyphFor(emoji : string) : InlineGlyph | undefined {
        return glyphFor(emoji.replace(VARIATION, ''));
    }

    function canvasText(text : string) : string {
        let tidy = tidied.get(text);
        if (tidy === undefined) {
            tidy = text.replace(EMOJI, (emoji) => inlineGlyphFor(emoji) === undefined ? LEFT_OUT : emoji)
                // oxlint-disable-next-line no-control-regex -- the NUL left where an emoji was taken out
                .replace(/ ?\u0000/g, '').replace(/ {2,}/g, ' ').trim();
            if (tidied.size >= MAX_REMEMBERED) tidied.clear();
            tidied.set(text, tidy);
        }
        return tidy;
    }

    /** A line of text as runs of words and the glyphs between them. */
    function parts(text : string) : readonly Part[] {
        let found = partsOf.get(text);
        if (found === undefined) {
            const tidy = canvasText(text);
            const made : Part[] = [];
            let from = 0;
            for (const match of tidy.matchAll(EMOJI)) {
                if (match.index > from) made.push(tidy.slice(from, match.index));
                const glyph = inlineGlyphFor(match[0]);
                if (glyph !== undefined) made.push({ glyph });
                from = match.index + match[0].length;
            }
            if (from < tidy.length) made.push(tidy.slice(from));
            found = made;
            if (partsOf.size >= MAX_REMEMBERED) partsOf.clear();
            partsOf.set(text, found);
        }
        return found;
    }

    /** How big the context's font is, in its own pixels. */
    function fontSize(ctx : CanvasRenderingContext2D) : number {
        const font = ctx.font;
        let size = fontSizes.get(font);
        if (size === undefined) {
            size = Number(FONT_SIZE.exec(font)?.[1] ?? 16);
            fontSizes.set(font, size);
        }
        return size;
    }

    function measureCanvasText(ctx : CanvasRenderingContext2D, text : string) : number {
        const line = parts(text);
        if (line.length === 1 && typeof line[0] === 'string') return ctx.measureText(line[0]).width;
        const iconSize = fontSize(ctx) * ICON_EM;
        let width = 0;
        for (let i = 0; i < line.length; i++) {
            const part = line[i];
            width += typeof part === 'string' ? ctx.measureText(part).width : iconSize;
        }
        return width;
    }

    function fillCanvasText(ctx : CanvasRenderingContext2D, text : string, x : number, y : number, outlined = false) {
        const line = parts(text);
        if (line.length === 0) return;
        if (line.length === 1 && typeof line[0] === 'string') {
            if (outlined) ctx.strokeText(line[0], x, y);
            ctx.fillText(line[0], x, y);
            return;
        }
        const size = fontSize(ctx), iconSize = size * ICON_EM;
        const align = ctx.textAlign;
        const width = measureCanvasText(ctx, text);
        let at = align === 'center' ? x - width / 2 : align === 'right' || align === 'end' ? x - width : x;
        // A glyph sits about the middle of the letters, wherever the baseline is.
        const middle = ctx.textBaseline === 'middle' ? y - size * 0.04 : ctx.textBaseline === 'top' ? y + size * 0.5 : y - size * 0.34;
        ctx.textAlign = 'left';
        for (let i = 0; i < line.length; i++) {
            const part = line[i];
            if (typeof part === 'string') {
                if (outlined) ctx.strokeText(part, at, y);
                ctx.fillText(part, at, y);
                at += ctx.measureText(part).width;
            } else {
                part.glyph(ctx, at + iconSize / 2, middle, iconSize);
                at += iconSize;
            }
        }
        ctx.textAlign = align;
    }

    function wrapCanvasText(ctx : CanvasRenderingContext2D, text : string, maxWidth : number) : string[] {
        const words = canvasText(text).split(' ');
        const lines : string[] = [];
        let line = '';
        for (let i = 0; i < words.length; i++) {
            const candidate = line === '' ? words[i] : `${line} ${words[i]}`;
            if (line !== '' && measureCanvasText(ctx, candidate) > maxWidth) {
                lines.push(line);
                line = words[i];
            } else {
                line = candidate;
            }
        }
        if (line !== '') lines.push(line);
        return lines;
    }

    return { canvasText, measureCanvasText, fillCanvasText, wrapCanvasText };
}
