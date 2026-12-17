import { SpriteInstance } from './SpriteInstance';

/**
 * How many numbers each sprite takes when a frame's sprites cross the WebAssembly module's edge as numbers (the module
 * writes them, the page reads them where they lie in its memory): one place for each field of `SpriteInstance`, in
 * the order below. The one count both sides use.
 */
export const SPRITE_STRIDE : i32 = 16;

/** Writes `sprite` into `out` at `at`, SPRITE_STRIDE numbers. */
export function writeSprite(sprite : SpriteInstance, out : Float64Array, at : i32) : void {
    out[at] = sprite.x;
    out[at + 1] = sprite.y;
    out[at + 2] = sprite.sprite;
    out[at + 3] = sprite.shadowRadius;
    out[at + 4] = sprite.flipX ? 1 : 0;
    out[at + 5] = sprite.scaleX;
    out[at + 6] = sprite.scaleY;
    out[at + 7] = sprite.opacity;
    out[at + 8] = sprite.offsetY;
    out[at + 9] = sprite.raise;
    out[at + 10] = sprite.spin;
    out[at + 11] = sprite.tilt;
    out[at + 12] = sprite.flash;
    out[at + 13] = sprite.blurGhosts;
    out[at + 14] = sprite.blurStep;
    out[at + 15] = sprite.grey;
}

/** Reads the sprite written at `at` in `numbers` (see writeSprite) into `sprite`. */
export function readSprite(numbers : Float64Array, at : i32, sprite : SpriteInstance) : void {
    sprite.x = numbers[at];
    sprite.y = numbers[at + 1];
    sprite.sprite = numbers[at + 2];
    sprite.shadowRadius = numbers[at + 3];
    sprite.flipX = numbers[at + 4] !== 0;
    sprite.scaleX = numbers[at + 5];
    sprite.scaleY = numbers[at + 6];
    sprite.opacity = numbers[at + 7];
    sprite.offsetY = numbers[at + 8];
    sprite.raise = numbers[at + 9];
    sprite.spin = numbers[at + 10];
    sprite.tilt = numbers[at + 11];
    sprite.flash = numbers[at + 12];
    sprite.blurGhosts = numbers[at + 13];
    sprite.blurStep = numbers[at + 14];
    sprite.grey = numbers[at + 15];
}
