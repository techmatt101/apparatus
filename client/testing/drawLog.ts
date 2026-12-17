import { Blend } from '../render/draw/Blend';
import { colourCss, cssOf } from '../render/draw/colour';
import { DrawList, type Picture } from '../render/draw/DrawList';
import { At, BackdropAt, ClipAt, CustomAt, FanAt, FillAt, MatrixAt, Op, RibbonAt, ShapeAt, SideAt, SpriteAt, StoodAt, StripAt, TargetAt } from '../render/draw/DrawRecord';
import { DrawTarget } from '../render/draw/DrawTarget';
import { HeldPicture, type HeldSource } from '../render/draw/HeldPicture';
import { DataPicture } from '../render/draw/DataPicture';
import { Effect } from '../render/draw/Effect';
import { Shape } from '../render/draw/Shape';
import { Space } from '../render/draw/Space';
import type { DrawExecutor } from '../render/draw/DrawExecutor';
import type { SheetPicture } from '../render/SheetPicture';
import { Texture } from '../render/Texture';
import { standUpright, stoodLeft, stoodTop } from '../render/standing';
import { imageName, logNumber, logText } from './canvasLog';

/*
 * A draw list as lines, one per command, for a golden to hash: what the command is, its numbers (to
 * four decimal places, as `canvasLog.ts` keeps them), its colours as CSS, and anything not left as it
 * comes (alpha, blend, a sprite's options). A picture is named as `canvasLog` names a canvas drawn
 * with drawImage: by a hash of what was painted on it (a LoggingCanvas), so a change to a sprite's
 * own painting shows too.
 *
 * A painter's test logs its own commands (`listedBy`). A whole frame's log (`frameLog`, for the draw-list
 * golden) says more of what a painter's needn't, as the pictures in it are the frame's and not one painter's: a
 * target by its order in the frame, its size and the colour it's cleared to; a held picture by the hash of the
 * picture it was handed (`HeldNames`); a stood texture with the size it's stood at.
 */

/** What each held picture took, as its name in a frame's log: a hash of the picture handed to `DrawExecutor.hold`. */
export type HeldNames = ReadonlyMap<HeldPicture, string>;

/** The pictures of one frame's log: its targets in the order met, and its held pictures' names. Null for a painter's own log. */
class FrameNames {
    readonly targets : DrawTarget[] = [];

    constructor(readonly held : HeldNames) {}

    /** Which target this is in the frame: 1 for the first met, and so on. */
    target(target : DrawTarget) : number {
        const at = this.targets.indexOf(target);
        return at >= 0 ? at + 1 : this.targets.push(target);
    }
}

/** How many of a shape's eight numbers it uses, and how many colours, by Shape. */
const SHAPE_NUMBERS : readonly number[] = [
    /* Shape.DISC */ 3, /* Shape.ELLIPSE */ 5, /* Shape.RING */ 7, /* Shape.ARC */ 6, /* Shape.WEDGE */ 5, /* Shape.BAR */ 6, /* Shape.CAPSULE */ 5, /* Shape.GLOW */ 6,
    /* Shape.RECT */ 4,
];
const SHAPE_COLOURS : readonly number[] = [
    /* Shape.DISC */ 1, /* Shape.ELLIPSE */ 1, /* Shape.RING */ 1, /* Shape.ARC */ 1, /* Shape.WEDGE */ 1, /* Shape.BAR */ 2, /* Shape.CAPSULE */ 1, /* Shape.GLOW */ 3,
    /* Shape.RECT */ 1,
];

const lower = (name : string) => name.toLowerCase();

function numbersOf(list : DrawList, i : number, from : number, count : number) : string {
    const out : string[] = [];
    for (let k = 0; k < count; k++) out.push(logNumber(list.number(i, from + k)));
    return out.join(',');
}

function colourOf(list : DrawList, i : number, field : number) : string {
    return logText(cssOf(list.number(i, field), list.number(i, field + 1), list.number(i, field + 2), list.number(i, field + 3)));
}

function pictureName(picture : Picture, names : FrameNames | null) : string {
    if (picture instanceof DrawTarget) return `${names === null ? 'target' : `target#${names.target(picture)}`} ${logNumber(picture.width)}x${logNumber(picture.height)}`;
    if (picture instanceof HeldPicture) {
        const held = names === null ? undefined : names.held.get(picture);
        return `held ${held === undefined ? '' : `${held} `}${logNumber(picture.width)}x${logNumber(picture.height)}`;
    }
    if (picture instanceof DataPicture) return dataName(picture);
    return imageName(picture.img);
}

