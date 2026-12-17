import type { Texture } from './Texture';
import { PICTURE_CONTEXT } from './canvas2d';

/**
 * Where an upright sprite stands on the ground, in texture units: the bottom of its drawing (feet,
 * legs, the foot of a pot) and how wide it is there. Shadows go here, so they sit under what's
 * drawn rather than wherever the texture's box happens to end.
 */
export interface SpriteBase {
    /** How far right of the texture's middle the base is centred. */
    centreX : number;
    /** How far above the texture's bottom edge the lowest drawn pixel is. */
    lift : number;
    /** Half the width of the base. */
    halfWidth : number;
}

/** A pixel counts as drawn from this alpha up, so soft glows and anti-aliased edges don't. */
const SOLID_ALPHA = 128;
/** The base is the bottom slice of the drawing this deep (texture units): both feet, all the legs. */
const BASE_DEPTH = 6;

const measured = new WeakMap<Texture, SpriteBase | null>();

/** The base of a texture, measured once from its pixels, or null if they can't be read. */
export function spriteBase(texture : Texture) : SpriteBase | null {
    const known = measured.get(texture);
    if (known !== undefined) return known;
    const base = readBase(texture);
    measured.set(texture, base);
    return base;
}

function readBase(texture : Texture) : SpriteBase | null {
    const img = texture.img;
    if (!('getContext' in img)) return null;
    const { sourceWidth: width, sourceHeight: height } = texture;
    if (width <= 0 || height <= 0) return null;
    let pixels : Uint8ClampedArray;
    try {
        const ctx = img.getContext('2d', PICTURE_CONTEXT);
        if (ctx === null) return null;
        pixels = ctx.getImageData(0, 0, width, height).data;
    } catch {
        return null;
    }
    return measureBase(pixels, width, height, texture.width / width, texture.height / height);
}

/** The base from RGBA pixels, scaled from pixels to texture units. Null when nothing is drawn. */
export function measureBase(pixels : Uint8ClampedArray, width : number, height : number, scaleX : number, scaleY : number) : SpriteBase | null {
    const isSolid = (x : number, y : number) => pixels[(y * width + x) * 4 + 3] >= SOLID_ALPHA;
    let bottom = -1;
    for (let y = height - 1; y >= 0 && bottom < 0; y--) {
        for (let x = 0; x < width; x++) {
            if (isSolid(x, y)) {
                bottom = y;
                break;
            }
        }
    }
    if (bottom < 0) return null;

    const top = Math.max(0, bottom - Math.round(BASE_DEPTH / scaleY) + 1);
    let left = width, right = -1;
    for (let y = top; y <= bottom; y++) {
        for (let x = 0; x < width; x++) {
            if (!isSolid(x, y)) continue;
            if (x < left) left = x;
            if (x > right) right = x;
        }
    }
    return {
        centreX: ((left + right + 1) / 2 - width / 2) * scaleX,
        lift: (height - 1 - bottom) * scaleY,
        halfWidth: (right + 1 - left) / 2 * scaleX,
    };
}
