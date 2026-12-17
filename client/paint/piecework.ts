import type { PieceworkAsk } from './paintMessages';

/**
 * A picture painted a piece at a time (a floor: each row of tiles, each thing over them...), so the paint worker can
 * answer a more urgent ask between its pieces. `paintNext` paints the next piece; once `isDone`, `picture` is whole.
 */
export interface PieceJob {
    readonly isDone : boolean;
    /** The picture being painted: whole once `isDone`. Null until the first piece has been painted. */
    readonly picture : HTMLCanvasElement | null;
    /** Its companion plane (normals), the same size as its picture, if it has one: sent back beside it once done. */
    readonly plane? : HTMLCanvasElement | null;
    /** Paints the next piece; false once there's nothing more to paint. */
    paintNext() : boolean;
    /** Has the browser paint the piece just painted now (see `settle` in canvas2d), so a piece's time is its own. */
    settle? () : void;
    /** Lets go of every canvas it holds, the picture's own included. */
    release() : void;
}

/** Starts a piece job from the plain data its ask carries. */
export type PieceworkStart = (data : unknown) => PieceJob;

const starts = new Map<string, PieceworkStart>();

/** Registers art painted a piece at a time under its name. A second under one name is an error. */
export function registerPiecework(name : string, start : PieceworkStart) {
    if (starts.has(name)) throw new Error(`Two pieces of piecework are named '${name}'`);
    starts.set(name, start);
}

/** Starts the piecework an ask names: an error if no art of that name is registered. */
export function startPiecework(ask : PieceworkAsk) : PieceJob {
    const start = starts.get(ask.art);
    if (start === undefined) throw new Error(`No piecework is named '${ask.art}'`);
    return start(ask.data);
}