/** A stood texture: its picture, and in a frame's log the size it's stood at (its box, whatever its picture's own size). */
function stoodName(texture : Picture, names : FrameNames | null) : string {
    const name = pictureName(texture, names);
    return names === null || !(texture instanceof Texture) ? name : `${name} ${logNumber(texture.width)}x${logNumber(texture.height)}`;
}

/** A data picture, by its size and a hash of its pixels (FNV-1a), so what's written in it shows. */
function dataName(picture : DataPicture) : string {
    let hash = 0x811c9dc5;
    const pixels = picture.pixels;
    for (let i = 0; i < pixels.length; i++) hash = Math.imul(hash ^ pixels[i], 0x01000193) >>> 0;
    return `data ${picture.width}x${picture.height} ${hash.toString(16).padStart(8, '0')}`;
}

function pointsOf(list : DrawList, from : number, count : number) : string {
    const out : string[] = [];
    for (let k = 0; k < count * 2; k++) out.push(logNumber(list.points[from + k]));
    return `[${out.join(',')}]`;
}

/** Alpha and blend, where not left as they come. */
function common(list : DrawList, i : number) : string {
    let text = '';
    const alpha = list.number(i, At.ALPHA), blend : Blend = list.number(i, At.BLEND);
    if (alpha !== 1) text += ` a=${logNumber(alpha)}`;
    if (blend !== Blend.NORMAL) text += ` b=${lower(Blend[blend])}`;
    return text;
}

function tintAndGrey(list : DrawList, i : number, tint : number, grey : number) : string {
    let text = '';
    if (list.number(i, tint + 3) > 0) text += ` tint=${colourOf(list, i, tint)}`;
    if (list.number(i, grey) !== 0) text += ` grey=${logNumber(list.number(i, grey))}`;
    return text;
}

