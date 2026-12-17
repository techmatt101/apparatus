import type { PictureRequest } from './PictureRequest';
import { FromPainter, type FromPainterMessage, type PaintedMessage, type PictureMessage, type PieceworkAsk, type SheetImage, ToPainter, type ToPainterMessage } from './paintMessages';
import { failedAnswer, failedPieces, type ImageAnswered, type PaintAnswered, type Painter, type PiecesAnswered } from './Painter';

/** What the painter needs of a worker: a `Worker`, or a stand-in for one in a test. */
export interface PaintWorkerLike {
    postMessage(message : ToPainterMessage) : void;
    onmessage : ((event : MessageEvent<FromPainterMessage>) => void) | null;
    onerror : ((event : ErrorEvent) => void) | null;
    onmessageerror : ((event : MessageEvent) => void) | null;
    terminate() : void;
}

/**
 * The page's side of the paint worker (`app/paint/paintWorker.ts`): starts it at a resolution, posts each ask to it (the
 * worker keeps them in its own queue, by priority), and calls each ask back with its answer as it arrives. A cancelled
 * ask is never called back; if the worker had begun it, its answer is dropped as it comes.
 *
 * A worker that fails to start, or stops (an error it didn't catch, a message it couldn't read, or saying it has failed),
 * is gone for good: that is logged once, every ask still waiting is called back with the error, and every ask after
 * fails at once. A worker the browser kills without a word (for memory) is not noticed.
 */
export class WorkerPainter implements Painter {
    readonly #worker : PaintWorkerLike;
    readonly #now : () => number;
    readonly #waiting = new Map<number, PaintAnswered>();
    readonly #waitingPieces = new Map<number, PiecesAnswered>();
    readonly #waitingImages = new Map<number, ImageAnswered>();
    readonly #madeAt : number;
    #nextId = 0;
    #error : string | null = null;
    #isStopped = false;
    /** From being made to the worker saying it's ready, as the page saw it (ms); null until then. */
    startMs : number | null = null;
    /** The same, as the worker timed it (ms): loading every art module. */
    workerStartMs : number | null = null;
    /** Told once the worker is ready, with how long it took as the page saw it (ms). */
    onReady : ((startMs : number) => void) | null = null;
    /** Told when fonts came to the worker only after it had painted in the fallback: everything should be asked for again. */
    onFontsLate : (() => void) | null = null;
    /**
     * How far the worker has got filling its store at the resolution it's at (`FillMessage`): null until it has said.
     * `done` below `total` while it fills; equal once it's done, or if there's nothing to fill.
     */
    fill : Fill | null = null;
    /** Told each time the worker says how far it has got filling its store (and once, with `fill` null, if it stops). */
    onFill : ((fill : Fill | null) => void) | null = null;

    /**
     * Starts `worker` at a sprite resolution, telling it the page's font stylesheet (`fonts`, or null for none) and the image
     * files its image art paints from (`images`: see `imageArt.ts`).
     */
    constructor(worker : PaintWorkerLike, resolution : number, fonts : string | null = null, now : () => number = () => performance.now(), images : readonly string[] = []) {
        this.#worker = worker;
        this.#now = now;
        this.#madeAt = now();
        worker.onmessage = (event) => this.#heard(event.data);
        worker.onerror = (event) => this.#fail(event.message || 'the paint worker failed to load or threw');
        worker.onmessageerror = () => this.#fail('a message from the paint worker could not be read');
        worker.postMessage({ kind: ToPainter.START, resolution, fonts, images });
    }

    /** Why the worker is gone, or null while it works. */
    get error() : string | null {
        return this.#error;
    }

    /** How many asks are waiting for an answer. */
    get waiting() : number {
        return this.#waiting.size + this.#waitingPieces.size + this.#waitingImages.size;
    }

