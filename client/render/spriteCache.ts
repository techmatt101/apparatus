import { createCanvas, context2d } from './canvas2d';
import { Texture, type TextureSource } from './Texture';
import { spriteResolution } from './resolution';
import { noteUsed, paintRecorded, recordPicture } from '../paint/pictureRecords';

/**
 * Sprites made once and kept by key, each remembering how it is painted, so it can be painted afresh when the
 * resolution changes (`repaintSprites`), at any resolution (`paintSpriteAt`: a picture for the page's HTML), or onto any
 * canvas (`paintSprite`: the icon maker). Each is recorded with its key and the request that made it (`recordPicture`),
 * so a worker can make it again from plain data.
 *
 * Where pictures are painted (the paint worker, the tests, the galleries) a sprite is painted as it's made. The game's
 * page only describes (`describeOnly`): a sprite there is its key, size, lift and request, with no pixels, and the paint
 * worker paints it (`client/paint/PictureSupply.ts`). The board mini games alone read a sprite's pixels on the page
 * (their own canvas: see `tools/lint/canvas2d.ts`), which paints it there as it's read.
 */

/** Paints a sprite in its own units, on a context already scaled to the resolution it's wanted at. */
export type Painter = (ctx : CanvasRenderingContext2D) => void;

/** Makes a picture's pixels at a resolution (canvas pixels to a world unit). */
export type MakePixels = (resolution : number) => TextureSource;

const cache = new Map<string, Texture>();
const painters = new WeakMap<Texture, Painter>();

/** Whether this thread only describes pictures (the game's page), not paints them. */
let describes = false;

/** From now on this thread only describes pictures: the game's page, whose pictures the paint worker paints. */
export function describeOnly() {
    describes = true;
}

/** Whether this thread only describes pictures (see `describeOnly`). */
export function isDescribing() : boolean {
    return describes;
}

/** A sprite: its key, its size and lift in world units, and how to paint it in its own units. */
export function sprite(key : string, width : number, height : number, liftY : number, paint : Painter) : Texture {
    const cached = cache.get(key);
    if (cached !== undefined) {
        noteUsed(cached);
        return cached;
    }
    const texture = picture(key, width, height, liftY, (resolution) => paintAt(width, height, resolution, paint));
    painters.set(texture, paint);
    return texture;
}

/**
 * A picture kept by key, made by `make` at the sprites' resolution (a door's swing, a ruined copy): as `sprite()`, for
 * art that makes its own canvas. Described on the page; painted as it's made elsewhere.
 */
export function picture(key : string, width : number, height : number, liftY : number, make : MakePixels) : Texture {
    const cached = cache.get(key);
    if (cached !== undefined) {
        noteUsed(cached);
        return cached;
    }
    // Any picture its painting draws is one of its own pictures too, whenever it's handed back (see client/paint).
    const texture : Texture = Texture.described(width, height, liftY, () => paintRecorded(texture, () => make(spriteResolution())));
    cache.set(key, texture);
    if (describes) {
        recordPicture(key, texture);
        return texture;
    }
    // Painted now, before it's recorded, so the pictures its painting makes are recorded first, as they always were.
    void texture.img;
    recordPicture(key, texture);
    return texture;
}

function paintAt(width : number, height : number, resolution : number, paint : Painter) : HTMLCanvasElement {
    const canvas = createCanvas(width * resolution, height * resolution);
    const ctx = context2d(canvas);
    ctx.scale(resolution, resolution);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    paint(ctx);
    return canvas;
}

/**
 * Every picture made so far, let go of: each is painted again at the resolution now set when it's next asked for (the
 * same texture with a new picture, its `version` moving on). The old pictures aren't handed back for reuse.
 */
export function repaintSprites() {
    for (const texture of cache.values()) {
        if (texture.hasPixels) texture.dropPixels();
    }
}

/** Paints a sprite afresh onto a canvas at whatever scale it's been set to, crisp at any size (for the app's icons). */
export function paintSprite(ctx : CanvasRenderingContext2D, texture : Texture) {
    const paint = painters.get(texture);
    if (paint === undefined) throw new Error('paintSprite needs a texture made by sprite()');
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    paint(ctx);
    ctx.restore();
}

/**
 * A picture painted at `resolution` canvas pixels to a world unit, onto a canvas of its own: a sprite painted afresh at it,
 * or another picture's own canvas as it is (a door's swing, a ruined copy). For a picture the page shows in its HTML,
 * painted where pictures are painted.
 */
export function paintSpriteAt(texture : Texture, resolution : number) : HTMLCanvasElement {
    const paint = painters.get(texture);
    if (paint === undefined) return texture.img as HTMLCanvasElement;
    return paintAt(texture.width, texture.height, resolution, paint);
}
