import type { Texture } from '../Texture';
import { Blend } from './Blend';
import type { CustomPayload } from './CustomPayload';
import type { DataPicture } from './DataPicture';
import type { HeldPicture } from './HeldPicture';
import { type Colour, colourAlpha, colourBlue, colourGreen, colourRed, rgba } from './colour';
import type { DrawTarget } from './DrawTarget';
import { At, BackdropAt, ClipAt, CustomAt, FanAt, FillAt, MatrixAt, Op, RibbonAt, ShapeAt, SideAt, SpriteAt, StoodAt, StripAt, STRIDE, TargetAt } from './DrawRecord';
import type { Effect } from './Effect';
import { Shape } from './Shape';
import { Space } from './Space';

/*
 * A frame as a list of commands, in paint order, for an executor to turn into pixels (the GPU's). Painters
 * add to it; nothing is drawn while they do.
 *
 * Every command is plain numbers in a typed array the list owns and keeps from frame to frame
 * (`reset()` empties it without letting go), so a frame builds no objects. How a record is laid out
 * is `DrawRecord.ts`; colours are numbers (`colour.ts`).
 *
 * Space: `space(Space.WORLD, ...)` says where the world begins and gives the camera's matrix once;
 * every command after it is in world units until `space(Space.SCREEN, ...)`. `push`/`pop` move, turn
 * and scale what's between them, on top of what's pushed already, worked out here and kept per command
 * as an index into `matrices` (and recorded as commands, so a canvas can save and restore round them).
 *
 * Every command is something one instanced quad (sprites, shapes, fills), a triangle fan (`fan`) or a
 * run of triangles along a line (`ribbon`, `strip`, `sideOf`) can draw: there's no path, and no text (words are pictures, `TextPictures.ts`,
 * and a changing number is a run of glyph pictures, `GlyphSet.ts`). A painter that used to say
 *
 *     ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.globalAlpha = a; ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore();
 *
 * now says `list.push...` with the same moves, or folds them into the command:
 *
 *     list.sprite(texture, x - w / 2, y - h / 2, w, h).turn(angle).alpha(a);
 *
 * Each command method hands back one editor, shared by every command and pointing at the last one
 * added, for its options: use it at once, before adding another.
 */

/** What a sprite draws: a picture, a target drawn earlier in the frame, a picture the executor holds, or a picture of numbers. */
export type Picture = Texture | DrawTarget | HeldPicture | DataPicture;

/** What the side table holds: whatever a command needs that isn't a number. */
type SideEntry = Picture | DataPicture | CustomPayload | string;

/** The options every command has. */
export interface Edit {
    /** How opaque, 0 to 1 (1 unless set). */
    alpha(alpha : number) : this;
    blend(blend : Blend) : this;
}

/** A sprite's options. */
export interface SpriteEdit extends Edit {
    /** Turned about its box's middle. */
    turn(angle : number) : this;
    /** Scaled about its box's middle (a negative scale mirrors it). */
    scale(x : number, y? : number) : this;
    /** Mirrored left to right about its box's middle. */
    flip() : this;
    /** Mixed toward a colour by that colour's alpha, keeping its own alpha (a white picture tinted to any colour). */
    tint(colour : Colour) : this;
    /** Only part of its picture, as shares of it (0 to 1 across and down), drawn into the whole box. */
    crop(x : number, y : number, width : number, height : number) : this;
    /** How grey, 0 (its own colours) to 1 (all grey). */
    grey(amount : number) : this;
    /**
     * Greyed as a mask says, in place of `grey`: each pixel as much its own colours as the mask's alpha there and
     * grey for the rest (the grey `grey` draws), the mask sampled smoothly between its pixels' middles. `x`, `y`,
     * `width`, `height` are the part of the mask laid over its box, as shares of the mask (0 to 1 across and down).
     */
    greyBy(mask : DataPicture, x : number, y : number, width : number, height : number) : this;
    /**
     * Drawn by a look a module added to the executor (`GpuExecutor.addLook`: its own pipelines, reading what it binds beside the
     * picture), in place of the executor's own: a sprite lit by a module's lights. 0 (the default) is the executor's own.
     */
    look(look : number) : this;
}

/** A stood sprite's options. */
export interface StoodEdit extends Edit {
    tint(colour : Colour) : this;
    grey(amount : number) : this;
}

/** A shape's options. */
export interface ShapeEdit extends Edit {
    /**
     * A ring dashed, or an ellipse's outline: dashes `length` long with `gap` between, starting `offset` along (as a canvas's
     * `lineDashOffset`, so a growing offset draws the pattern back along it), measured along it from its angle 0 clockwise.
     */
    dash(length : number, gap : number, offset? : number) : this;
    /** A glow's third colour, `at` (0 to 1) of the way out between its inner and outer ones. */
    middle(at : number, colour : Colour) : this;
    /** A glow's inner colour held out to `at` (0 to 1) of its radius before it begins to fade: a canvas gradient whose inner circle is that big. */
    from(at : number) : this;
    /** A disc's, ellipse's, bar's or rect's outline, `width` wide, centred on its edge (as a canvas strokes it), over its fill. */
    outline(width : number, colour : Colour) : this;
    /** A disc or wedge fading from its own colour at its middle to this at its rim (a radial gradient). */
    fadeTo(colour : Colour) : this;
}

