import { CHUNK_SIZE } from '../../contract/world/constants';

/**
 * How finely art painted ahead of time is painted, in canvas pixels to a world pixel: sprites (and
 * anything else drawn upright among them) at one, the chunks' pictures of the world at the other.
 * The game's shell sets them to match the screen; left alone, they're what they always were, so
 * tests and anything without a screen are as they were.
 */
let sprites = 2;
let chunks = 1;

export function spriteResolution() : number {
    return sprites;
}

export function chunkResolution() : number {
    return chunks;
}

export function setArtResolution(sprite : number, chunk : number) {
    sprites = sprite;
    chunks = chunk;
}

/**
 * Canvas pixels to a world pixel in a chunk's picture, from its size: what it was painted at, which
 * may not be what's set now (the old pictures are still about while the new ones are painted).
 */
export function chunkPictureResolution(picture : { width : number }) : number {
    return picture.width / CHUNK_SIZE;
}
