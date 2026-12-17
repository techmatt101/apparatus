import { context2d } from '../render/canvas2d';
import type { TextureLookup } from '../render/Texture';

/** What a game's debug view draws, over the world and then over the screen, from its frame `F`. */
export interface DebugLayers<F> {
    /** Draws over the world, in world units, under the camera's matrix with the shake, as the frame was drawn. */
    drawWorld(ctx : CanvasRenderingContext2D, textures : TextureLookup, frame : F) : void;
    /** Draws over the screen, `width` by `height` CSS pixels, at the pixel ratio. */
    drawScreen(ctx : CanvasRenderingContext2D, width : number, height : number, textures : TextureLookup, frame : F) : void;
}

/**
 * A game's debug view on a canvas of its own: a transparent 2D canvas stacked over the game's, the same size and pixel ratio, taking
 * no touches. A game makes one only while its debug view has something to show, and takes it off the page when it hasn't, so a game
 * with none on has no second canvas. It's cleared and drawn afresh each frame: over the world under the camera's matrix with
 * the shake, as the frame was drawn, then over the screen at the pixel ratio (`DebugLayers`).
 */
export class DebugOverlay<F> {
    readonly #debug : DebugLayers<F>;
    readonly #canvas : HTMLCanvasElement;
    readonly #ctx : CanvasRenderingContext2D;

    /** Stacks its canvas straight over the game's. */
    constructor(game : HTMLCanvasElement, debug : DebugLayers<F>) {
        this.#debug = debug;
        const canvas = this.#canvas = document.createElement('canvas');
        canvas.className = 'debug-overlay';
        canvas.style.cssText = 'position:fixed;top:0;left:0;display:block;pointer-events:none;';
        game.after(canvas);
        this.#ctx = context2d(canvas);
        this.fit(game);
    }

    /** Exactly over the game's canvas: the same pixels and the same size on the page. */
    fit(game : HTMLCanvasElement) {
        const canvas = this.#canvas;
        canvas.width = game.width;
        canvas.height = game.height;
        canvas.style.width = game.style.width;
        canvas.style.height = game.style.height;
    }

    /**
     * Draws the debug view over the frame just painted: `world` is the matrix the world was drawn under (`Renderer.worldMatrix`),
     * `ratio` the canvas pixels to a CSS pixel, and the screen `width` by `height` CSS pixels.
     */
    paint(frame : F, world : ArrayLike<number>, ratio : number, width : number, height : number, textures : TextureLookup) {
        const debug = this.#debug;
        const ctx = this.#ctx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
        ctx.setTransform(world[0], world[1], world[2], world[3], world[4], world[5]);
        debug.drawWorld(ctx, textures, frame);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        debug.drawScreen(ctx, width, height, textures, frame);
    }

    /** Takes its canvas off the page. */
    remove() {
        this.#canvas.remove();
    }
}
