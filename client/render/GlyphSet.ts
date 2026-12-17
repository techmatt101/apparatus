import { context2d, createCanvas } from './canvas2d';
import type { CanvasText } from './canvasText';
import type { Colour } from './draw/colour';
import type { DrawList } from './draw/DrawList';
import { isPictureReady } from './PictureGate';
import { spriteResolution } from './resolution';
import { isDescribing } from './spriteCache';
import { Texture } from './Texture';
import { noteUsed, paintRecorded, recordPicture } from '../paint/pictureRecords';
import { type PictureRequest, requestText } from '../paint/PictureRequest';

/*
 * A number that changes (a count, `4/10`, a clock) drawn glyph by glyph: each glyph a set uses (the digits
 * and the few marks round them) is painted once, in one look, into a picture of its own, its advance
 * measured; a run of them is placed by those advances. A clock counting down draws new numbers from the
 * same few pictures and paints, and uploads, nothing. A whole line of words is a `TextPictures` picture instead.
 *
 * An outlined look draws every glyph's outline first and every fill over them, as a canvas strokes a line of
 * text and then fills it. A glyph that's an emoji is drawn as `text` draws it (an icon of the game's), with
 * no outline. The pictures are made again when the sprites' resolution changes.
 *
 * A set is one request (`request`, plain data: its look and glyphs), which brings every glyph's pictures with each one's
 * advance and left (`Texture.measures`). On the game's page they're only described until they come from the paint
 * worker: till then a run has no width and draws nothing. Where pictures are painted they're painted as they're made.
 */

/** Where a run is set against its x. */
export enum GlyphAlign { LEFT, CENTRE, RIGHT }

/** Where a run is set against its y: as a canvas's `alphabetic` or `middle` baseline. */
export enum GlyphBaseline { ALPHABETIC, MIDDLE }

const BASELINES : readonly CanvasTextBaseline[] = [/* GlyphBaseline.ALPHABETIC */ 'alphabetic', /* GlyphBaseline.MIDDLE */ 'middle'];
/** How far across a run its x is, by GlyphAlign: the run starts this share of its width to the left. */
const ALIGN_SHARE : readonly number[] = [/* GlyphAlign.LEFT */ 0, /* GlyphAlign.CENTRE */ 0.5, /* GlyphAlign.RIGHT */ 1];

const FONT_SIZE = /(\d*\.?\d+)px/;
/** A tiny look is painted at this size and scaled down, as `tinyText` does, out of reach of a browser's smallest font. */
const SAFE_FONT_SIZE = 48;
/** How far above and below the baseline a glyph's picture reaches, against the font's size: room for any baseline. */
const REACH_UP = 1.2;
const REACH_DOWN = 0.7;
const EMOJI = /\p{Extended_Pictographic}/u;
/** No tint: a tint's alpha of 0. */
const NO_TINT = 0;
const VARIATION_SELECTOR = 0xfe0f;
/** Whole pixels enough for so many, never one more for a sum's rounding. */
const wholePixels = (pixels : number) => Math.ceil(pixels - 1e-6);

/** How a set's glyphs look. */
export class GlyphLook {
    constructor(
        /** A CSS font (`'800 12px "Baloo 2", system-ui, sans-serif'`). */
        readonly font : string,
        readonly ink : string,
        readonly baseline : GlyphBaseline = GlyphBaseline.ALPHABETIC,
        /** The outline drawn under the letters, `outlineWidth` wide (none at 0). */
        readonly outline : string = '',
        readonly outlineWidth : number = 0,
        /** Whether the outline's corners are round (a canvas's `lineJoin`), or mitred. */
        readonly roundJoins : boolean = true,
        /** Painted large and scaled down (`tinyText`), for a font a browser might blow up. */
        readonly tiny : boolean = false,
    ) {}
}

/** One glyph: its pictures, and (from its fill's size and measures) its advance and box round where it's set (on the baseline, at its left). */
class Glyph {
    fill : Texture | null = null;
    outline : Texture | null = null;

    constructor(readonly text : string, readonly isEmoji : boolean) {}

    get advance() : number {
        const fill = this.fill;
        return fill === null || !fill.isSized ? 0 : fill.measures[0];
    }

    get left() : number {
        const fill = this.fill;
        return fill === null || !fill.isSized ? 0 : fill.measures[1];
    }

    get width() : number {
        const fill = this.fill;
        return fill === null || !fill.isSized ? 0 : fill.width;
    }
}

