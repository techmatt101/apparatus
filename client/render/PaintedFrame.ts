/*
 * What the renderer reads of a frame, and nothing more: the game's frame (`contract/frame/Frame.ts`) is
 * one of these, and so is a test's made by hand. The sprites are read only through `count`,
 * `firstStanding` and `at(i)`, so a list of records today can be a flat buffer read through a cursor
 * later without the renderer changing.
 */

/** One thing standing (or lying) in the world: where, which picture (a sprite reference) and how it's drawn. */
export interface SpriteDraw {
    readonly x : number;
    readonly y : number;
    readonly sprite : number;
    readonly shadowRadius : number;
    readonly flipX : boolean;
    readonly scaleX : number;
    readonly scaleY : number;
    readonly opacity : number;
    readonly offsetY : number;
    readonly raise : number;
    readonly spin : number;
    readonly tilt : number;
    readonly flash : number;
    readonly blurGhosts : number;
    readonly blurStep : number;
    /** How grey it's drawn, 0 (its own colours) to 1 (all grey), in the GPU's shader, with the GreyLook the game gives the executor. */
    readonly grey : number;
}

/** Everything standing or lying in the world, in the order drawn: the flat things first (before `firstStanding`), then everything standing. */
export interface SpriteSource {
    readonly count : number;
    readonly firstStanding : number;
    at(i : number) : SpriteDraw;
}

/** Where the camera is: what it looks at, the screen's middle (half the view, in screen pixels), the zoom and the view's top left. */
export interface ViewPose {
    readonly x : number;
    readonly y : number;
    readonly screenCentreX : number;
    readonly screenCentreY : number;
    readonly zoom : number;
    readonly left : number;
    readonly top : number;
}

/** A frame, as far as the renderer reads it. */
export interface PaintedFrame {
    readonly camera : ViewPose;
    readonly sprites : SpriteSource;
}
