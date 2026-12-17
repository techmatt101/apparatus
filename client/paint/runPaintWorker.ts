/**
 * A paint worker: a paint service (PaintService.ts) answering the page's messages one slice of work at a time. Its
 * canvases are `OffscreenCanvas`es (the canvas pool makes them where there is no page), and each sheet goes back as a
 * picture moved across, not copied. The page's side is WorkerPainter.ts.
 *
 * In a build, once the page's fonts have loaded, it keeps what it paints in a store (PictureStore.ts) under its own
 * address, which the build names after a hash of its code, so a new build never answers from an old one's pictures.
 * The dev server names nothing after its code, so there it keeps no store and paints everything.
 *
 * A game's worker script loads the dialect's prelude and every art module (so any request can be run), then calls
 * `runPaintWorker` with what only it knows.
 */
import { chunkResolution, setArtResolution, spriteResolution } from '../render/resolution';
import { repaintSprites } from '../render/spriteCache';
import { keepCountOfPainted } from '../render/Texture';
import { loadFonts } from './workerFonts';
import { loadImages } from './imageArt';
import { FromPainter, type FromPainterMessage, ToPainter, type ToPainterMessage } from './paintMessages';
import { PaintService } from './PaintService';
import type { PictureRequest } from './PictureRequest';
import { PictureStore } from './PictureStore';

/** What a game tells its paint worker. */
export interface PaintWorkerOptions {
    /** What the store of pictures is named after in the browser's Cache Storage: it never changes. */
    readonly storeName : string;
    /** Whether a picture may be stored (words, say, have no end and are quick to paint). */
    readonly isStorable : (request : PictureRequest) => boolean;
    /** Every picture worth storing ahead, for the store's first fill. */
    readonly everyStorable : () => readonly PictureRequest[];
    /** The fonts came after pictures were painted in the fallback: forget what the game keeps of them (its words, its glyphs). */
    readonly onFontsLate : () => void;
}

interface WorkerScope {
    onmessage : ((event : MessageEvent<ToPainterMessage>) => void) | null;
    postMessage(message : unknown, transfer? : Transferable[]) : void;
}

/** Runs this worker as a paint worker: called once, by the game's worker script. */
export function runPaintWorker(options : PaintWorkerOptions) : void {
    const scope = self as unknown as WorkerScope;
    // The worker keeps no picture once it has sent it: each is painted again if it's asked for again (see PaintService).
    keepCountOfPainted();

    /**
     * Hands a turn back and runs `run` after any message waiting: a message on a channel of its own, not `setTimeout(0)`,
     * which waits 4 ms once nested and would add seconds over a thousand requests.
     */
    const turns = new MessageChannel();
    let nextTurn : (() => void) | null = null;
    turns.port1.onmessage = () => {
        const run = nextTurn;
        nextTurn = null;
        run?.();
    };

    /** Paints at a new resolution: what's been painted already, again at it, as the page does (`CakeGame`). */
    function setResolution(resolution : number) {
        if (resolution === spriteResolution()) return;
        setArtResolution(resolution, chunkResolution());
        repaintSprites();
    }

    const service = new PaintService({
        post: (message : FromPainterMessage) => scope.postMessage(message, movedOf(message)),
        later: (run) => {
            nextTurn = run;
            turns.port2.postMessage(null);
        },
        toImage: (canvas, isKept) => {
            const image = (canvas as unknown as OffscreenCanvas).transferToImageBitmap();
            // Let go, not kept in the pool: a sheet's size is seldom asked for again, and twelve spares of each would pile up.
            // A floor's canvas goes back to the pool (every floor is one size), so it keeps its size.
            if (isKept !== true) canvas.width = canvas.height = 0;
            return image;
        },
        setResolution,
        toPng: (canvas) => (canvas as unknown as OffscreenCanvas).convertToBlob(),
        now: () => performance.now(),
        isStorable: options.isStorable,
        everyStorable: options.everyStorable,
    });

    /**
     * Keeps what's painted in a store from now on, if there can be one: in a build (named after its worker's own address,
     * which changes whenever its code does), where the browser has Cache Storage (not on an insecure page).
     */
    function useStore() {
        if (import.meta.env.DEV || typeof caches === 'undefined') return;
        const path = new URL(self.location.href).pathname;
        const version = path.slice(path.lastIndexOf('/') + 1);
        service.useStore(new PictureStore({ name: options.storeName, caches, origin: self.location.origin, decode: (png) => createImageBitmap(png) }, version));
    }

    /** The pictures a message moves across rather than copies. */
    function movedOf(message : FromPainterMessage) : Transferable[] {
        if (message.kind === FromPainter.PAINTED) return message.planes === null ? [message.sheet as ImageBitmap] : [message.sheet as ImageBitmap, message.planes as ImageBitmap];
        if (message.kind === FromPainter.PICTURE) return message.plane === undefined || message.plane === null ? [message.picture as ImageBitmap] : [message.picture as ImageBitmap, message.plane as ImageBitmap];
        return [];
    }

    /** Fonts came after pictures were painted in the fallback: everything painted is forgotten, and the page told to ask again. */
    function fontsCameLate() {
        repaintSprites();
        options.onFontsLate();
        scope.postMessage({ kind: FromPainter.FONTS_LATE } satisfies FromPainterMessage);
    }

    /**
     * Every message waits for the page's fonts (asked for as the worker starts, see `workerFonts.ts`) and its image files
     * (`imageArt.ts`), so nothing is painted in the fallback while they're on their way; then they're heard in the order they came. What's painted is stored only
     * if the fonts all came in time: a picture of words in the fallback mustn't be kept.
     */
    let fontsLoaded : Promise<void> = Promise.resolve();
    let imagesLoaded : Promise<void> = Promise.resolve();
    scope.onmessage = (event) => {
        const message = event.data;
        if (message.kind === ToPainter.START) {
            // A file that can't be had fails each request that paints from it, not the worker.
            imagesLoaded = loadImages(message.images ?? []).catch((error : unknown) => console.warn(`An image file couldn't be loaded: ${String(error)}`));
            if (message.fonts === null) {
                useStore();
            } else {
                const fonts = (self as unknown as { fonts : FontFaceSet }).fonts;
                fontsLoaded = loadFonts(message.fonts, {
                    fonts,
                    fetch: (url) => fetch(url),
                    makeFace: (family, source, descriptors) => new FontFace(family, source, descriptors),
                    later: (run, ms) => setTimeout(run, ms),
                }, fontsCameLate).then((isWhole) => {
                    if (isWhole) useStore();
                });
            }
        }
        void Promise.all([fontsLoaded, imagesLoaded]).then(() => service.hear(message));
    };
}