export class GlyphSet {
    readonly look : GlyphLook;
    /** What makes every glyph's pictures, as plain data. */
    readonly request : PictureRequest;
    readonly #requestText : string;
    readonly #glyphs : Glyph[];
    readonly #byText = new Map<string, number>();
    /** Each glyph by its first code point, for `addText`. */
    readonly #byCode = new Map<number, number>();
    /** Each digit's glyph, by its value, or -1 where the set has none. */
    readonly #digits = new Int32Array(10).fill(-1);
    readonly #text : CanvasText | null;
    readonly #size : number;
    readonly #top : number;
    readonly #height : number;
    /** How tall each picture is drawn: its height rounded up to whole pixels at the resolution it was painted at. */
    #pictureHeight = 0;
    /** The run being put together, as glyph indices. */
    #run = new Int32Array(16);
    #length = 0;
    #resolution = 0;
    #scratch : CanvasRenderingContext2D | null = null;
    /** How many glyph pictures have been painted, all told. */
    painted = 0;

    /** A set of these glyphs (each a character, or an emoji `text` draws as an icon) in this look, made by `request`. */
    constructor(look : GlyphLook, glyphs : readonly string[], text : CanvasText | null, request : PictureRequest) {
        this.look = look;
        this.#text = text;
        this.request = request;
        this.#requestText = requestText(request);
        this.#glyphs = glyphs.map((glyph) => new Glyph(glyph, EMOJI.test(glyph)));
        for (let i = 0; i < glyphs.length; i++) {
            this.#byText.set(glyphs[i], i);
            this.#byCode.set(glyphs[i].codePointAt(0)!, i);
            const digit = glyphs[i].length === 1 ? glyphs[i].charCodeAt(0) - 48 : -1;
            if (digit >= 0 && digit <= 9) this.#digits[digit] = i;
        }
        this.#size = Number(FONT_SIZE.exec(look.font)?.[1] ?? SAFE_FONT_SIZE);
        const pad = look.outlineWidth / 2 + 1;
        this.#top = -this.#size * REACH_UP - pad;
        this.#height = this.#size * (REACH_UP + REACH_DOWN) + pad * 2;
    }

    /** Starts a run afresh. */
    begin() : this {
        this.#length = 0;
        return this;
    }

    /** Adds a glyph of the set to the run. */
    add(glyph : string) : this {
        const index = this.#byText.get(glyph);
        if (index === undefined) throw new Error(`No glyph ${glyph} in this set`);
        this.#push(index);
        return this;
    }

    /**
     * Adds every glyph of some text the set has every glyph of (a label from a record: `🍰 4/10`), reading
     * it a code point at a time, so nothing is made; a variation selector is passed over.
     */
    addText(text : string) : this {
        for (let i = 0; i < text.length; i++) {
            const code = text.codePointAt(i)!;
            if (code > 0xffff) i++;
            if (code === VARIATION_SELECTOR) continue;
            const index = this.#byCode.get(code);
            if (index === undefined) throw new Error(`No glyph ${String.fromCodePoint(code)} in this set`);
            this.#push(index);
        }
        return this;
    }

    /** Adds a whole number's digits to the run (its size, rounded down). */
    addNumber(value : number) : this {
        let left = Math.floor(Math.abs(value));
        let digits = 1;
        for (let rest = left; rest >= 10; rest = Math.floor(rest / 10)) digits++;
        const from = this.#length;
        for (let k = 0; k < digits; k++) this.#push(0);
        for (let k = digits - 1; k >= 0; k--) {
            const index = this.#digits[left % 10];
            if (index < 0) throw new Error(`No glyph ${left % 10} in this set`);
            this.#run[from + k] = index;
            left = Math.floor(left / 10);
        }
        return this;
    }