function lineOf(list : DrawList, i : number, names : FrameNames | null) : string {
    const op = list.op(i);
    switch (op) {
        case Op.SPACE:
            return `space ${lower(Space[list.number(i, At.SPACE)])} ${numbersOf(list, i, MatrixAt.A, 6)}`;
        case Op.PUSH:
            return `push ${numbersOf(list, i, MatrixAt.A, 6)}`;
        case Op.POP:
            return 'pop';
        case Op.SPRITE: {
            let text = `sprite ${pictureName(list.side(i) as Picture, names)} ${numbersOf(list, i, SpriteAt.X, 4)}`;
            if (list.number(i, SpriteAt.TURN) !== 0) text += ` turn=${logNumber(list.number(i, SpriteAt.TURN))}`;
            if (list.number(i, SpriteAt.SCALE_X) !== 1 || list.number(i, SpriteAt.SCALE_Y) !== 1) text += ` scale=${numbersOf(list, i, SpriteAt.SCALE_X, 2)}`;
            if (list.number(i, SpriteAt.CROP_WIDTH) >= 0) text += ` crop=${numbersOf(list, i, SpriteAt.CROP_X, 4)}`;
            const mask = list.mask(i);
            if (mask !== null) text += ` greyBy=${dataName(mask)} ${numbersOf(list, i, SpriteAt.MASK_X, 4)}`;
            if (list.number(i, SpriteAt.LOOK) !== 0) text += ` look=${logNumber(list.number(i, SpriteAt.LOOK))}`;
            return text + tintAndGrey(list, i, SpriteAt.TINT_RED, SpriteAt.GREY) + common(list, i);
        }
        case Op.STOOD:
            return `stood ${stoodName(list.side(i) as Picture, names)} ${numbersOf(list, i, StoodAt.X, 6)}${tintAndGrey(list, i, StoodAt.TINT_RED, StoodAt.GREY)}${common(list, i)}`;
        case Op.SHAPE: {
            const kind : Shape = list.number(i, ShapeAt.KIND);
            const colours : string[] = [];
            for (let k = 0; k < SHAPE_COLOURS[kind]; k++) colours.push(colourOf(list, i, ShapeAt.COLOUR_0 + k * 4));
            let options = '';
            if (list.number(i, ShapeAt.FADES) > 0) options += ` fade=${colourOf(list, i, ShapeAt.FADE_COLOUR)}`;
            if (list.number(i, ShapeAt.OUTLINE_WIDTH) > 0) options += ` outline=${logNumber(list.number(i, ShapeAt.OUTLINE_WIDTH))},${colourOf(list, i, ShapeAt.OUTLINE_COLOUR)}`;
            if (kind === Shape.ELLIPSE && list.number(i, ShapeAt.OUTLINE_DASH) > 0) options += ` dash=${numbersOf(list, i, ShapeAt.OUTLINE_DASH, 3)}`;
            if (kind === Shape.RECT && list.number(i, ShapeAt.P4) !== 0) options += ` turn=${logNumber(list.number(i, ShapeAt.P4))}`;
            return `shape ${lower(Shape[kind])} ${numbersOf(list, i, ShapeAt.P0, SHAPE_NUMBERS[kind])} ${colours.join(' ')}${options}${common(list, i)}`;
        }
        case Op.FAN:
            if (list.number(i, At.SIDE) >= 0) {
                return `fan of ${pictureName(list.side(i) as Picture, names)} ${numbersOf(list, i, FanAt.X, 2)} ${pointsOf(list, list.number(i, FanAt.FROM), list.number(i, FanAt.COUNT))} ` +
                    `box=${numbersOf(list, i, FanAt.LEFT, 4)}${common(list, i)}`;
            }
            return `fan ${numbersOf(list, i, FanAt.X, 3)} ${pointsOf(list, list.number(i, FanAt.FROM), list.number(i, FanAt.COUNT))} ` +
                `${colourOf(list, i, FanAt.INNER)} ${colourOf(list, i, FanAt.OUTER)}${common(list, i)}`;
        case Op.RIBBON:
            return `ribbon ${pointsOf(list, list.number(i, RibbonAt.FROM), list.number(i, RibbonAt.COUNT))} ${logNumber(list.number(i, RibbonAt.WIDTH))} ` +
                `${colourOf(list, i, RibbonAt.COLOUR)}${common(list, i)}`;
        case Op.FILL:
            return `fill ${colourOf(list, i, FillAt.COLOUR)}${common(list, i)}`;
        case Op.TARGET: {
            if (names === null) return `target ${numbersOf(list, i, TargetAt.WIDTH, 2)}`;
            const target = list.side(i) as DrawTarget;
            return `target #${names.target(target)} ${numbersOf(list, i, TargetAt.WIDTH, 2)} clear=${logText(colourCss(target.clear))}`;
        }
        case Op.END_TARGET:
            return 'end target';
        case Op.BACKDROP:
            return `backdrop ${lower(Effect[list.number(i, BackdropAt.EFFECT)])} ${numbersOf(list, i, BackdropAt.P0, 4)} ${colourOf(list, i, BackdropAt.COLOUR)}` +
                `${list.number(i, BackdropAt.WIDTH) >= 0 ? ` within=${numbersOf(list, i, BackdropAt.LEFT, 4)}` : ''}${common(list, i)}`;
        case Op.STRIP:
            return `strip ${pointsOf(list, list.number(i, StripAt.FROM), list.number(i, StripAt.COUNT) * 2)} ${colourOf(list, i, StripAt.COLOUR)}${common(list, i)}`;
        case Op.SIDE: {
            const line = `${pointsOf(list, list.number(i, SideAt.FROM), list.number(i, SideAt.COUNT))} n=${numbersOf(list, i, SideAt.NX, 2)} reach=${logNumber(list.number(i, SideAt.REACH))}`;
            if (list.number(i, At.SIDE) < 0) return `torn half ${line} shift=${logNumber(list.number(i, SideAt.SHIFT))}${common(list, i)}`;
            const crop = list.number(i, SideAt.CROP_WIDTH) >= 0 ? ` crop=${numbersOf(list, i, SideAt.CROP_X, 4)}` : '';
            const shift = list.number(i, SideAt.SHIFT) !== 0 ? ` shift=${logNumber(list.number(i, SideAt.SHIFT))}` : '';
            return `side of ${pictureName(list.side(i) as Picture, names)} ${line} box=${numbersOf(list, i, SideAt.LEFT, 4)}${crop}${shift}${common(list, i)}`;
        }
        case Op.CLIP:
            return `clip ${numbersOf(list, i, ClipAt.LEFT, 4)}`;
        case Op.UNCLIP:
            return 'unclip';
        case Op.CUSTOM:
            return `custom ${logNumber(list.number(i, CustomAt.KIND))} ${list.payload(i).logLine()}`;
    }
}

/** Every command of the list as a line, as a painter's test sees them: see the top of this file. */
export function drawLog(list : DrawList) : string[] {
    return linesOf(list, null);
}

/** Every command of a whole frame's list as a line, its pictures named as the frame's (see the top of this file). */
export function frameLog(list : DrawList, held : HeldNames) : string[] {
    return linesOf(list, new FrameNames(held));
}

/**
 * An executor that draws nothing: it writes each list it's played as a frame's lines (`frameLog`, so a data picture is named by
 * what it holds as the list is played, when an executor copies it), and names each picture it's handed to hold by what was painted
 * on it (`imageName`), at once, before its canvas goes back to the pool to be painted over.
 */