/** A picture drawn on one side of a line's options (`DrawList.sideOf`). */
export interface SideEdit extends Edit {
    /** Only part of its picture, as shares of it (0 to 1 across and down), laid over the whole box. */
    crop(x : number, y : number, width : number, height : number) : this;
}

/** A backdrop's options. */
export interface BackdropEdit extends Edit {
    /** Only within this box (in its units, under its space and pushes, as a canvas's `fillRect` there): outside it the frame is left as it was. */
    within(x : number, y : number, width : number, height : number) : this;
}

/** The numbers of every command, growing as needed. */
class Records {
    numbers = new Float64Array(STRIDE * 256);
    count = 0;

    /** A fresh record (every number 0), and where it starts. */
    add() : number {
        if ((this.count + 1) * STRIDE > this.numbers.length) {
            const grown = new Float64Array(this.numbers.length * 2);
            grown.set(this.numbers);
            this.numbers = grown;
        }
        const offset = this.count++ * STRIDE;
        this.numbers.fill(0, offset, offset + STRIDE);
        return offset;
    }
}

function writeColour(numbers : Float64Array, at : number, colour : Colour) {
    numbers[at] = colourRed(colour) / 255;
    numbers[at + 1] = colourGreen(colour) / 255;
    numbers[at + 2] = colourBlue(colour) / 255;
    numbers[at + 3] = colourAlpha(colour);
}

/** The editor every command method hands back: see `Edit`. One per list, pointing at the last command. */
class CommandEdit implements SpriteEdit, StoodEdit, ShapeEdit, BackdropEdit, SideEdit {
    readonly #records : Records;
    /** Adds an entry to the list's side table, giving its index. */
    readonly #addSide : (entry : SideEntry) => number;
    #offset = 0;

    constructor(records : Records, addSide : (entry : SideEntry) => number) {
        this.#records = records;
        this.#addSide = addSide;
    }

    /** Points it at the record starting here. */
    at(offset : number) : this {
        this.#offset = offset;
        return this;
    }

