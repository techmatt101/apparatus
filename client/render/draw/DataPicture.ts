/** What a data picture's pixels are. */
export enum DataFormat {
    /** Red, green, blue and alpha, a byte each, straight. */
    RGBA,
    /** One byte a pixel, read as red (0 to 1) with green and blue 0 and alpha 1: a mask (map memory, what's been seen). */
    R8,
}

function bytesPerPixel(format : DataFormat) : number {
    return format === DataFormat.R8 ? 1 : 4;
}

/** A data picture's options. */
export interface DataOptions {
    readonly format? : DataFormat;
    /**
     * Where its pixels are kept, if not in its own `pixels`: called each time they're copied (a view over a wasm module's memory, read
     * afresh as the memory may have moved; or, run as TypeScript, the array the rules write). Given with `version`.
     */
    readonly pixels? : (() => ArrayLike<number> & ArrayBufferView) | null;
    /** The version of the pixels kept elsewhere, moving on whenever they change (a chunk mask's own count). */
    readonly version? : (() => number) | null;
}

/**
 * A small picture made of numbers on the CPU: `width` by `height` pixels of red, green, blue and alpha,
 * a byte each, row by row (as a canvas's `ImageData` has them), straight (not premultiplied). Whoever
 * makes it writes its `pixels` and says so with `changed()`; an executor keeps a copy by the object and
 * copies it again whenever `version` has moved on. For a mask a sprite is greyed by (`SpriteEdit.greyBy`), or a
 * picture drawn as a sprite (the Castle's dusk's grid), a few kilobytes written as often as every frame. It's copied
 * as the list is played, not as it's built: one written twice while a list is built shows its last writing wherever
 * that list draws it.
 */
export class DataPicture {
    /** Its own pixels, written by whoever made it: empty for one whose pixels are kept elsewhere (`DataOptions.pixels`). */
    readonly pixels : Uint8ClampedArray;
    readonly format : DataFormat;
    #version = 0;
    readonly #external : (() => ArrayLike<number> & ArrayBufferView) | null;
    readonly #externalVersion : (() => number) | null;

    constructor(readonly width : number, readonly height : number, { format = DataFormat.RGBA, pixels = null, version = null } : DataOptions = {}) {
        if ((pixels === null) !== (version === null)) throw new Error('A data picture kept elsewhere says both where its pixels are and their version');
        this.format = format;
        this.#external = pixels;
        this.#externalVersion = version;
        this.pixels = new Uint8ClampedArray(pixels === null ? width * height * bytesPerPixel(format) : 0);
    }

    /** Bytes a pixel takes: four (`RGBA`) or one (`R8`). */
    get bytesPerPixel() : number {
        return bytesPerPixel(this.format);
    }

    /** Its pixels as they are now: its own, or wherever they're kept (read afresh each time: a view over wasm memory moves when it grows). */
    readPixels() : ArrayLike<number> & ArrayBufferView {
        return this.#external === null ? this.pixels : this.#external();
    }

    /** How many times its pixels have been said to change since it was made (or, kept elsewhere, the version they say). */
    get version() : number {
        return this.#externalVersion === null ? this.#version : this.#externalVersion();
    }

    /** Says its pixels were written afresh, so a copy of them is out of date. */
    changed() {
        this.#version++;
    }
}
