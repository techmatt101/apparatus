import { releaseCanvas } from '../render/canvas2d';
import type { HeldSource } from '../render/draw/HeldPicture';

/** A floor picture as it comes back from where it was painted: the picture, or why there's none. */
export interface FloorAnswer {
    /** A picture moved across from the paint worker, or a canvas painted here by a `LocalPainter` (tests, dev pages); null if it failed. */
    readonly picture : HeldSource | null;
    /** Its companion plane (normals), the same size, for a game whose floors are lit by their normals; none if not given. */
    readonly plane? : HeldSource | null;
    /** How long painting it took where it was painted (ms). */
    readonly ms : number;
    readonly error : string | null;
}

/**
 * Where floor pictures are painted (the paint worker, or a `LocalPainter` in the tests): asked for a chunk's look (`L`,
 * the game's), answered once with its picture, later or at once. A cancelled ask is never answered.
 */
export interface FloorSource<L> {
    ask(look : L, priority : number, answered : (answer : FloorAnswer) => void) : number;
    cancel(id : number) : void;
}

/** Priorities, lower sooner: a secret room opening, then the chunks in view, then those round it by how far off they are (in chunks, added). */
export const REPAINT_PRIORITY = 0;
export const IN_VIEW_PRIORITY = 1;

/**
 * What became of the floors asked for, all told, for the hitch readout (which keeps one from level to level): how many
 * were asked for, came, were cancelled, failed (each asked again once; none in a healthy run), and how long they took to
 * paint there and from asking to coming (ms).
 */
export class FloorCounts {
    asked = 0;
    arrived = 0;
    cancelled = 0;
    failed = 0;
    /** Floors let go of as their chunk went far from the screen (asked again if it comes back). */
    letGo = 0;
    paintMs = 0;
    paintMsWorst = 0;
    roundTripMs = 0;
    roundTripMsWorst = 0;

    came(paintMs : number, roundTripMs : number) {
        this.arrived++;
        this.paintMs += paintMs;
        this.paintMsWorst = Math.max(this.paintMsWorst, paintMs);
        this.roundTripMs += roundTripMs;
        this.roundTripMsWorst = Math.max(this.roundTripMsWorst, roundTripMs);
    }

    reset() {
        this.asked = this.arrived = this.cancelled = this.failed = this.letGo = 0;
        this.paintMs = this.paintMsWorst = this.roundTripMs = this.roundTripMsWorst = 0;
    }
}

/** Lets a picture go once nothing will copy it again: a worker's picture closed, a page's canvas back to the pool. */
export function letPictureGo(picture : HeldSource) {
    if ('close' in picture) picture.close();
    else releaseCanvas(picture as HTMLCanvasElement);
}