    /** How wide the run is, unscaled (0 while its glyphs' pictures haven't come). */
    width() : number {
        if (!this.#isReady()) return 0;
        let width = 0;
        for (let k = 0; k < this.#length; k++) width += this.#glyphs[this.#run[k]].advance;
        return width;
    }

    /** Every glyph made, and each a picture of the request running now (where pictures are painted: see client/paint). */
    touch() {
        this.#fresh();
        for (let i = 0; i < this.#glyphs.length; i++) {
            const glyph = this.#glyphs[i];
            if (glyph.fill !== null) noteUsed(glyph.fill);
            if (glyph.outline !== null) noteUsed(glyph.outline);
        }
    }

    /** Whether every glyph of the run has its picture: asking asks for the set's. */
    #isReady() : boolean {
        this.#fresh();
        for (let k = 0; k < this.#length; k++) {
            const fill = this.#glyphs[this.#run[k]].fill;
            if (fill !== null && !isPictureReady(fill)) return false;
        }
        return true;
    }

    /**
     * Draws the run on its baseline at y, set against x as `align` says, scaled about (x, y), faded by
     * `alpha` and tinted (a white look drawn in any colour) if `tint` is given.
     */
    draw(list : DrawList, x : number, y : number, align : GlyphAlign = GlyphAlign.CENTRE, scale = 1, alpha = 1, tint : Colour = NO_TINT) {
        if (!this.#isReady()) return;
        const start = x - this.width() * scale * ALIGN_SHARE[align];
        if (this.look.outlineWidth > 0) this.#drawPass(list, start, y, scale, alpha, tint, true);
        this.#drawPass(list, start, y, scale, alpha, tint, false);
    }

    #drawPass(list : DrawList, start : number, y : number, scale : number, alpha : number, tint : Colour, outlines : boolean) {
        const top = y + this.#top * scale;
        let at = start;
        for (let k = 0; k < this.#length; k++) {
            const glyph = this.#glyphs[this.#run[k]];
            const picture = outlines ? glyph.outline : glyph.fill;
            if (picture !== null) {
                const edit = list.sprite(picture, at + glyph.left * scale, top, glyph.width * scale, glyph.fill!.height * scale);
                if (alpha !== 1) edit.alpha(alpha);
                if (tint !== NO_TINT) edit.tint(tint);
            }
            at += glyph.advance * scale;
        }
    }

    #push(index : number) {
        if (this.#length === this.#run.length) {
            const grown = new Int32Array(this.#run.length * 2);
            grown.set(this.#run);
            this.#run = grown;
        }
        this.#run[this.#length++] = index;
    }

    /**
     * Makes every glyph's pictures, the first time and whenever the resolution changes: each recorded under its key with the
     * set's request, and painted now unless this page only describes.
     */
    #fresh() {
        const resolution = spriteResolution();
        if (resolution === this.#resolution) return;
        this.#resolution = resolution;
        this.#pictureHeight = wholePixels(this.#height * resolution) / resolution;
        for (let i = 0; i < this.#glyphs.length; i++) {
            const glyph = this.#glyphs[i];
            glyph.fill = this.#made(glyph, i, false, resolution);
            glyph.outline = this.look.outlineWidth > 0 && !glyph.isEmoji ? this.#made(glyph, i, true, resolution) : null;
        }
    }

    /** A glyph's fill or outline, described, recorded and (where pictures are painted) painted now. */
    #made(glyph : Glyph, index : number, outline : boolean, resolution : number) : Texture {
        const texture = new Texture(null, 0, 0);
        texture.isSized = false;
        texture.describeBy(() => paintRecorded(texture, () => this.#paint(glyph, texture, outline, resolution)));
        recordPicture(`glyphs:${this.#requestText}:${index}:${outline ? 'outline' : 'fill'}:${resolution}`, texture, this.request);
        if (!isDescribing()) void texture.img;
        return texture;
    }

    /** How much smaller it's drawn than it's painted: a tiny look's scale. */
    #shrink() : number {
        return this.look.tiny ? this.#size / SAFE_FONT_SIZE : 1;
    }

    #setUp(ctx : CanvasRenderingContext2D) {
        const look = this.look;
        ctx.font = look.tiny ? look.font.replace(FONT_SIZE, `${SAFE_FONT_SIZE}px`) : look.font;
        ctx.textAlign = 'left';
        ctx.textBaseline = BASELINES[look.baseline];
        ctx.fillStyle = look.ink;
        if (look.outlineWidth > 0) {
            ctx.strokeStyle = look.outline;
            ctx.lineWidth = look.outlineWidth;
            if (look.roundJoins) ctx.lineJoin = 'round';
        }
    }

    #measure(ctx : CanvasRenderingContext2D, glyph : Glyph) : number {
        const text = this.#text;
        return glyph.isEmoji && text !== null ? text.measureCanvasText(ctx, glyph.text) : ctx.measureText(glyph.text).width;
    }

    /** A glyph's fill or outline, measured and painted: its texture given its size, and its advance and left as measures. */
    #paint(glyph : Glyph, into : Texture, outline : boolean, resolution : number) : HTMLCanvasElement {
        const scratch = this.#scratch ??= context2d(createCanvas(1, 1));
        scratch.save();
        this.#setUp(scratch);
        const advance = this.#measure(scratch, glyph) * this.#shrink();
        scratch.restore();
        const pad = this.look.outlineWidth / 2 + 1;
        // Whole pixels across, so a picture is never stretched.
        const width = wholePixels((advance + pad * 2) * resolution) / resolution;
        const canvas = createCanvas(Math.round(width * resolution), Math.round(this.#pictureHeight * resolution));
        const ctx = context2d(canvas);
        ctx.scale(resolution, resolution);
        ctx.translate(pad, -this.#top);
        const shrink = this.#shrink();
        if (shrink !== 1) ctx.scale(shrink, shrink);
        this.#setUp(ctx);
        const text = this.#text;
        if (outline) ctx.strokeText(glyph.text, 0, 0);
        else if (glyph.isEmoji && text !== null) text.fillCanvasText(ctx, glyph.text, 0, 0);
        else ctx.fillText(glyph.text, 0, 0);
        this.painted++;
        into.width = width;
        into.height = this.#pictureHeight;
        into.measures = [advance, -pad];
        into.isSized = true;
        return canvas;
    }
}
