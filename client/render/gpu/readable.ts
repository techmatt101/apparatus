import type { HeldSource } from '../draw/HeldPicture';
import { PICTURE_CONTEXT } from '../canvas2d';

/**
 * A picture as `copyExternalImageToTexture` will take it. Chrome refuses a canvas that has never been given a
 * rendering context (one made blank and never painted on, as a shut secret door's picture is): such a canvas is
 * given its 2D context here, which paints nothing, so it's copied as the blank picture it is.
 */
export function readable<S extends HeldSource>(source : S) : S {
    if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) source.getContext('2d', PICTURE_CONTEXT);
    return source;
}