    ask(request : PictureRequest, priority : number, answered : PaintAnswered) : number {
        const id = this.#nextId++;
        if (this.#error !== null || this.#isStopped) {
            answered(failedAnswer(id, this.#error ?? 'the paint worker was stopped'));
            return id;
        }
        this.#waiting.set(id, answered);
        this.#worker.postMessage({ kind: ToPainter.PAINT, id, request, priority });
        return id;
    }

    askPieces(work : PieceworkAsk, priority : number, answered : PiecesAnswered) : number {
        const id = this.#nextId++;
        if (this.#error !== null || this.#isStopped) {
            answered(failedPieces(id, this.#error ?? 'the paint worker was stopped'));
            return id;
        }
        this.#waitingPieces.set(id, answered);
        this.#worker.postMessage({ kind: ToPainter.PIECES, id, work, priority });
        return id;
    }

    askImage(request : PictureRequest, key : string, resolution : number, answered : ImageAnswered) : number {
        const id = this.#nextId++;
        if (this.#error !== null || this.#isStopped) {
            answered(null, this.#error ?? 'the paint worker was stopped');
            return id;
        }
        this.#waitingImages.set(id, answered);
        this.#worker.postMessage({ kind: ToPainter.IMAGE, id, request, key, resolution });
        return id;
    }

    cancel(id : number) {
        const wasWaiting = this.#waiting.delete(id) || this.#waitingPieces.delete(id) || this.#waitingImages.delete(id);
        if (!wasWaiting || this.#error !== null || this.#isStopped) return;
        this.#worker.postMessage({ kind: ToPainter.CANCEL, id });
    }

    setResolution(resolution : number) {
        if (this.#error !== null || this.#isStopped) return;
        this.#worker.postMessage({ kind: ToPainter.RESOLUTION, resolution });
    }

    /** Lets the worker go: nothing waiting is called back. */
    stop() {
        if (this.#isStopped) return;
        this.#isStopped = true;
        this.#waiting.clear();
        this.#waitingPieces.clear();
        this.#waitingImages.clear();
        this.#worker.terminate();
    }

    #heard(message : FromPainterMessage) {
        if (this.#isStopped || this.#error !== null) {
            if (message.kind === FromPainter.PAINTED) closeSheets(message);
            if (message.kind === FromPainter.PICTURE) closePicture(message);
            return;
        }
        switch (message.kind) {
            case FromPainter.READY:
                this.startMs = this.#now() - this.#madeAt;
                this.workerStartMs = message.ms;
                this.onReady?.(this.startMs);
                break;
            case FromPainter.PAINTED: {
                const answered = this.#waiting.get(message.id);
                if (answered === undefined) {
                    closeSheets(message);
                    break;
                }
                this.#waiting.delete(message.id);
                answered({ id: message.id, sheet: message.sheet, planes: message.planes, width: message.width, height: message.height, pictures: message.pictures, ms: message.ms, isStored: message.isStored, error: null });
                break;
            }
            case FromPainter.PICTURE: {
                const answered = this.#waitingPieces.get(message.id);
                if (answered === undefined) {
                    closePicture(message);
                    break;
                }
                this.#waitingPieces.delete(message.id);
                answered({
                    id: message.id, picture: message.picture, plane: message.plane ?? null, width: message.width, height: message.height, ms: message.ms,
                    slices: message.slices, longestSliceMs: message.longestSliceMs, error: null,
                });
                break;
            }
            case FromPainter.IMAGE: {
                const answered = this.#waitingImages.get(message.id);
                this.#waitingImages.delete(message.id);
                answered?.(message.png, null);
                break;
            }
            case FromPainter.FONTS_LATE:
                this.onFontsLate?.();
                break;
            case FromPainter.FILL:
                this.fill = { done: message.done, total: message.total, ms: message.ms };
                this.onFill?.(this.fill);
                break;
            default: {
                if (message.id === null) {
                    this.#fail(message.error);
                    break;
                }
                const answered = this.#waiting.get(message.id), pieces = this.#waitingPieces.get(message.id), image = this.#waitingImages.get(message.id);
                this.#waiting.delete(message.id);
                this.#waitingPieces.delete(message.id);
                this.#waitingImages.delete(message.id);
                answered?.(failedAnswer(message.id, message.error));
                pieces?.(failedPieces(message.id, message.error));
                image?.(null, message.error);
            }
        }
    }

    #fail(error : string) {
        if (this.#error !== null || this.#isStopped) return;
        this.#error = error;
        console.error(`The paint worker stopped, so nothing more is painted there: ${error}`);
        this.#worker.terminate();
        // It fills nothing more: no one should wait for it.
        this.fill = null;
        this.onFill?.(null);
        const waiting = [...this.#waiting], pieces = [...this.#waitingPieces], images = [...this.#waitingImages.values()];
        this.#waiting.clear();
        this.#waitingPieces.clear();
        this.#waitingImages.clear();
        for (const [id, answered] of waiting) answered(failedAnswer(id, error));
        for (const [id, answered] of pieces) answered(failedPieces(id, error));
        for (const answered of images) answered(null, error);
    }
}

/** How far the paint worker has got filling its store (see `FillMessage`). */
export interface Fill {
    readonly done : number;
    readonly total : number;
    /** How long the fill took (ms), once it's done. */
    readonly ms : number;
}

/** Lets a painted sheet and its planes go. */
function closeSheets(message : PaintedMessage) {
    closeSheet(message.sheet);
    if (message.planes !== null) closeSheet(message.planes);
}

/** Lets a piecework picture no one will use go, with its plane. */
function closePicture(message : PictureMessage) {
    closeSheet(message.picture);
    if (message.plane !== undefined && message.plane !== null) closeSheet(message.plane);
}

/** Lets a sheet no one will use go (a worker's picture holds memory until it's closed). */
function closeSheet(sheet : SheetImage) {
    if ('close' in sheet) sheet.close();
}
