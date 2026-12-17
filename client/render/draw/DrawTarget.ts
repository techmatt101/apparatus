import { type Colour, rgb } from './colour';

/** What a target's pixels are kept in. */
export enum TargetFormat {
    /** The canvas's own (8 bits a channel). */
    CANVAS,
    /** A float a channel (16 bits, `rgba16float`), for sums that go past 1: light added up. */
    HALF_FLOAT,
}

/** A target's options. */
export interface TargetOptions {
    /** What its pixels are kept in (`CANVAS` unless said). */
    readonly format? : TargetFormat;
    /** Whether a stencil (8 bits, cleared to 0 each time it's begun) goes with it, for what draws into it to mark and test (none unless said). */
    readonly stencil? : boolean;
}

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

    readonly format : TargetFormat;
    readonly stencil : boolean;

    constructor(width : number, height : number, readonly clear : Colour = rgb(0x000000), { format = TargetFormat.CANVAS, stencil = false } : TargetOptions = {}) {
        this.#width = width;
        this.#height = height;
        this.format = format;
        this.stencil = stencil;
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
