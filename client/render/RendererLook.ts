import { type Colour, rgb, rgba } from './draw/colour';

/**
 * How the renderer draws what is its own to draw rather than a game's: the colour the world is filled with first, the
 * shadow under each sprite that has one, and how a shake of the screen dies away. A game gives its own to the
 * `Renderer`; the defaults are the look the renderer was first drawn with (Cake Adventure's).
 */
export class RendererLook {
    /** What the world is filled with before anything is drawn in it. */
    background : Colour = rgb(0xd7f0cb);
    shadowColour : Colour = rgba(0x96506e, 0.16);
    /** How much flatter than round a shadow is. */
    shadowFlatten : number = 0.42;
    /** How far a shadow reaches past its sprite's base on each side. */
    shadowOverhang : number = 2;
    /** Wide things (a table, say) get a long flat shadow rather than a tall oval, no deeper than this. */
    maxShadowDepth : number = 7;
    /** What's left of a shake after a 60 Hz frame. */
    shakeFade : number = 0.82;
    /** 60 Hz frames in a tenth of a second (game time), the shake fading by `shakeFade` in each. */
    shakeFadesPerTick : number = 6;
    /** A shake smaller than this stops. */
    shakeStop : number = 0.3;
}
