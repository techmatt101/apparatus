import { context2d, createCanvas } from './canvas2d';
import type { DrawList, SpriteEdit } from './draw/DrawList';
import { isDescribing } from './spriteCache';
import { isPictureReady } from './PictureGate';
import { spriteResolution } from './resolution';
import { TRANSIENT_MOST_SIDE, TransientTexture } from './TransientTexture';
import { forgetPicture, noteUsed, paintRecorded, recordPicture } from '../paint/pictureRecords';
import { type PictureRequest, type PlainValue, requestText } from '../paint/PictureRequest';

/*
 * Words as pictures: a line someone says, a word that floats up, a sign, each painted once by a canvas (in
 * whatever look draws it) into a picture of its own and then drawn as a sprite, so a frame draws words with
 * no `fillText`. A picture is kept by what it shows, its look and its words, and handed out again while it's
 * wanted; the cache holds at most `mostPictures` of them and `mostBytes` of canvas, and past either drops
 * the one used longest ago. Pictures are `TransientTexture`s, which the GPU keeps apart from the sprites.
 *
 * Each picture is a request with plain arguments (`{ art, args: [look's name, look's arguments, words] }`): a look is
 * made again from its name and arguments where pictures are painted (`registerWordLook`). On the game's page a picture
 * is only described: its size and where it sits round its point come with it from the paint worker, and until then
 * it's not ready (`TextPicture.isReady`): whatever lays out round it draws nothing, and the words show a frame or two
 * after they're first asked for. Where pictures are painted (the worker, the tests) it's painted as it's made.
 *
 * A number that changes every frame (a count, a clock) is not words: it is drawn glyph by glyph from a set
 * painted once (`GlyphSet.ts`), so a new number makes no new picture.
 *
 * Pictures are painted as finely as sprites are (`spriteResolution()`, never so finely a side passes
 * `TRANSIENT_MOST_SIDE`), and every one is dropped, to be painted again as it's next wanted, when that resolution changes.
 */

/** A picture's box round the point it's drawn at, in world units. */
export class PictureBox {
    left = 0;
    top = 0;
    width = 0;
    height = 0;
}

/** How words are painted in one look: made once (a module's constant) and handed to `picture` by reference. */
export interface TextPictureLook {
    /** Its kind's name, registered with `registerWordLook`, and what that kind is made with: the look as plain data. */
    readonly name : string;
    readonly args : readonly PlainValue[];
    /** The box the words take round the point they're drawn at, strokes and all. `ctx` is a scratch context, its state for the look to set. */
    measure(ctx : CanvasRenderingContext2D, words : string, box : PictureBox) : void;
    /** Paints the words round (0, 0), as `measure` said they'd sit, onto a fresh canvas already scaled and moved for it. */
    paint(ctx : CanvasRenderingContext2D, words : string) : void;
}

/** Makes a look of one kind again from its arguments. */
export type WordLookMaker = (...args : readonly PlainValue[]) => TextPictureLook;

const lookMakers = new Map<string, WordLookMaker>();

/** Says how a kind of look is made from its arguments, so a picture of words can be painted from plain data. Once a name. */
export function registerWordLook(name : string, make : WordLookMaker) {
    if (lookMakers.has(name)) throw new Error(`Two word looks are named '${name}'`);
    lookMakers.set(name, make);
}

/** A look made again from its name and arguments. */
export function wordLookFrom(name : string, args : readonly PlainValue[]) : TextPictureLook {
    const make = lookMakers.get(name);
    if (make === undefined) throw new Error(`No word look is named '${name}'`);
    return make(...args);
}

/** Each look's text (its name and arguments), worked out once a look. */
const lookTexts = new WeakMap<TextPictureLook, string>();

function lookText(look : TextPictureLook) : string {
    let text = lookTexts.get(look);
    if (text === undefined) {
        text = requestText({ art: look.name, args: look.args });
        lookTexts.set(look, text);
    }
    return text;
}

/** One picture of words, and where it sits round the point it's drawn at. */
export class TextPicture {
    readonly look : TextPictureLook;
    readonly words : string;
    readonly key : string;
    readonly texture : TransientTexture;
    /** The bytes of canvas it holds where it's painted (none on the game's page). */
    bytes = 0;
    /** The pictures used just before and after it, for the cache's order. */
    newer : TextPicture | null = null;
    older : TextPicture | null = null;
    readonly #box = new PictureBox();

    constructor(look : TextPictureLook, words : string, key : string, texture : TransientTexture) {
        this.look = look;
        this.words = words;
        this.key = key;
        this.texture = texture;
    }

    /** Whether its picture and size are there: asking asks for it. Whatever lays out round it draws nothing till then. */
    get isReady() : boolean {
        return isPictureReady(this.texture);
    }

    /** Where it sits round the point it's drawn at (all 0 till it's ready). */
    get box() : PictureBox {
        const box = this.#box, texture = this.texture;
        box.left = texture.measures.length > 0 ? texture.measures[0] : 0;
        box.top = texture.measures.length > 1 ? texture.measures[1] : 0;
        box.width = texture.isSized ? texture.width : 0;
        box.height = texture.isSized ? texture.height : 0;
        return box;
    }

    /** Draws it with the point it was painted round at (x, y), scaled about that point. Hands back its options (alpha, tint). */
    draw(list : DrawList, x : number, y : number, scale = 1) : SpriteEdit {
        const box = this.box;
        return list.sprite(this.texture, x + box.left * scale, y + box.top * scale, box.width * scale, box.height * scale);
    }
}

const BYTES_PER_PIXEL = 4;

