import { Texture } from './Texture';

/**
 * A picture made and dropped as it's wanted (a line of words: see `TextPictures.ts`), where a sprite is made
 * once and kept. The GPU keeps one in pages of their own that start again when full (`SpriteAtlas`, made
 * bounded), never in the sprites' atlas, which never frees a place.
 */
export class TransientTexture extends Texture {}

/** How many pixels square the GPU's pages of transient pictures are. */
export const TRANSIENT_PAGE = 1024;
/** How many of those pages the GPU keeps (16 MB): past them, it starts again (see `SpriteAtlas`). */
export const TRANSIENT_PAGES = 4;
/** The most pixels a transient picture is on a side: a page less the gutter round it, so any one fits. */
export const TRANSIENT_MOST_SIDE = TRANSIENT_PAGE - 4;
