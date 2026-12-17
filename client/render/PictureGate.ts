import type { Texture } from './Texture';
import { type SpriteBase, spriteBase } from './spriteBase';

/**
 * Says whether a picture can be drawn now, and where it stands. On the game's page it is the picture supply
 * (`client/paint/PictureSupply.ts`): a described texture is ready once the paint worker's picture of it is on the GPU,
 * and asking about one that isn't asks for it. What isn't ready isn't drawn, nor its shadow.
 */
export interface PictureGate {
    /** Whether a texture can be drawn now. If it can't, it has been asked for (once, however often this is asked). */
    isReady(texture : Texture) : boolean;
    /** Where a ready texture stands on the ground (`spriteBase`), or null where nothing is drawn. */
    baseOf(texture : Texture) : SpriteBase | null;
}

/**
 * Where pictures are painted as they're made (the tests, the galleries' own pictures): everything is ready, and where it
 * stands is measured from its pixels here.
 */
export const PAINTED_HERE : PictureGate = {
    isReady: () => true,
    baseOf: (texture) => spriteBase(texture),
};

/** What code laying out round a picture asks (see `isPictureReady`): the game's supply on its page, else every picture is ready. */
let layoutGate : PictureGate = PAINTED_HERE;

/** Sets the gate code laying out round a picture asks: the game's page sets its picture supply. */
export function setLayoutGate(gate : PictureGate) {
    layoutGate = gate;
}

/**
 * Whether a picture's size and pixels are there, for code that lays out round it (words, a glyph run) and draws nothing
 * till then. Asking about one that isn't asks for it. Where pictures are painted as they're made, every one is.
 */
export function isPictureReady(texture : Texture) : boolean {
    return layoutGate.isReady(texture) && texture.isSized;
}
