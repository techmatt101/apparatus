import type { TextureSource } from '../Texture';

/**
 * What a held picture is copied from: a picture moved across from the paint worker (an `ImageBitmap`), closed by
 * whoever handed it over once its copy is done; or a canvas painted on this page, in the tests and the dev pages only.
 */
export type HeldSource = TextureSource | ImageBitmap;

/**
 * A picture whose pixels the executor holds and the CPU doesn't: handed over once, finished
 * (`DrawExecutor.hold`, which copies it and says when its canvas may go back to the pool),
 * then drawn by this object like any picture until it's let go of (`DrawExecutor.letGo`). For big
 * pictures painted once and drawn for a long while: a floor picture is about 7 MB at a phone's resolution.
 * Its size is the picture's own, in pixels.
 */
export class HeldPicture {
    constructor(readonly width : number, readonly height : number) {}
}

/**
 * A picture being handed over a strip at a time (`GpuExecutor.holdInParts`), so a big one's copy can be spread over
 * the gaps between frames: on a phone a floor picture's 7 MB takes about 20 ms copied at once, and as strips about
 * 5 ms for the first (the browser's own copy of the canvas, made once) and under 1 ms for each after. `held` is what
 * will draw it, once `isDone`: never before, as the rest of it is not there yet.
 */
export interface HeldInParts {
    readonly held : HeldPicture;
    readonly isDone : boolean;
    /** How many strips have been copied. */
    readonly copied : number;
    /** Copies the next strip. After the last, the picture's canvas is freed once the copies are done. */
    copyNext() : void;
    /** Copies every strip left, now (its chunk loaded before it was all over). */
    finish() : void;
    /** No more will be copied (it's not wanted after all): its canvas is freed once the copies made so far are done. */
    stop() : void;
}