    #set(field : number, value : number) {
        this.#records.numbers[this.#offset + field] = value;
    }

    #get(field : number) : number {
        return this.#records.numbers[this.#offset + field];
    }

    #op() : Op {
        return this.#get(At.OP);
    }

    #wrongCommand(option : string) : Error {
        return new Error(`${option} isn't an option of ${Op[this.#op()]}`);
    }

    alpha(alpha : number) : this {
        this.#set(At.ALPHA, alpha);
        return this;
    }

    blend(blend : Blend) : this {
        this.#set(At.BLEND, blend);
        return this;
    }

    turn(angle : number) : this {
        if (this.#op() !== Op.SPRITE) throw this.#wrongCommand('turn');
        this.#set(SpriteAt.TURN, angle);
        return this;
    }

    scale(x : number, y = x) : this {
        if (this.#op() !== Op.SPRITE) throw this.#wrongCommand('scale');
        this.#set(SpriteAt.SCALE_X, this.#get(SpriteAt.SCALE_X) < 0 ? -x : x);
        this.#set(SpriteAt.SCALE_Y, y);
        return this;
    }

    flip() : this {
        if (this.#op() !== Op.SPRITE) throw this.#wrongCommand('flip');
        this.#set(SpriteAt.SCALE_X, -this.#get(SpriteAt.SCALE_X));
        return this;
    }

    tint(colour : Colour) : this {
        const op = this.#op();
        if (op !== Op.SPRITE && op !== Op.STOOD) throw this.#wrongCommand('tint');
        writeColour(this.#records.numbers, this.#offset + (op === Op.SPRITE ? SpriteAt.TINT_RED : StoodAt.TINT_RED), colour);
        return this;
    }

    crop(x : number, y : number, width : number, height : number) : this {
        const op = this.#op();
        if (op !== Op.SPRITE && (op !== Op.SIDE || this.#get(At.SIDE) < 0)) throw this.#wrongCommand('crop');
        const sprite = op === Op.SPRITE;
        this.#set(sprite ? SpriteAt.CROP_X : SideAt.CROP_X, x);
        this.#set(sprite ? SpriteAt.CROP_Y : SideAt.CROP_Y, y);
        this.#set(sprite ? SpriteAt.CROP_WIDTH : SideAt.CROP_WIDTH, width);
        this.#set(sprite ? SpriteAt.CROP_HEIGHT : SideAt.CROP_HEIGHT, height);
        return this;
    }

    grey(amount : number) : this {
        const op = this.#op();
        if (op !== Op.SPRITE && op !== Op.STOOD) throw this.#wrongCommand('grey');
        this.#set(op === Op.SPRITE ? SpriteAt.GREY : StoodAt.GREY, amount);
        return this;
    }

    greyBy(mask : DataPicture, x : number, y : number, width : number, height : number) : this {
        if (this.#op() !== Op.SPRITE) throw this.#wrongCommand('greyBy');
        this.#set(SpriteAt.MASK, this.#addSide(mask));
        this.#set(SpriteAt.MASK_X, x);
        this.#set(SpriteAt.MASK_Y, y);
        this.#set(SpriteAt.MASK_WIDTH, width);
        this.#set(SpriteAt.MASK_HEIGHT, height);
        return this;
    }

    look(look : number) : this {
        if (this.#op() !== Op.SPRITE) throw this.#wrongCommand('look');
        this.#set(SpriteAt.LOOK, look);
        return this;
    }

    dash(length : number, gap : number, offset = 0) : this {
        const kind = this.#get(ShapeAt.KIND);
        if (this.#op() !== Op.SHAPE || (kind !== Shape.RING && kind !== Shape.ELLIPSE)) throw this.#wrongCommand('dash');
        const ring = kind === Shape.RING;
        this.#set(ring ? ShapeAt.P4 : ShapeAt.OUTLINE_DASH, length);
        this.#set(ring ? ShapeAt.P5 : ShapeAt.OUTLINE_GAP, gap);
        this.#set(ring ? ShapeAt.P6 : ShapeAt.OUTLINE_DASH_OFFSET, offset);
        return this;
    }

    from(at : number) : this {
        if (this.#op() !== Op.SHAPE || this.#get(ShapeAt.KIND) !== Shape.GLOW) throw this.#wrongCommand('from');
        this.#set(ShapeAt.P3, at);
        return this;
    }

    within(x : number, y : number, width : number, height : number) : this {
        if (this.#op() !== Op.BACKDROP) throw this.#wrongCommand('within');
        this.#set(BackdropAt.LEFT, x);
        this.#set(BackdropAt.TOP, y);
        this.#set(BackdropAt.WIDTH, width);
        this.#set(BackdropAt.HEIGHT, height);
        return this;
    }

    middle(at : number, colour : Colour) : this {
        if (this.#op() !== Op.SHAPE || this.#get(ShapeAt.KIND) !== Shape.GLOW) throw this.#wrongCommand('middle');
        this.#set(ShapeAt.P4, at);
        writeColour(this.#records.numbers, this.#offset + ShapeAt.COLOUR_1, colour);
        return this;
    }

    outline(width : number, colour : Colour) : this {
        const kind = this.#get(ShapeAt.KIND);
        if (this.#op() !== Op.SHAPE || (kind !== Shape.DISC && kind !== Shape.ELLIPSE && kind !== Shape.BAR && kind !== Shape.RECT)) throw this.#wrongCommand('outline');
        this.#set(ShapeAt.OUTLINE_WIDTH, width);
        writeColour(this.#records.numbers, this.#offset + ShapeAt.OUTLINE_COLOUR, colour);
        return this;
    }

    fadeTo(colour : Colour) : this {
        const kind = this.#get(ShapeAt.KIND);
        if (this.#op() !== Op.SHAPE || (kind !== Shape.DISC && kind !== Shape.WEDGE)) throw this.#wrongCommand('fadeTo');
        this.#set(ShapeAt.FADES, 1);
        writeColour(this.#records.numbers, this.#offset + ShapeAt.FADE_COLOUR, colour);
        return this;
    }
}

/** Matrices are kept as six numbers each (a, b, c, d, e, f, as a canvas's `transform`). */
const MATRIX = 6;

/** How many spaces there are (`Space`). */
const SPACES = 3;

/** The inverse of the matrix at `from` in `m` (six numbers), into `out` at `to`. */
function invertInto(m : Float64Array, from : number, out : Float64Array, to : number) {
    const a = m[from], b = m[from + 1], c = m[from + 2], d = m[from + 3], e = m[from + 4], f = m[from + 5];
    const det = a * d - b * c;
    if (det === 0) throw new Error('A matrix with no inverse');
    out[to] = d / det;
    out[to + 1] = -b / det;
    out[to + 2] = -c / det;
    out[to + 3] = a / det;
    out[to + 4] = (c * f - d * e) / det;
    out[to + 5] = (b * e - a * f) / det;
}

/** The matrix at `x` in `m` times the one at `y` in `n` (as a canvas's `transform` by the second on the first), into `out` at `to` (which may be either). */
function multiplyInto(m : Float64Array, x : number, n : Float64Array, y : number, out : Float64Array, to : number) {
    const a1 = m[x], b1 = m[x + 1], c1 = m[x + 2], d1 = m[x + 3], e1 = m[x + 4], f1 = m[x + 5];
    const a2 = n[y], b2 = n[y + 1], c2 = n[y + 2], d2 = n[y + 3], e2 = n[y + 4], f2 = n[y + 5];
    out[to] = a1 * a2 + c1 * b2;
    out[to + 1] = b1 * a2 + d1 * b2;
    out[to + 2] = a1 * c2 + c1 * d2;
    out[to + 3] = b1 * c2 + d1 * d2;
    out[to + 4] = a1 * e2 + c1 * f2 + e1;
    out[to + 5] = b1 * e2 + d1 * f2 + f1;
}

/** A frame's commands: see the top of this file. */
export class DrawList {
    readonly #records = new Records();
    readonly #edit = new CommandEdit(this.#records, (entry) => this.#addSide(entry));
    /** What the commands need that isn't a number, by index; emptied (to null) on reset so nothing is held a frame longer. */
    readonly #sides : (SideEntry | null)[] = [];
    #sideCount = 0;
    #points = new Float64Array(256);
    #pointCount = 0;
    /** Every matrix pushed this frame, composed with those under it, six numbers each; the first is no move at all. */
    #matrices = new Float64Array(MATRIX * 32);
    #matrixCount = 1;
    /** The matrices pushed and not yet popped, by index, the last on top. */
    #stack = new Int32Array(32);
    #depth = 0;
    #matrix = 0;
    #space : Space = Space.SCREEN;
    /** The space a target was begun in, to go back to at its end. */
    #outsideTarget : Space = Space.SCREEN;
    /** Each space's matrix as it was last begun this frame (six numbers a space), and whether it has been. */
    readonly #spaceMatrices = new Float64Array(MATRIX * SPACES);
    readonly #spaceGiven = [false, false, false];
    /** Room to work a matrix out in (two). */
    readonly #working = new Float64Array(MATRIX * 2);
    #clipped = false;

    constructor() {
        this.#matrices.set([1, 0, 0, 1, 0, 0]);
    }

    /** Empties the list for the next frame, keeping its arrays. */
    reset() {
        this.#records.count = 0;
        for (let i = 0; i < this.#sideCount; i++) this.#sides[i] = null;
        this.#sideCount = 0;
        this.#pointCount = 0;
        this.#matrixCount = 1;
        this.#depth = 0;
        this.#matrix = 0;
        this.#space = Space.SCREEN;
        this.#outsideTarget = Space.SCREEN;
        for (let k = 0; k < SPACES; k++) this.#spaceGiven[k] = false;
        this.#clipped = false;
    }

    // --- Building -------------------------------------------------------------------------------------------------------------------

    /** A record for a command of this kind, in the space and under the matrix now, opaque and blended normally. */
    #add(op : Op, side : SideEntry | null = null) : number {
        const offset = this.#records.add();
        const numbers = this.#records.numbers;
        numbers[offset + At.OP] = op;
        numbers[offset + At.SPACE] = this.#space;
        numbers[offset + At.MATRIX] = this.#matrix;
        numbers[offset + At.ALPHA] = 1;
        numbers[offset + At.BLEND] = Blend.NORMAL;
        numbers[offset + At.SIDE] = side === null ? -1 : this.#addSide(side);
        return offset;
    }

    #addSide(entry : SideEntry) : number {
        this.#sides[this.#sideCount] = entry;
        return this.#sideCount++;
    }

    #addPoints(points : ArrayLike<number>) : number {
        if (points.length % 2 !== 0) throw new Error('Points come as x, y pairs');
        const from = this.#pointCount;
        if (from + points.length > this.#points.length) {
            const grown = new Float64Array(Math.max(this.#points.length * 2, from + points.length));
            grown.set(this.#points);
            this.#points = grown;
        }
        for (let i = 0; i < points.length; i++) this.#points[from + i] = points[i];
        this.#pointCount += points.length;
        return from;
    }

    #writeMatrix(offset : number, a : number, b : number, c : number, d : number, e : number, f : number) {
        const numbers = this.#records.numbers;
        numbers[offset + MatrixAt.A] = a;
        numbers[offset + MatrixAt.B] = b;
        numbers[offset + MatrixAt.C] = c;
        numbers[offset + MatrixAt.D] = d;
        numbers[offset + MatrixAt.E] = e;
        numbers[offset + MatrixAt.F] = f;
    }

    /**
     * Begins a space: everything after it is in its units, `a`...`f` (as a canvas's `setTransform`) taking
     * them to the canvas's own pixels: the camera's for the world, the pixel ratio for the screen.
     */
    space(space : Space, a : number, b : number, c : number, d : number, e : number, f : number) {
        if (this.#depth > 0) throw new Error('Pop every push before changing space');
        if (this.#space === Space.TARGET) throw new Error('End the target before changing space');
        this.#space = space;
        this.#writeMatrix(this.#add(Op.SPACE), a, b, c, d, e, f);
        const at = space * MATRIX, kept = this.#spaceMatrices;
        kept[at] = a;
        kept[at + 1] = b;
        kept[at + 2] = c;
        kept[at + 3] = d;
        kept[at + 4] = e;
        kept[at + 5] = f;
        this.#spaceGiven[space] = true;
    }

    /**
     * A `push` that puts what follows, until its `pop`, in another space's units as that space was last begun this frame (the
     * world's, shake and all), from wherever it's said: a screen painter drawing something that must sit on the floor exactly.
     */
    pushSpace(space : Space) {
        if (this.#space === Space.TARGET || space === Space.TARGET) throw new Error('A target\'s space is its own');
        if (!this.#spaceGiven[space]) throw new Error(`No ${Space[space]} space begun this frame`);
        // What's pushed already (P) and the space now (S), undone: P⁻¹ S⁻¹ W, so that S P (P⁻¹ S⁻¹ W) is W.
        const working = this.#working, kept = this.#spaceMatrices;
        invertInto(kept, this.#space * MATRIX, working, 0);
        multiplyInto(working, 0, kept, space * MATRIX, working, 0);
        invertInto(this.#matrices, this.#matrix * MATRIX, working, MATRIX);
        multiplyInto(working, MATRIX, working, 0, working, 0);
        this.push(working[0], working[1], working[2], working[3], working[4], working[5]);
    }

    /** Moves, turns and scales everything until the matching `pop` by this matrix (as a canvas's `transform`), on top of what's pushed already. */
    push(a : number, b : number, c : number, d : number, e : number, f : number) {
        if (this.#depth === this.#stack.length) {
            const grown = new Int32Array(this.#stack.length * 2);
            grown.set(this.#stack);
            this.#stack = grown;
        }
        if ((this.#matrixCount + 1) * MATRIX > this.#matrices.length) {
            const grown = new Float64Array(this.#matrices.length * 2);
            grown.set(this.#matrices);
            this.#matrices = grown;
        }
        const m = this.#matrices, under = this.#matrix * MATRIX, made = this.#matrixCount * MATRIX;
        const a1 = m[under], b1 = m[under + 1], c1 = m[under + 2], d1 = m[under + 3], e1 = m[under + 4], f1 = m[under + 5];
        m[made] = a1 * a + c1 * b;
        m[made + 1] = b1 * a + d1 * b;
        m[made + 2] = a1 * c + c1 * d;
        m[made + 3] = b1 * c + d1 * d;
        m[made + 4] = a1 * e + c1 * f + e1;
        m[made + 5] = b1 * e + d1 * f + f1;
        this.#stack[this.#depth++] = this.#matrix;
        this.#matrix = this.#matrixCount++;
        this.#writeMatrix(this.#add(Op.PUSH), a, b, c, d, e, f);
    }

    /** `push` of a move to (x, y), then a turn, then a scale: a canvas's `translate`, `rotate`, `scale` in that order. */
    pushAt(x : number, y : number, turn = 0, scaleX = 1, scaleY = scaleX) {
        const cos = turn === 0 ? 1 : Math.cos(turn), sin = turn === 0 ? 0 : Math.sin(turn);
        this.push(cos * scaleX, sin * scaleX, -sin * scaleY, cos * scaleY, x, y);
    }

    /** Ends the last `push`. */
    pop() {
        if (this.#depth === 0) throw new Error('A pop with nothing pushed');
        this.#matrix = this.#stack[--this.#depth];
        this.#add(Op.POP);
    }

    /** A picture drawn into the box from (x, y), `width` by `height`: see `SpriteEdit` for its options. */
    sprite(picture : Picture, x : number, y : number, width : number, height : number) : SpriteEdit {
        const offset = this.#add(Op.SPRITE, picture);
        const numbers = this.#records.numbers;
        numbers[offset + SpriteAt.X] = x;
        numbers[offset + SpriteAt.Y] = y;
        numbers[offset + SpriteAt.WIDTH] = width;
        numbers[offset + SpriteAt.HEIGHT] = height;
        numbers[offset + SpriteAt.SCALE_X] = 1;
        numbers[offset + SpriteAt.SCALE_Y] = 1;
        numbers[offset + SpriteAt.CROP_WIDTH] = -1;
        numbers[offset + SpriteAt.MASK] = -1;
        return this.#edit.at(offset);
    }

    /**
     * A texture stood on its feet by `standUpright`'s sums (`client/render/standing.ts`):
     * its box's bottom middle at (x, footLine), turned by `angle` about a point `pivot` above its feet,
     * then scaled about its feet (a negative `scaleX` mirrors it).
     */
    stood(texture : Texture, x : number, footLine : number, angle : number, pivot : number, scaleX : number, scaleY : number) : StoodEdit {
        const offset = this.#add(Op.STOOD, texture);
        const numbers = this.#records.numbers;
        numbers[offset + StoodAt.X] = x;
        numbers[offset + StoodAt.FOOT_LINE] = footLine;
        numbers[offset + StoodAt.ANGLE] = angle;
        numbers[offset + StoodAt.PIVOT] = pivot;
        numbers[offset + StoodAt.SCALE_X] = scaleX;
        numbers[offset + StoodAt.SCALE_Y] = scaleY;
        return this.#edit.at(offset);
    }

    #shape(kind : Shape, p0 : number, p1 : number, p2 : number, p3 : number, p4 : number, p5 : number, colour : Colour) : ShapeEdit {
        const offset = this.#add(Op.SHAPE);
        const numbers = this.#records.numbers;
        numbers[offset + ShapeAt.KIND] = kind;
        numbers[offset + ShapeAt.P0] = p0;
        numbers[offset + ShapeAt.P1] = p1;
        numbers[offset + ShapeAt.P2] = p2;
        numbers[offset + ShapeAt.P3] = p3;
        numbers[offset + ShapeAt.P4] = p4;
        numbers[offset + ShapeAt.P5] = p5;
        writeColour(numbers, offset + ShapeAt.COLOUR_0, colour);
        return this.#edit.at(offset);
    }

    disc(x : number, y : number, radius : number, colour : Colour) : ShapeEdit {
        return this.#shape(Shape.DISC, x, y, radius, 0, 0, 0, colour);
    }

    ellipse(x : number, y : number, radiusX : number, radiusY : number, colour : Colour, rotation = 0) : ShapeEdit {
        return this.#shape(Shape.ELLIPSE, x, y, radiusX, radiusY, rotation, 0, colour);
    }

    /** A circle's outline, `width` wide, centred on the circle: solid unless dashed (`ShapeEdit.dash`). */
    ring(x : number, y : number, radius : number, width : number, colour : Colour) : ShapeEdit {
        return this.#shape(Shape.RING, x, y, radius, width, 0, 0, colour);
    }

    /** A share (0 to 1) of a circle's outline from the angle `start`, clockwise, with round ends. */
    arc(x : number, y : number, radius : number, width : number, start : number, share : number, colour : Colour) : ShapeEdit {
        return this.#shape(Shape.ARC, x, y, radius, width, start, share, colour);
    }

    /** A slice of a disc pointing at `angle`, reaching `halfAngle` either side of it. */
    wedge(x : number, y : number, radius : number, angle : number, halfAngle : number, colour : Colour) : ShapeEdit {
        return this.#shape(Shape.WEDGE, x, y, radius, angle, halfAngle, 0, colour);
    }

    /** A gauge: a bar from (x, y), `width` by `height`, its corners rounded `radius`, filled `share` (0 to 1) of the way along in `colour` over `back`. */
    bar(x : number, y : number, width : number, height : number, radius : number, share : number, colour : Colour, back : Colour) : ShapeEdit {
        const edit = this.#shape(Shape.BAR, x, y, width, height, radius, share, colour);
        writeColour(this.#records.numbers, (this.#records.count - 1) * STRIDE + ShapeAt.COLOUR_1, back);
        return edit;
    }

    /** A plain rectangle from (x, y), `width` by `height`, turned by `turn` about its middle (as a sprite turns). */
    rect(x : number, y : number, width : number, height : number, colour : Colour, turn = 0) : ShapeEdit {
        return this.#shape(Shape.RECT, x, y, width, height, turn, 0, colour);
    }

    /** A line from (x1, y1) to (x2, y2), `width` wide, with round ends. */
    capsule(x1 : number, y1 : number, x2 : number, y2 : number, width : number, colour : Colour) : ShapeEdit {
        return this.#shape(Shape.CAPSULE, x1, y1, x2, y2, width, 0, colour);
    }

    /** A soft round glow, `inner` at its middle fading to `outer` at `radius` (with a third colour between if given, `ShapeEdit.middle`). */
    glow(x : number, y : number, radius : number, inner : Colour, outer : Colour) : ShapeEdit {
        const edit = this.#shape(Shape.GLOW, x, y, radius, 0, -1, 1, inner);
        writeColour(this.#records.numbers, (this.#records.count - 1) * STRIDE + ShapeAt.COLOUR_2, outer);
        return edit;
    }

    /**
     * A fan from its middle (x, y) through `points` (x, y pairs, copied: a sight cone's ray ends), coloured
     * `inner` at the middle fading to `outer` at `range` from it.
     */
    fan(x : number, y : number, range : number, points : ArrayLike<number>, inner : Colour, outer : Colour) : Edit {
        if (points.length < 4) throw new Error('A fan needs two points at least');
        const from = this.#addPoints(points);
        const offset = this.#add(Op.FAN);
        const numbers = this.#records.numbers;
        numbers[offset + FanAt.X] = x;
        numbers[offset + FanAt.Y] = y;
        numbers[offset + FanAt.RANGE] = range;
        numbers[offset + FanAt.FROM] = from;
        numbers[offset + FanAt.COUNT] = points.length / 2;
        writeColour(numbers, offset + FanAt.INNER, inner);
        writeColour(numbers, offset + FanAt.OUTER, outer);
        return this.#edit.at(offset);
    }

    /**
     * A picture laid over the box from (left, top), `width` by `height`, drawn only inside an outline: `outline`'s
     * points (x, y pairs, copied) round (x, y), closed back to the first, each in sight of (x, y), as a light's
     * pool stopped by walls is. Drawn as a fan from (x, y), so it is what a canvas's clip to that outline and
     * `drawImage` into the box would paint. Outside the box the picture's edge is stretched.
     */
    fanOf(picture : Picture, x : number, y : number, outline : ArrayLike<number>, left : number, top : number, width : number, height : number) : Edit {
        if (outline.length < 6) throw new Error('An outline needs three points at least');
        const from = this.#addPoints(outline);
        const offset = this.#add(Op.FAN, picture);
        const numbers = this.#records.numbers;
        numbers[offset + FanAt.X] = x;
        numbers[offset + FanAt.Y] = y;
        numbers[offset + FanAt.FROM] = from;
        numbers[offset + FanAt.COUNT] = outline.length / 2;
        numbers[offset + FanAt.LEFT] = left;
        numbers[offset + FanAt.TOP] = top;
        numbers[offset + FanAt.WIDTH] = width;
        numbers[offset + FanAt.HEIGHT] = height;
        return this.#edit.at(offset);
    }

    /** A line `width` wide along `points` (x, y pairs, copied; a curve flattened to points by the painter), round at its joins and ends. */
    ribbon(points : ArrayLike<number>, width : number, colour : Colour) : Edit {
        if (points.length < 4) throw new Error('A ribbon needs two points at least');
        const from = this.#addPoints(points);
        const offset = this.#add(Op.RIBBON);
        const numbers = this.#records.numbers;
        numbers[offset + RibbonAt.FROM] = from;
        numbers[offset + RibbonAt.COUNT] = points.length / 2;
        numbers[offset + RibbonAt.WIDTH] = width;
        writeColour(numbers, offset + RibbonAt.COLOUR, colour);
        return this.#edit.at(offset);
    }

    /**
     * A band between two lines of points (what a canvas fills tracing out along one and back along the other: a crack with ragged
     * edges, a torn face): `points` (x, y pairs, copied) taken two at a time, a point on one edge then its partner across on the
     * other, each pair joined to the next. Both long edges antialiased; its ends are left as cut. A pair may be one point (a tip).
     */
    strip(points : ArrayLike<number>, colour : Colour) : Edit {
        if (points.length < 8 || points.length % 4 !== 0) throw new Error('A strip needs two pairs of points at least');
        const from = this.#addPoints(points);
        const offset = this.#add(Op.STRIP);
        const numbers = this.#records.numbers;
        numbers[offset + StripAt.FROM] = from;
        numbers[offset + StripAt.COUNT] = points.length / 4;
        writeColour(numbers, offset + StripAt.COLOUR, colour);
        return this.#edit.at(offset);
    }

    /**
     * A picture laid over the box from (left, top), `width` by `height` (a sprite's box), drawn only within it and only on the side of
     * a line that (nx, ny) points to (a unit vector): what a canvas's clip to the region beyond the line and a `drawImage` paint.
     * The line is `points` (x, y pairs, copied); each stretch of it is a quad out to `reach` from it, so it must run across (nx, ny)
     * and never double back. Its edge along the line is antialiased as a canvas's clip is.
     */
    sideOf(picture : Picture, points : ArrayLike<number>, nx : number, ny : number, reach : number, left : number, top : number, width : number, height : number) : SideEdit {
        const offset = this.#side(picture, points, nx, ny, reach, 0);
        const numbers = this.#records.numbers;
        numbers[offset + SideAt.LEFT] = left;
        numbers[offset + SideAt.TOP] = top;
        numbers[offset + SideAt.WIDTH] = width;
        numbers[offset + SideAt.HEIGHT] = height;
        return this.#edit.at(offset);
    }

    /**
     * One half of the frame as the last `Effect.TEAR` kept it: what lay on the side of the line (`points`, as `sideOf`'s) that (nx, ny)
     * points to, out to `reach` from it, drawn back moved `shift` that way (the line with it, in its units; the picture to whole
     * pixels, as a canvas's copy is drawn back), within the tear's box. Where it moves off the frame, nothing.
     */
    tornHalf(points : ArrayLike<number>, nx : number, ny : number, shift : number, reach : number) : Edit {
        return this.#edit.at(this.#side(null, points, nx, ny, reach, shift));
    }

    #side(picture : Picture | null, points : ArrayLike<number>, nx : number, ny : number, reach : number, shift : number) : number {
        if (points.length < 4) throw new Error('A line needs two points at least');
        const from = this.#addPoints(points);
        const offset = this.#add(Op.SIDE, picture);
        const numbers = this.#records.numbers;
        numbers[offset + SideAt.FROM] = from;
        numbers[offset + SideAt.COUNT] = points.length / 2;
        numbers[offset + SideAt.NX] = nx;
        numbers[offset + SideAt.NY] = ny;
        numbers[offset + SideAt.REACH] = reach;
        numbers[offset + SideAt.SHIFT] = shift;
        numbers[offset + SideAt.CROP_WIDTH] = -1;
        return offset;
    }

    /**
     * Keeps everything after it, until `unclip`, within the box from (x, y), `width` by `height` (in its units, under its space and
     * pushes as it begins; on the screen, the box's bounds), as a canvas's clip to a rect, whatever space or target comes between:
     * a painter gallery's cell, so a drawing as big as the house keeps to it. Begun and ended outside any push, and not inside
     * another; a backdrop keeps to its own box (`within`), and what's drawn into a target to the target.
     */
    clipTo(x : number, y : number, width : number, height : number) {
        if (this.#clipped) throw new Error('A clip inside a clip');
        if (this.#depth > 0 || this.#space === Space.TARGET) throw new Error('A clip begun inside a push or a target');
        this.#clipped = true;
        const offset = this.#add(Op.CLIP);
        const numbers = this.#records.numbers;
        numbers[offset + ClipAt.LEFT] = x;
        numbers[offset + ClipAt.TOP] = y;
        numbers[offset + ClipAt.WIDTH] = width;
        numbers[offset + ClipAt.HEIGHT] = height;
    }

    /** Ends the clip. */
    unclip() {
        if (!this.#clipped) throw new Error('An unclip with no clip');
        if (this.#depth > 0 || this.#space === Space.TARGET) throw new Error('Pop every push and end the target before an unclip');
        this.#clipped = false;
        this.#add(Op.UNCLIP);
    }

    /** The whole screen in one colour, whatever space it's in: a fade, a flash, a tint, the frame's background. */
    fill(colour : Colour) : Edit {
        const offset = this.#add(Op.FILL);
        writeColour(this.#records.numbers, offset + FillAt.COLOUR, colour);
        return this.#edit.at(offset);
    }

    /** Begins drawing into a target, in its own pixels, until `endTarget`. */
    target(target : DrawTarget) {
        if (this.#space === Space.TARGET) throw new Error('A target inside a target');
        if (this.#depth > 0) throw new Error('Pop every push before beginning a target');
        this.#outsideTarget = this.#space;
        this.#space = Space.TARGET;
        const offset = this.#add(Op.TARGET, target);
        this.#records.numbers[offset + TargetAt.WIDTH] = target.width;
        this.#records.numbers[offset + TargetAt.HEIGHT] = target.height;
    }

    /** Ends the target begun last, back in the space it was begun in. */
    endTarget() {
        if (this.#space !== Space.TARGET) throw new Error('An end to a target never begun');
        if (this.#depth > 0) throw new Error('Pop every push before ending a target');
        this.#add(Op.END_TARGET);
        this.#space = this.#outsideTarget;
    }

    /** An effect over everything drawn so far (the whole frame, or a box: `BackdropEdit.within`): what its numbers and colour are is the effect's (`Effect`). */
    backdrop(effect : Effect, p0 : number, p1 : number, p2 : number, p3 : number, colour : Colour = rgba(0, 0)) : BackdropEdit {
        const offset = this.#add(Op.BACKDROP);
        const numbers = this.#records.numbers;
        numbers[offset + BackdropAt.EFFECT] = effect;
        numbers[offset + BackdropAt.WIDTH] = -1;
        numbers[offset + BackdropAt.P0] = p0;
        numbers[offset + BackdropAt.P1] = p1;
        numbers[offset + BackdropAt.P2] = p2;
        numbers[offset + BackdropAt.P3] = p3;
        writeColour(numbers, offset + BackdropAt.COLOUR, colour);
        return this.#edit.at(offset);
    }

    /**
     * A step a module draws itself, here in the frame's order: `kind` says which module's (the executor is extended with one for
     * each kind it plays: `GpuExecutor.extend`), `payload` what it needs this frame. Said outside any target and push; what it
     * draws and where (its own targets, or the frame so far) is its own. Its log line (`payload.logLine()`) is read here, as
     * the step is recorded, and kept with it: a payload filled again for a later frame never changes what this list's log says.
     */
    custom(kind : number, payload : CustomPayload) {
        if (this.#space === Space.TARGET) throw new Error('A custom step inside a target');
        if (this.#depth > 0) throw new Error('Pop every push before a custom step');
        const offset = this.#add(Op.CUSTOM, payload);
        const numbers = this.#records.numbers;
        numbers[offset + CustomAt.KIND] = kind;
        numbers[offset + CustomAt.LOG_LINE] = this.#addSide(payload.logLine());
    }

    // --- Reading ---------------------------------------------------------------------------------------------------------------------

    /** How many commands there are. */
    get count() : number {
        return this.#records.count;
    }

    op(i : number) : Op {
        return this.number(i, At.OP);
    }

    /** A number of command `i`'s record (`field` from `DrawRecord.ts`). */
    number(i : number, field : number) : number {
        if (i < 0 || i >= this.#records.count) throw new RangeError(`No command ${i}`);
        return this.#records.numbers[i * STRIDE + field];
    }

    /** The colour kept from `field` on (four floats), as a Colour. */
    colour(i : number, field : number) : Colour {
        const red = Math.round(this.number(i, field) * 255), green = Math.round(this.number(i, field + 1) * 255), blue = Math.round(this.number(i, field + 2) * 255);
        return rgba((red << 16 | green << 8 | blue) >>> 0, this.number(i, field + 3));
    }

    #sideEntry(index : number) : SideEntry {
        const entry = index >= 0 && index < this.#sideCount ? this.#sides[index] : null;
        if (entry === null) throw new RangeError(`No side entry ${index}`);
        return entry;
    }

    /** Command `i`'s own side entry: a sprite's picture, a stood texture or a target. */
    side(i : number) : Picture {
        return this.#sideEntry(this.number(i, At.SIDE)) as Picture;
    }

    /** A custom step's payload. */
    payload(i : number) : CustomPayload {
        if (this.op(i) !== Op.CUSTOM) throw new RangeError(`Command ${i} is no custom step`);
        return this.#sideEntry(this.number(i, At.SIDE)) as CustomPayload;
    }

    /** A custom step's log line, as its payload said it when the step was recorded. */
    logLine(i : number) : string {
        if (this.op(i) !== Op.CUSTOM) throw new RangeError(`Command ${i} is no custom step`);
        return this.#sideEntry(this.number(i, CustomAt.LOG_LINE)) as string;
    }

    /** A sprite's mask (`SpriteEdit.greyBy`), or null for none. */
    mask(i : number) : DataPicture | null {
        const index = this.number(i, SpriteAt.MASK);
        return index < 0 ? null : this.#sideEntry(index) as DataPicture;
    }

    /** Every matrix pushed this frame (six numbers each, from `number(i, At.MATRIX) * 6`; the first is no move), composed with those under it. */
    get matrices() : Float64Array {
        return this.#matrices;
    }

    /** Every point a fan, ribbon, strip or side was given this frame, x, y pairs from `number(i, FanAt.FROM)`. */
    get points() : Float64Array {
        return this.#points;
    }

    /** How many entries the side table holds now (for tests). */
    get sideCount() : number {
        return this.#sideCount;
    }
}
