import type { PictureRequest } from './PictureRequest';
import { paintSheet } from './paintSheet';
import { failedAnswer, failedPieces, type ImageAnswered, type PaintAnswered, type Painter, type PiecesAnswered } from './Painter';
import { answerRequest } from './artRegistry';
import { pictureByKey } from './pictureRecords';
import { paintSpriteAt } from '../render/spriteCache';
import type { PieceworkAsk } from './paintMessages';
import { startPiecework } from './piecework';

/**
 * Paints in this thread and answers at once, before `ask` returns: for the tests, the draw harness and anywhere a worker
 * can't be had. It answers a request the same as the paint worker does (`paintSheet`), its sheet a canvas of the pool
 * (hand it back with `releaseCanvas` when done). Setting the resolution is handed in (the art's, which this engine code
 * doesn't know).
 */
export class LocalPainter implements Painter {
    readonly #setResolution : (resolution : number) => void;
    #nextId = 0;
    /** It paints in this thread, so it never stops working. */
    readonly error : string | null = null;

    constructor(setResolution : (resolution : number) => void) {
        this.#setResolution = setResolution;
    }

    ask(request : PictureRequest, _priority : number, answered : PaintAnswered) : number {
        const id = this.#nextId++;
        const began = performance.now();
        let sheet;
        try {
            sheet = paintSheet(request);
        } catch (error) {
            answered(failedAnswer(id, error instanceof Error ? error.message : String(error)));
            return id;
        }
        answered({ id, sheet: sheet.canvas, planes: sheet.planes, width: sheet.width, height: sheet.height, pictures: sheet.pictures, ms: performance.now() - began, isStored: false, error: null });
        return id;
    }

    /** Paints the whole picture now, in one go, and answers with its canvas (hand it back with `releaseCanvas` when done). */
    askPieces(work : PieceworkAsk, _priority : number, answered : PiecesAnswered) : number {
        const id = this.#nextId++;
        const began = performance.now();
        let picture : HTMLCanvasElement;
        let plane : HTMLCanvasElement | null;
        try {
            const job = startPiecework(work);
            while (!job.isDone) job.paintNext();
            picture = job.picture!;
            plane = job.plane ?? null;
        } catch (error) {
            answered(failedPieces(id, error instanceof Error ? error.message : String(error)));
            return id;
        }
        const ms = performance.now() - began;
        answered({ id, picture, plane, width: picture.width, height: picture.height, ms, slices: 1, longestSliceMs: ms, error: null });
        return id;
    }

    /** Paints the picture now and answers with its PNG once it's encoded (a little later: encoding is the browser's). */
    askImage(request : PictureRequest, key : string, resolution : number, answered : ImageAnswered) : number {
        const id = this.#nextId++;
        try {
            answerRequest(request);
            const texture = pictureByKey(key);
            if (texture === null) throw new Error(`Running ${request.art} made no picture '${key}'`);
            const canvas = paintSpriteAt(texture, resolution) as HTMLCanvasElement | OffscreenCanvas;
            const png = 'convertToBlob' in canvas ? canvas.convertToBlob() : new Promise<Blob | null>((done) => canvas.toBlob(done));
            png.then((blob) => answered(blob, blob === null ? 'no PNG' : null), (error : unknown) => answered(null, String(error)));
        } catch (error) {
            answered(null, error instanceof Error ? error.message : String(error));
        }
        return id;
    }

    /** Nothing waits: every ask is answered as it's made. */
    cancel(_id : number) {}

    setResolution(resolution : number) {
        this.#setResolution(resolution);
    }

    stop() {}
}
