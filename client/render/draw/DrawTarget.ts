import { type Colour, rgb } from './colour';

/**
 * A small picture the frame draws for itself (the Castle's light map, say): drawn into between
 * `DrawList.target(it)` and `endTarget()`, then drawn with `sprite(it, ...)` like any picture. Made
 * once and kept; an executor keeps what it needs for one (a texture on the GPU) by the object, and
 * makes it again, letting go of the old, when the target is `resize`d. Each time it's begun it's
 * cleared to `clear` first: opaque black unless told otherwise (a target to multiply by must be opaque).
 */
export class DrawTarget {
    #width : number;
    #height : number;

    constructor(width : number, height : number, readonly clear : Colour = rgb(0x000000)) {
        this.#width = width;
        this.#height = height;
    }

    get width() : number {
        return this.#width;
    }

    get height() : number {
        return this.#height;
    }

    /** Changes its size: what an executor keeps for it is made again at the new size the next time it's used. */
    resize(width : number, height : number) {
        this.#width = width;
        this.#height = height;
    }
}