export class LoggingExecutor implements DrawExecutor {
    /** The lines of the last list played. */
    lines : readonly string[] = [];
    /** Shown each list as it's played, after its lines are written (a test reading its pictures), or null. */
    onPlay : ((list : DrawList) => void) | null = null;
    readonly #held = new Map<HeldPicture, string>();

    play(list : DrawList) {
        this.lines = frameLog(list, this.#held);
        this.onPlay?.(list);
    }

    forgetPictures() {}

    hold(picture : HeldSource) : HeldPicture {
        const held = new HeldPicture(picture.width, picture.height);
        this.#held.set(held, imageName(picture));
        return held;
    }

    /** Sheets' pictures are named by their textures' own pixels (painted here), so a sheet is let go at once. */
    takeSheet(_sheet : HeldSource, _pictures : readonly SheetPicture[], done : () => void) {
        done();
    }

    onPicturesLost : ((keys : readonly string[]) => void) | null = null;

    letGo(picture : HeldPicture | DataPicture) {
        if (picture instanceof HeldPicture) this.#held.delete(picture);
    }

    /** How many pictures it holds now. */
    get heldCount() : number {
        return this.#held.size;
    }
}

/** An executor that draws nothing and keeps the last list it was played, for a test to read back command by command. */
export class KeepingExecutor implements DrawExecutor {
    list : DrawList | null = null;

    play(list : DrawList) {
        this.list = list;
    }

    forgetPictures() {}

    hold() : HeldPicture {
        throw new Error('Holds no pictures');
    }

    letGo() {}

    takeSheet(_sheet : HeldSource, _pictures : readonly SheetPicture[], done : () => void) {
        done();
    }

    onPicturesLost : ((keys : readonly string[]) => void) | null = null;
}

function linesOf(list : DrawList, names : FrameNames | null) : string[] {
    const lines : string[] = [];
    for (let i = 0; i < list.count; i++) lines.push(lineOf(list, i, names));
    return lines;
}

/**
 * Plays the `stood` commands `paint` adds to a fresh list onto a canvas, each by `standUpright`'s sums (as the GPU's batcher stands
 * it) with its box's bottom middle on the origin they set, faded by its alpha: for the placement pins, which are written as the
 * canvas matrix a sprite lands under. Nothing else in the list is drawn.
 */
export function standOnCanvas(ctx : CanvasRenderingContext2D, paint : (list : DrawList) => void) {
    const list = new DrawList();
    paint(list);
    for (let i = 0; i < list.count; i++) {
        if (list.op(i) !== Op.STOOD) continue;
        const texture = list.side(i) as Texture;
        ctx.save();
        ctx.globalAlpha = list.number(i, At.ALPHA);
        standUpright(ctx, list.number(i, StoodAt.X), list.number(i, StoodAt.FOOT_LINE), list.number(i, StoodAt.ANGLE), list.number(i, StoodAt.PIVOT),
            list.number(i, StoodAt.SCALE_X), list.number(i, StoodAt.SCALE_Y));
        ctx.drawImage(texture.img, 0, 0, texture.sourceWidth, texture.sourceHeight, stoodLeft(texture), stoodTop(texture), texture.width, texture.height);
        ctx.restore();
    }
}

/** The lines of a fresh list once `paint` has added to it: a list painter's commands, for its test. */
export function listedBy(paint : (list : DrawList) => void) : string[] {
    const list = new DrawList();
    paint(list);
    return drawLog(list);
}

/** What a line of the log draws: its command, and a shape's kind. */
function kindOf(line : string) : string {
    const words = line.split(' ');
    return words[0] === 'shape' ? `${words[0]} ${words[1]}` : words[0];
}

/**
 * A long list's lines as runs of one kind of command, each with how many (`ribbon x12`), a picture pushed, drawn and popped
 * counting as one (`laid`): for a painter whose list is too long to hold line for line (a mood's seventy motes).
 */
export function tallied(lines : readonly string[]) : string[] {
    const kinds : string[] = [];
    for (let k = 0; k < lines.length; k++) {
        if (kindOf(lines[k]) === 'push' && k + 2 < lines.length && kindOf(lines[k + 1]) === 'sprite' && kindOf(lines[k + 2]) === 'pop') {
            kinds.push('laid');
            k += 2;
        } else {
            kinds.push(kindOf(lines[k]));
        }
    }
    const runs : string[] = [];
    let kind = '', count = 0;
    for (const next of [...kinds, '']) {
        if (next === kind) {
            count++;
            continue;
        }
        if (count > 0) runs.push(count === 1 ? kind : `${kind} x${count}`);
        kind = next;
        count = 1;
    }
    return runs;
}
