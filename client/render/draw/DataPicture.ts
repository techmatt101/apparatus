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
    readonly pixels : Uint8ClampedArray;
    #version = 0;

    constructor(readonly width : number, readonly height : number) {
        this.pixels = new Uint8ClampedArray(width * height * 4);
    }

    /** How many times its pixels have been said to change since it was made. */
    get version() : number {
        return this.#version;
    }

    /** Says its pixels were written afresh, so a copy of them is out of date. */
    changed() {
        this.#version++;
    }
}
