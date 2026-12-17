import type { PictureRequest } from './PictureRequest';
import type { SheetPicture } from '../render/SheetPicture';
import type { PieceworkAsk, SheetImage } from './paintMessages';

/** What a painter answers a request with: its sheet and pictures' records, or why it couldn't. */
export interface PaintAnswer {
    readonly id : number;
    /** The sheet, `width` by `height` pixels, and where each picture lies on it; null if it failed. */
    readonly sheet : SheetImage | null;
    /** Its pictures' companion planes at the same places on a sheet the same size, or null if none has one (see `PaintedSheet`). */
    readonly planes : SheetImage | null;
    readonly width : number;
    readonly height : number;
    readonly pictures : readonly SheetPicture[];
    /** How long painting it took where it was painted, or reading it from the paint worker's store (ms). */
    readonly ms : number;
    /** Whether it was read from the paint worker's store (`PictureStore`), not painted. */
    readonly isStored : boolean;
    /** Why it failed, or null when it was painted. */
    readonly error : string | null;
}

/** Called once with the answer to a request. */
export type PaintAnswered = (answer : PaintAnswer) => void;

/** What a painter answers piecework with (a floor): its picture, or why it couldn't. */
export interface PiecesAnswer {
    readonly id : number;
    /** The picture, `width` by `height` pixels: a worker's picture moved across, or a canvas of the pool painted here (hand it back with `releaseCanvas`); null if it failed. */
    readonly picture : SheetImage | null;
    /** Its companion plane (normals), the same size, if the piecework paints one; else null. */
    readonly plane : SheetImage | null;
    readonly width : number;
    readonly height : number;
    /** How long painting it took where it was painted, all its slices together (ms), how many slices, and the longest. */
    readonly ms : number;
    readonly slices : number;
    readonly longestSliceMs : number;
    /** Why it failed, or null when it was painted. */
    readonly error : string | null;
}

/** Called once with the answer to piecework. */
export type PiecesAnswered = (answer : PiecesAnswer) => void;

/** Called once with a picture as a PNG for the page's HTML, or null and why it couldn't be painted. */
export type ImageAnswered = (png : Blob | null, error : string | null) => void;

/** A failed answer to the piecework asked for as `id`. */
export function failedPieces(id : number, error : string) : PiecesAnswer {
    return { id, picture: null, plane: null, width: 0, height: 0, ms: 0, slices: 0, longestSliceMs: 0, error };
}

/**
 * Paints requests (see `PictureRequest`), each onto a sheet with its pictures' records (`paintSheet`). Two do it: in a
 * worker (`WorkerPainter`) and in this thread (`LocalPainter`, which answers at once); both answer a request the same.
 */
export interface Painter {
    /** Asks for a request to be painted, lower priorities sooner; `answered` is called once (unless it's cancelled). The ask's id. */
    ask(request : PictureRequest, priority : number, answered : PaintAnswered) : number;
    /**
     * Asks for a picture painted a piece at a time (see `registerPiecework`), lower priorities sooner, its slices taking
     * turns with every other ask; `answered` is called once (unless it's cancelled). The ask's id, from the same run as `ask`'s.
     */
    askPieces(work : PieceworkAsk, priority : number, answered : PiecesAnswered) : number;
    /** Asks for one picture of a request (by its key) as a PNG at `resolution` canvas pixels to a world unit, for the page's HTML. */
    askImage(request : PictureRequest, key : string, resolution : number, answered : ImageAnswered) : number;
    /** Takes back an ask (a request or piecework) not yet answered: it won't be. Piecework under way is dropped at its next slice. */
    cancel(id : number) : void;
    /** Paints from now on at this sprite resolution (canvas pixels to a world pixel); everything painted before is painted again at it. */
    setResolution(resolution : number) : void;
    /** Lets it go: nothing more is answered. */
    stop() : void;
    /** Why it can paint no more (a worker that stopped), or null while it works. */
    readonly error : string | null;
}

/** A failed answer to the ask `id`. */
export function failedAnswer(id : number, error : string) : PaintAnswer {
    return { id, sheet: null, planes: null, width: 0, height: 0, pictures: [], ms: 0, isStored: false, error };
}