export class TextPictures {
    readonly mostPictures : number;
    readonly mostBytes : number;
    /** The art name its pictures' requests carry, registered by whoever made it with the pictures' art. */
    readonly art : string;
    readonly #byKey = new Map<string, TextPicture>();
    #newest : TextPicture | null = null;
    #oldest : TextPicture | null = null;
    #count = 0;
    #bytes = 0;
    /** How many pictures have been painted here since it was made. */
    painted = 0;
    #resolution = 0;
    #scratch : CanvasRenderingContext2D | null = null;
    readonly #measured = new PictureBox();

    constructor(mostPictures : number, mostBytes : number, art : string) {
        this.mostPictures = mostPictures;
        this.mostBytes = mostBytes;
        this.art = art;
    }

    /** How many pictures it holds. */
    get count() : number {
        return this.#count;
    }

    /** How many bytes of canvas they take. */
    get bytes() : number {
        return this.#bytes;
    }

    /** The request for the words in a look. */
    requestFor(look : TextPictureLook, words : string) : PictureRequest {
        return { art: this.art, args: [look.name, look.args, words] };
    }

    /** The words in this look: kept, or made now (painted now where pictures are painted, described on the game's page). */
    picture(look : TextPictureLook, words : string) : TextPicture {
        const resolution = spriteResolution();
        if (resolution !== this.#resolution) {
            this.forget();
            this.#resolution = resolution;
        }
        const key = `words:${lookText(look)}:${words}`;
        let picture = this.#byKey.get(key);
        if (picture === undefined) {
            picture = this.#made(look, words, key, resolution);
            this.#byKey.set(key, picture);
            this.#count++;
            this.#bytes += picture.bytes;
            this.#makeNewest(picture);
            this.#keepWithin(picture);
        } else {
            // Made before: still one of the pictures of the request running now (see client/paint).
            noteUsed(picture.texture);
            if (picture !== this.#newest) {
                this.#unlink(picture);
                this.#makeNewest(picture);
            }
        }
        return picture;
    }

    /** Every picture dropped, to be painted again as it's next wanted. */
    forget() {
        for (const picture of this.#byKey.values()) forgetPicture(picture.key, picture.texture);
        this.#byKey.clear();
        this.#newest = null;
        this.#oldest = null;
        this.#count = 0;
        this.#bytes = 0;
    }

    /** The words in order from the one used last back (for tests). */
    newestFirst() : string[] {
        const words : string[] = [];
        for (let picture = this.#newest; picture !== null; picture = picture.older) words.push(picture.words);
        return words;
    }

    /** A picture of the words, recorded with its request; painted now unless this page only describes. */
    #made(look : TextPictureLook, words : string, key : string, resolution : number) : TextPicture {
        const texture = new TransientTexture(null, 0, 0);
        texture.isSized = false;
        const picture = new TextPicture(look, words, key, texture);
        texture.describeBy(() => paintRecorded(texture, () => this.#paint(picture, resolution)));
        recordPicture(key, texture, this.requestFor(look, words));
        if (!isDescribing()) void texture.img;
        return picture;
    }

    /** Measures and paints a picture's words, giving its texture its size and where it sits round its point. */
    #paint(picture : TextPicture, resolution : number) : HTMLCanvasElement {
        const look = picture.look, words = picture.words, measured = this.#measured;
        const scratch = this.#scratch ??= context2d(createCanvas(1, 1));
        scratch.save();
        look.measure(scratch, words, measured);
        scratch.restore();
        // As fine as sprites, unless that would make a side too big for its page on the GPU.
        const fineness = Math.min(resolution, TRANSIENT_MOST_SIDE / Math.max(measured.width, measured.height, 1));
        // Whole pixels, never one more for a sum's rounding.
        const pixelsWide = Math.max(1, Math.ceil(measured.width * fineness - 1e-6)), pixelsHigh = Math.max(1, Math.ceil(measured.height * fineness - 1e-6));
        const canvas = createCanvas(pixelsWide, pixelsHigh);
        const ctx = context2d(canvas);
        ctx.scale(fineness, fineness);
        ctx.translate(-measured.left, -measured.top);
        look.paint(ctx, words);
        // The box is the whole canvas, rounded up to its pixels, so the picture is never stretched.
        const texture = picture.texture;
        texture.width = pixelsWide / fineness;
        texture.height = pixelsHigh / fineness;
        texture.measures = [measured.left, measured.top];
        texture.isSized = true;
        picture.bytes = pixelsWide * pixelsHigh * BYTES_PER_PIXEL;
        this.painted++;
        return canvas;
    }

    #makeNewest(picture : TextPicture) {
        picture.older = this.#newest;
        picture.newer = null;
        if (this.#newest !== null) this.#newest.newer = picture;
        this.#newest = picture;
        if (this.#oldest === null) this.#oldest = picture;
    }

    #unlink(picture : TextPicture) {
        if (picture.newer !== null) picture.newer.older = picture.older;
        else this.#newest = picture.older;
        if (picture.older !== null) picture.older.newer = picture.newer;
        else this.#oldest = picture.newer;
        picture.newer = null;
        picture.older = null;
    }

    /** Drops the pictures used longest ago until it's within its bounds, never the one just made. */
    #keepWithin(keep : TextPicture) {
        while ((this.#count > this.mostPictures || this.#bytes > this.mostBytes) && this.#oldest !== null && this.#oldest !== keep) {
            const dropped = this.#oldest;
            this.#unlink(dropped);
            this.#byKey.delete(dropped.key);
            forgetPicture(dropped.key, dropped.texture);
            this.#count--;
            this.#bytes -= dropped.bytes;
        }
    }
}
