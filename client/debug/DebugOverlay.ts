import type { TextureLookup } from '../render/Texture';
import { DebugShapeAt, DebugShapeKind, type DebugShapeList } from '../../contract/frame/DebugShapeList';

const FULL_TURN = Math.PI * 2;
const HEX = 16;
const COLOUR_DIGITS = 6;
const LABEL_FONT = '11px monospace';

function cssColour(colour : number) : string {
    return `#${Math.round(colour).toString(HEX).padStart(COLOUR_DIGITS, '0')}`;
}

/**
 * Draws a sim's debug shapes (DebugShapeList) in world units, under whatever transform `ctx` has (`DebugLayers.drawWorld`'s),
 * each in its colour and alpha, lines `lineWidth` wide: circles, boxes, lines and cones stroked, dots and markers filled,
 * labels written.
 */
export function drawDebugShapes(ctx : CanvasRenderingContext2D, shapes : DebugShapeList, lineWidth = 1) {
    ctx.save();
    ctx.lineWidth = lineWidth;
    ctx.font = LABEL_FONT;
    for (let i = 0; i < shapes.count; i++) {
        const colour = cssColour(shapes.numberAt(i, DebugShapeAt.COLOUR));
        ctx.globalAlpha = shapes.numberAt(i, DebugShapeAt.ALPHA);
        ctx.strokeStyle = colour;
        ctx.fillStyle = colour;
        const a = shapes.numberAt(i, DebugShapeAt.A), b = shapes.numberAt(i, DebugShapeAt.B), c = shapes.numberAt(i, DebugShapeAt.C);
        const d = shapes.numberAt(i, DebugShapeAt.D), e = shapes.numberAt(i, DebugShapeAt.E);
        const kind : DebugShapeKind = shapes.numberAt(i, DebugShapeAt.KIND);
        ctx.beginPath();
        switch (kind) {
            case DebugShapeKind.CIRCLE:
                ctx.arc(a, b, c, 0, FULL_TURN);
                ctx.stroke();
                break;
            case DebugShapeKind.DOT:
                ctx.arc(a, b, c, 0, FULL_TURN);
                ctx.fill();
                break;
            case DebugShapeKind.BOX:
                ctx.strokeRect(a, b, c, d);
                break;
            case DebugShapeKind.LINE:
                ctx.moveTo(a, b);
                ctx.lineTo(c, d);
                ctx.stroke();
                break;
            case DebugShapeKind.CONE:
                ctx.moveTo(a, b);
                ctx.arc(a, b, c, d, e);
                ctx.closePath();
                ctx.stroke();
                break;
            case DebugShapeKind.MARKER:
                ctx.fillRect(a - c / 2, b - c / 2, c, c);
                break;
            case DebugShapeKind.LABEL:
                ctx.fillText(shapes.labels[c], a, b);
                break;
        }
    }
    ctx.restore();
}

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
        // A canvas shown, cleared and drawn every frame and never read back: drawn by the GPU, not kept in memory for
        // reading as a picture's canvas is (PICTURE_CONTEXT).
        const ctx = canvas.getContext('2d');
        if (ctx === null) throw new Error('2D canvas context is not supported');
        this.#ctx = ctx;
        this.fit(game);
    }

    /** Exactly over the game's canvas: the same pixels, the same size and the same place on the page. */
    fit(game : HTMLCanvasElement) {
        const canvas = this.#canvas;
        canvas.width = game.width;
        canvas.height = game.height;
        const box = game.getBoundingClientRect();
        canvas.style.left = `${box.left}px`;
        canvas.style.top = `${box.top}px`;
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
