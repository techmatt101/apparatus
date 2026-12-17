import type { Texture } from '../render/Texture';
import { TransientTexture } from '../render/TransientTexture';
import { context2d, createCanvas } from '../render/canvas2d';
import { PackedSpot, ShelfPacker } from '../render/gpu/ShelfPacker';
import { spriteBase } from '../render/spriteBase';
import type { SheetPicture } from '../render/SheetPicture';
import { answerRequest } from './artRegistry';
import { pictureByKey } from './pictureRecords';
import type { PictureRequest } from './PictureRequest';

/**
 * A request painted onto one sheet: every picture the request makes (`answerRequest`, whatever was painted before), laid
 * side by side, each with a one-pixel gutter round it that repeats its edge (as the GPU's atlas made it with nine copies),
 * so whatever takes a picture from the sheet takes the gutter with it in one copy. With each picture comes what it is
 * (its key, its size and lift in world units), where it lies on the sheet, and where it stands (`spriteBase`, measured
 * here, where the pixels are, so no one reads them back later). What the paint worker sends back, and `LocalPainter`.
 */

/** The gutter round each picture on a sheet, in pixels. */
export const SHEET_GUTTER = 1;
/** No sheet is bigger than this on a side: past it a browser may refuse the canvas. */
export const MAX_SHEET_SIZE = 16384;

/**
 * A request's pictures on one canvas, `width` by `height` pixels; and, if any of them has a companion plane (`Texture.plane`),
 * their planes on another the same size, each at its picture's place (`planes`, else null). A plane is drawn on a 2D canvas
 * like any picture, so only its pixels that are wholly see-through or wholly opaque come through exactly (a normal map's are).
 */
export interface PaintedSheet {
    readonly canvas : HTMLCanvasElement;
    readonly planes : HTMLCanvasElement | null;
    readonly width : number;
    readonly height : number;
    readonly pictures : SheetPicture[];
}

/** A picture to lay on the sheet, and where it went. */
class Placing {
    x = 0;
    y = 0;

    constructor(readonly key : string, readonly texture : Texture) {}

    get pixelWidth() : number {
        return this.texture.sourceWidth;
    }

    get pixelHeight() : number {
        return this.texture.sourceHeight;
    }

    get isEmpty() : boolean {
        return this.pixelWidth <= 0 || this.pixelHeight <= 0;
    }
}

/** Runs a request and lays every picture it makes on one sheet (see the top of this file). Throws what the art throws. */
export function paintSheet(request : PictureRequest) : PaintedSheet {
    const keys = answerRequest(request);
    const placings : Placing[] = [];
    for (const key of keys) {
        const texture = pictureByKey(key);
        if (texture === null) throw new Error(`Running ${request.art} reached '${key}', which has no picture`);
        placings.push(new Placing(key, texture));
    }
    // Tallest first, then by key: the same sheet whatever order the art reached them in.
    placings.sort((a, b) => b.pixelHeight - a.pixelHeight || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const { width, height } = place(placings);
    const canvas = createCanvas(width, height);
    const ctx = context2d(canvas);
    let planes : HTMLCanvasElement | null = null;
    let planesCtx : CanvasRenderingContext2D | null = null;
    const pictures : SheetPicture[] = [];
    for (const placing of placings) {
        const texture = placing.texture;
        if (!placing.isEmpty) copyWithGutter(ctx, texture.img, placing.pixelWidth, placing.pixelHeight, placing.x, placing.y);
        const plane = placing.isEmpty ? null : texture.plane;
        if (plane !== null) {
            if (planesCtx === null) {
                planes = createCanvas(width, height);
                planesCtx = context2d(planes);
            }
            copyWithGutter(planesCtx, plane, placing.pixelWidth, placing.pixelHeight, placing.x, placing.y);
        }
        pictures.push({
            key: placing.key, width: texture.width, height: texture.height, liftY: texture.liftY,
            x: placing.x, y: placing.y, pixelWidth: Math.max(0, placing.pixelWidth), pixelHeight: Math.max(0, placing.pixelHeight),
            base: placing.isEmpty ? null : spriteBase(texture),
            measures: [...texture.measures], isTransient: texture instanceof TransientTexture, hasPlane: plane !== null,
        });
    }
    return { canvas, planes, width, height, pictures };
}

/**
 * Finds each picture a place on one square page of the shelf packer, starting from a page about as big as their area
 * and doubling it until they all fit; then the sheet is only as big as what was used (at least a pixel each way).
 */
function place(placings : readonly Placing[]) : { width : number; height : number } {
    const gutters = SHEET_GUTTER * 2;
    let area = 0, widest = 0, tallest = 0;
    for (const placing of placings) {
        if (placing.isEmpty) continue;
        const width = placing.pixelWidth + gutters, height = placing.pixelHeight + gutters;
        area += width * height;
        widest = Math.max(widest, width);
        tallest = Math.max(tallest, height);
    }
    let size = 64;
    while (size < widest || size < tallest || size * size < area) size *= 2;
    const spot = new PackedSpot();
    for (; size <= MAX_SHEET_SIZE; size *= 2) {
        const packer = new ShelfPacker(size);
        let usedWidth = 1, usedHeight = 1, fits = true;
        for (const placing of placings) {
            if (placing.isEmpty) continue;
            const width = placing.pixelWidth + gutters, height = placing.pixelHeight + gutters;
            if (!packer.place(width, height, spot, packer.pages === 0)) {
                fits = false;
                break;
            }
            placing.x = spot.x + SHEET_GUTTER;
            placing.y = spot.y + SHEET_GUTTER;
            usedWidth = Math.max(usedWidth, spot.x + width);
            usedHeight = Math.max(usedHeight, spot.y + height);
        }
        if (fits) return { width: usedWidth, height: usedHeight };
    }
    throw new Error(`A request's pictures don't fit one sheet of ${MAX_SHEET_SIZE} pixels a side`);
}

/**
 * Copies a picture onto the sheet with its top left at (`left`, `top`), and a gutter a pixel wide round it that repeats
 * its edge: its top and bottom rows, its left and right columns, and its four corners, each copied once more outside it.
 */
function copyWithGutter(ctx : CanvasRenderingContext2D, img : CanvasImageSource, width : number, height : number, left : number, top : number) {
    const right = left + width, bottom = top + height;
    const copy = (fromX : number, fromY : number, across : number, down : number, toX : number, toY : number) => {
        ctx.drawImage(img, fromX, fromY, across, down, toX, toY, across, down);
    };
    copy(0, 0, width, height, left, top);
    copy(0, 0, width, 1, left, top - 1);
    copy(0, height - 1, width, 1, left, bottom);
    copy(0, 0, 1, height, left - 1, top);
    copy(width - 1, 0, 1, height, right, top);
    copy(0, 0, 1, 1, left - 1, top - 1);
    copy(width - 1, 0, 1, 1, right, top - 1);
    copy(0, height - 1, 1, 1, left - 1, bottom);
    copy(width - 1, height - 1, 1, 1, right, bottom);
}
