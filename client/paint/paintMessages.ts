import type { PictureRequest } from './PictureRequest';
import type { SheetPicture } from '../render/SheetPicture';

/**
 * What the page and the paint worker (`app/paint/paintWorker.ts`) tell each other: plain records, each with its kind.
 * The page starts the worker at a sprite resolution, then asks it to paint requests (each with an id and a priority),
 * may cancel one (dropped before its next slice if it's under way), and may change the resolution. It may also ask for a
 * picture painted a piece at a time (`PIECES`: a floor), named by its art and plain data. The worker says it's ready,
 * then answers each request with its sheet (moved across, not copied) and its pictures' records, each piecework with its
 * picture, or says it failed. The page can also ask for one picture as a PNG at a resolution of its own (`IMAGE`), for
 * its HTML. The worker is told the page's font stylesheet as it starts, and says if fonts came only after it had painted
 * in the fallback (`FONTS_LATE`): everything is then painted again.
 *
 * In a build the worker keeps what it paints in a store (`PictureStore`), answers from it when it can, and fills it ahead
 * at each resolution it's started or set at, saying how far it has got (`FILL`): the page shows a loading screen meanwhile.
 */

/** What the page tells the paint worker. */
export enum ToPainter {
    START,
    PAINT,
    CANCEL,
    RESOLUTION,
    PIECES,
    IMAGE,
}

/** What the paint worker tells the page. */
export enum FromPainter {
    READY,
    PAINTED,
    FAILED,
    PICTURE,
    IMAGE,
    FONTS_LATE,
    FILL,
}

/** A request's pictures on one sheet, as it reaches the page: a picture moved from a worker, or a canvas painted here. */
export type SheetImage = ImageBitmap | HTMLCanvasElement;

export interface StartMessage {
    kind : ToPainter.START;
    /** Canvas pixels to a world pixel for every picture it paints (`spriteResolution`). */
    resolution : number;
    /** The address of the page's font stylesheet (Google Fonts' `css2`), or null for none: see `workerFonts.ts`. */
    fonts : string | null;
    /** The image files the image art paints from (`imageArt.ts`), decoded before anything is painted: none if left out. */
    images? : readonly string[];
}

/** Asks for one picture of a request (by its key) as a PNG, painted at `resolution` canvas pixels to a world unit. */
export interface ImageAsk {
    kind : ToPainter.IMAGE;
    id : number;
    request : PictureRequest;
    key : string;
    resolution : number;
}

export interface PaintMessage {
    kind : ToPainter.PAINT;
    id : number;
    request : PictureRequest;
    /** Lower is sooner; requests of one priority are answered in the order asked. */
    priority : number;
}

export interface CancelMessage {
    kind : ToPainter.CANCEL;
    id : number;
}

export interface ResolutionMessage {
    kind : ToPainter.RESOLUTION;
    /** The new resolution: everything painted before is painted again at it. */
    resolution : number;
}

/**
 * A picture painted a piece at a time (`registerPiecework`): the name of the art that paints it, and what that art is handed
 * (plain data, made for crossing: a floor's is its look's wire form).
 */
export interface PieceworkAsk {
    art : string;
    data : unknown;
}

export interface PiecesMessage {
    kind : ToPainter.PIECES;
    id : number;
    work : PieceworkAsk;
    /** Lower is sooner, as for a request: a request asked for while it's painted is answered between its slices if it's sooner. */
    priority : number;
}

export type ToPainterMessage = StartMessage | PaintMessage | CancelMessage | ResolutionMessage | PiecesMessage | ImageAsk;

export interface ReadyMessage {
    kind : FromPainter.READY;
    /** From the worker being made to being ready, in the worker (ms): loading every art module. */
    ms : number;
}

export interface PaintedMessage {
    kind : FromPainter.PAINTED;
    id : number;
    /** The sheet, `width` by `height` pixels, and where each picture lies on it. */
    sheet : SheetImage;
    /** Their companion planes at the same places, or null if none has one. */
    planes : SheetImage | null;
    width : number;
    height : number;
    pictures : SheetPicture[];
    /** How long painting it took in the worker, or reading it from the store (ms). */
    ms : number;
    /** Whether it was read from the store, not painted. */
    isStored : boolean;
}

export interface FailedMessage {
    kind : FromPainter.FAILED;
    /** The request that failed, or null when the worker itself has (it answers nothing more). */
    id : number | null;
    error : string;
}

export interface PictureMessage {
    kind : FromPainter.PICTURE;
    id : number;
    /** The piecework's picture, `width` by `height` pixels, moved across. */
    picture : SheetImage;
    /** Its companion plane, the same size, moved across; null if it has none. */
    plane? : SheetImage | null;
    width : number;
    height : number;
    /** How long painting it took in the worker, all its slices together (ms), how many slices, and the longest. */
    ms : number;
    slices : number;
    longestSliceMs : number;
}

export interface ImageMessage {
    kind : FromPainter.IMAGE;
    id : number;
    /** The picture as a PNG. */
    png : Blob;
}

/** Fonts came only after pictures had been painted in the fallback: the worker has forgotten everything it painted. */
export interface FontsLateMessage {
    kind : FromPainter.FONTS_LATE;
}

/**
 * How far the worker has got filling its store at the resolution it's at: `done` of `total` requests painted and stored.
 * Said once as it starts at a resolution (`total` 0: the store is full already, or there is none), then as it goes,
 * and last with `done` equal to `total` and how long it all took (`ms`).
 */
export interface FillMessage {
    kind : FromPainter.FILL;
    done : number;
    total : number;
    ms : number;
}

export type FromPainterMessage = ReadyMessage | PaintedMessage | FailedMessage | PictureMessage | ImageMessage | FontsLateMessage | FillMessage;
