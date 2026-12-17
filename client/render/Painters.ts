import type { DrawList } from './draw/DrawList';
import type { TextureLookup } from './Texture';

/*
 * What paints one of a game's drawings from its frame (`F`, the game's frame record): it reads only the frame and the
 * art, never the simulation, and adds its commands to the frame's draw list. The pictures sprite references stand for
 * come from `textures`. A game keeps one painter for each of its drawings, by number (`Painters`).
 */

/** Paints in the world: adds its commands to the frame's draw list, in world units. */
export interface FrameWorldPainter<F> {
    paint(list : DrawList, frame : F, textures : TextureLookup) : void;
}

/** Paints on the screen over the world: adds its commands to the frame's draw list, in CSS pixels, `width` by `height`. */
export interface FrameScreenPainter<F> {
    paint(list : DrawList, frame : F, width : number, height : number, textures : TextureLookup) : void;
}

/**
 * A painter with a clock of its own, for what only its drawing moves on (a shimmer, a cache): ticked once for every
 * frame the world steps, before it's painted; never on a repaint.
 */
export interface FrameClocked<F> {
    update(frame : F) : void;
}

/**
 * The painter for each of a game's drawings, by the drawing's number (the game's enum of them): in the world or on the
 * screen, never both, and each drawing once. `nameOf` names a drawing for the error when one is given two painters.
 * Made afresh for each game, so a painter may keep what's its own.
 */
export class Painters<F> {
    readonly world = new Map<number, FrameWorldPainter<F>>();
    readonly screen = new Map<number, FrameScreenPainter<F>>();
    /** The painters with a clock of their own, in the order added: ticked once for every frame the world steps (`tick`). */
    readonly clocked : FrameClocked<F>[] = [];
    readonly #nameOf : (drawing : number) => string;

    constructor(nameOf : (drawing : number) => string) {
        this.#nameOf = nameOf;
    }

    inWorld(drawing : number, painter : FrameWorldPainter<F>) {
        this.#add(drawing, painter);
        this.world.set(drawing, painter);
    }

    onScreen(drawing : number, painter : FrameScreenPainter<F>) {
        this.#add(drawing, painter);
        this.screen.set(drawing, painter);
    }

    /** Moves each painter's own clock on by a stepped frame. Never on a repaint. */
    tick(frame : F) {
        for (const painter of this.clocked) painter.update(frame);
    }

    #add(drawing : number, painter : FrameWorldPainter<F> | FrameScreenPainter<F>) {
        if (this.world.has(drawing) || this.screen.has(drawing)) throw new Error(`Two painters for ${this.#nameOf(drawing)}`);
        this.#clock(painter);
    }

    /** A painter with a clock of its own is ticked with the rest. */
    #clock(painter : object) {
        if ('update' in painter && !this.clocked.includes(painter as unknown as FrameClocked<F>)) this.clocked.push(painter as unknown as FrameClocked<F>);
    }
}
