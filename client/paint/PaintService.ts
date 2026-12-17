import { type PictureRequest, requestText } from './PictureRequest';
import { type PaintedSheet, paintSheet } from './paintSheet';
import { answerRequest } from './artRegistry';
import { pictureByKey } from './pictureRecords';
import { paintSpriteAt } from '../render/spriteCache';
import { letPaintedGo } from '../render/Texture';
import { releaseCanvas } from '../render/canvas2d';
import { type PaintJob, PaintQueue } from './PaintQueue';
import { type PieceJob, startPiecework } from './piecework';
import type { PictureStore } from './PictureStore';
import { FromPainter, type FromPainterMessage, type PaintMessage, type PictureMessage, type SheetImage, ToPainter, type ToPainterMessage } from './paintMessages';

/** What the paint service needs of where it runs (the paint worker's script hands it the worker's own). */
export interface PaintServiceSetup {
    /** Sends a message to the page (moving a painted sheet across, not copying it). */
    post(message : FromPainterMessage) : void;
    /** Runs `run` soon, after any message waiting to be heard: a slice of work at a time. */
    later(run : () => void) : void;
    /**
     * The canvas's picture as it's sent (a worker's picture of it), the canvas free again after. `isKept`: the canvas goes
     * back to the pool after (a floor's, all one size), so it's left its size; otherwise it may be emptied.
     */
    toImage(canvas : HTMLCanvasElement, isKept? : boolean) : SheetImage;
    /** Sets the resolution every picture is painted at. */
    setResolution(resolution : number) : void;
    /** A canvas as a PNG: its pixels as they are when this is called, encoded later. */
    toPng(canvas : HTMLCanvasElement) : Promise<Blob>;
    /** The time (ms): in a worker, since it was made. */
    now() : number;
    /** Whether a request's answer is kept in the store (not words: there's no end to them, and they're quick to paint). */
    isStorable?(request : PictureRequest) : boolean;
    /** Every request the store is filled with ahead of need (`StoreFill`). */
    everyStorable?() : readonly PictureRequest[];
}

/**
 * The paint worker, all but its script: hears the page's messages, keeps the requests in a queue (`PaintQueue`), and does
 * one slice of one job a turn, handing each turn back (`later`) so a message (a cancel, a more urgent ask, a new
 * resolution) is heard between slices. A request is painted onto a sheet (`paintSheet`) and sent back with its
 * pictures' records; one that fails is said to have failed, and the next goes on. Once a job is done the worker keeps
 * none of the pictures it painted for it (`letPaintedGo`): a picture wanted again is painted again.
 *
 * Given a store (`useStore`: in a build, with the page's fonts loaded), a request that can be stored is looked for there
 * first and answered from it if it's there; otherwise it's painted, answered, and then stored. At each resolution it's
 * started or set at, the service fills the store ahead (`StoreFill`), behind everything the page asks for, and tells the
 * page how far it has got (`FILL`). With no store it says at once that there's nothing to fill.
 */
export class PaintService {
    readonly #setup : PaintServiceSetup;
    readonly #queue = new PaintQueue();
    #isTurnAsked = false;
    #store : PictureStore | null = null;
    /** The sprite resolution it paints at, 0 before it's started. */
    #resolution = 0;
    /** Asks being looked for in the store: an ask cancelled meanwhile is dropped from here, and its answer with it. */
    readonly #reading = new Set<number>();
    #fill : StoreFill | null = null;
    /** The ids of the fill's own jobs, counting down from -1 so they never meet the page's. */
    #nextOwnId = -1;

    constructor(setup : PaintServiceSetup) {
        this.#setup = setup;
    }

    /** How many jobs are waiting or under way. */
    get waiting() : number {
        return this.#queue.size;
    }

    /** Keeps what it paints in `store` from now on, and answers from it (call before it's started). */
    useStore(store : PictureStore) {
        this.#store = store;
    }

    hear(message : ToPainterMessage) {
        switch (message.kind) {
            case ToPainter.START:
                this.#atResolution(message.resolution);
                this.#setup.post({ kind: FromPainter.READY, ms: this.#setup.now() });
                this.#startFill();
                break;
            case ToPainter.PAINT:
                if (this.#store !== null && this.#isStorable(message.request)) this.#readOrPaint(message, this.#store);
                else this.#add(new SheetJob(message.id, message.priority, message.request, this.#setup, null));
                break;
            case ToPainter.PIECES: {
                let job : PieceJob;
                try {
                    job = startPiecework(message.work);
                } catch (error) {
                    this.#setup.post({ kind: FromPainter.FAILED, id: message.id, error: errorText(error) });
                    break;
                }
                this.#add(new PiecesJob(message.id, message.priority, job, this.#setup));
                break;
            }
            case ToPainter.CANCEL:
                if (!this.#reading.delete(message.id)) this.#queue.cancel(message.id);
                break;
            case ToPainter.IMAGE:
                this.#add(new ImageJob(message.id, message.request, message.key, message.resolution, this.#setup));
                break;
            default:
                if (message.resolution === this.#resolution) break;
                this.#atResolution(message.resolution);
                this.#startFill();
        }
    }

    #atResolution(resolution : number) {
        this.#resolution = resolution;
        this.#setup.setResolution(resolution);
        this.#store?.use(resolution);
    }

    #isStorable(request : PictureRequest) : boolean {
        return this.#setup.isStorable?.(request) ?? true;
    }

    #add(job : PaintJob) {
        this.#queue.add(job);
        this.#askTurn();
    }

    /** Answers an ask from the store if it's there, and otherwise paints it (and stores it after). */
    #readOrPaint(message : PaintMessage, store : PictureStore) {
        const { id, request, priority } = message, setup = this.#setup;
        const text = requestText(request), began = setup.now();
        this.#reading.add(id);
        void store.read(text).then((found) => {
            if (!this.#reading.delete(id)) {
                found?.sheet.close();
                return;
            }
            if (found === null) {
                this.#add(new SheetJob(id, priority, request, setup, store));
                return;
            }
            setup.post({ kind: FromPainter.PAINTED, id, sheet: found.sheet, planes: null, width: found.width, height: found.height, pictures: found.pictures, ms: setup.now() - began, isStored: true });
        });
    }

    /** Fills the store at the resolution it's at now, stopping any fill at the last; with no store, says there's nothing to fill. */
    #startFill() {
        this.#fill?.stop();
        this.#fill = null;
        const store = this.#store, every = this.#setup.everyStorable;
        if (store === null || every === undefined) {
            this.#setup.post({ kind: FromPainter.FILL, done: 0, total: 0, ms: 0 });
            return;
        }
        const fill = this.#fill = new StoreFill(store, this.#setup, (request, done) => {
            const job = new FillJob(this.#nextOwnId--, request, this.#setup, store, done);
            this.#add(job);
            return job.id;
        }, (id) => this.#queue.cancel(id));
        // A fill that can't even begin fills nothing: the page mustn't wait for it.
        const nothingToFill = (error : unknown) => {
            console.warn(`The store of painted pictures couldn't be filled: ${errorText(error)}`);
            fill.stop();
            this.#setup.post({ kind: FromPainter.FILL, done: 0, total: 0, ms: 0 });
        };
        try {
            fill.run(every.call(this.#setup)).catch(nothingToFill);
        } catch (error) {
            nothingToFill(error);
        }
    }

    #askTurn() {
        if (this.#isTurnAsked) return;
        this.#isTurnAsked = true;
        this.#setup.later(() => this.#turn());
    }

    /** One slice of the most urgent job, then the turn handed back if there's more. */
    #turn() {
        this.#isTurnAsked = false;
        const job = this.#queue.next();
        if (job === null) return;
        let isFinished = true;
        try {
            isFinished = job.step();
        } catch (error) {
            this.#setup.post({ kind: FromPainter.FAILED, id: job.id, error: errorText(error) });
            job.stop?.();
        }
        if (isFinished) {
            this.#queue.finish(job);
            // Its pictures are sent: the worker keeps none of them (where it keeps count of what it paints, `keepCountOfPainted`).
            letPaintedGo(releaseCanvas);
        }
        if (this.#queue.size > 0) this.#askTurn();
    }
}

/** A sheet's records, as the store keeps them. */
function recordsOf(sheet : PaintedSheet) {
    return { width: sheet.width, height: sheet.height, pictures: sheet.pictures };
}

/** A request, painted onto a sheet and sent back in one slice, and stored after if it's given a store. */
class SheetJob implements PaintJob {
    constructor(readonly id : number, readonly priority : number, readonly request : PictureRequest, readonly setup : PaintServiceSetup, readonly store : PictureStore | null) {}

    step() : boolean {
        const began = this.setup.now();
        const sheet = paintSheet(this.request);
        // The PNG is of the pixels as they are now: the canvas is let go of as it's sent. A sheet with planes isn't stored
        // (the store keeps one picture a request): it's painted each time.
        const png = this.store === null || sheet.planes !== null ? null : this.setup.toPng(sheet.canvas);
        const image = this.setup.toImage(sheet.canvas);
        const planes = sheet.planes === null ? null : this.setup.toImage(sheet.planes);
        this.setup.post({
            kind: FromPainter.PAINTED, id: this.id, sheet: image, planes, width: sheet.width, height: sheet.height, pictures: sheet.pictures,
            ms: this.setup.now() - began, isStored: false,
        });
        if (png !== null) void this.store!.write(requestText(this.request), png, recordsOf(sheet));
        return true;
    }
}

/** Lower is sooner: the fill comes after everything the page asks for, a floor far off included. */
export const FILL_PRIORITY = 1000;

/** A request painted only to be stored, for the fill: `done` is told once it's stored, or couldn't be. */
class FillJob implements PaintJob {
    readonly priority = FILL_PRIORITY;

    constructor(readonly id : number, readonly request : PictureRequest, readonly setup : PaintServiceSetup, readonly store : PictureStore, readonly done : () => void) {}

    step() : boolean {
        let sheet : PaintedSheet;
        try {
            sheet = paintSheet(this.request);
        } catch (error) {
            console.warn(`A picture to store couldn't be painted, so it's painted when it's asked for: ${requestText(this.request)}: ${errorText(error)}`);
            this.done();
            return true;
        }
        if (sheet.planes !== null) {
            // Not stored (see SheetJob): painted when it's asked for.
            sheet.canvas.width = sheet.canvas.height = 0;
            sheet.planes.width = sheet.planes.height = 0;
            this.done();
            return true;
        }
        const png = this.setup.toPng(sheet.canvas);
        // Nothing else wants the sheet: emptied, as a sent one is.
        sheet.canvas.width = sheet.canvas.height = 0;
        void this.store.write(requestText(this.request), png, recordsOf(sheet)).then(this.done);
        return true;
    }

    stop() {
        this.done();
    }
}

/** How many of the fill's requests are painted or on their way to the store at once. */
const FILL_AT_ONCE = 4;
/** How often the fill says how far it has got (ms). */
const FILL_TELL_MS = 100;

/**
 * Filling the store at one resolution with every request listed ahead that isn't there yet: a few at a time, each a
 * job behind everything the page asks for (FILL_PRIORITY). Says how far it has got as it goes; once every one is stored
 * (or couldn't be), marks the store complete, tidies away other versions and resolutions, and says it's done. A store
 * already complete says so at once (nothing to fill). Stopped (a new resolution), it asks for nothing more and its
 * waiting jobs are taken back.
 */
class StoreFill {
    #isStopped = false;
    #left : PictureRequest[] = [];
    #at = 0;
    #done = 0;
    #began = 0;
    #toldAt = 0;
    /** The jobs asked for and not yet stored, by id. */
    readonly #asked = new Set<number>();

    constructor(
        readonly store : PictureStore,
        readonly setup : PaintServiceSetup,
        readonly ask : (request : PictureRequest, done : () => void) => number,
        readonly cancel : (id : number) => void,
    ) {}

    async run(every : readonly PictureRequest[]) {
        const store = this.store, setup = this.setup;
        this.#began = setup.now();
        if (await store.isComplete()) {
            if (!this.#isStopped) this.#tell(0, 0);
            return;
        }
        const byText = new Map<string, PictureRequest>();
        for (const request of every) byText.set(requestText(request), request);
        const missing = await store.missing([...byText.keys()]);
        if (this.#isStopped) return;
        this.#left = missing.map((text) => byText.get(text)!);
        if (this.#left.length === 0) {
            await this.#finish();
            return;
        }
        this.#tell(0, this.#left.length);
        for (let i = 0; i < FILL_AT_ONCE; i++) this.#next();
    }

    stop() {
        this.#isStopped = true;
        const asked = [...this.#asked];
        this.#asked.clear();
        for (const id of asked) this.cancel(id);
    }

    #next() {
        if (this.#isStopped || this.#at >= this.#left.length) return;
        const request = this.#left[this.#at++];
        let isDone = false;
        const id = this.ask(request, () => {
            // Told once: stored, or stopped part way.
            if (isDone) return;
            isDone = true;
            this.#asked.delete(id);
            this.#stored();
        });
        this.#asked.add(id);
    }

    #stored() {
        if (this.#isStopped) return;
        this.#done++;
        const total = this.#left.length;
        if (this.#done >= total) {
            void this.#finish();
            return;
        }
        const now = this.setup.now();
        if (now - this.#toldAt >= FILL_TELL_MS) this.#tell(this.#done, total);
        this.#next();
    }

    async #finish() {
        const store = this.store;
        // Complete only if nothing went wrong: a broken store is filled again next time.
        if (!store.isBroken) await store.markComplete();
        if (!store.isBroken) await store.tidy();
        if (this.#isStopped) return;
        this.#tell(this.#left.length, this.#left.length);
    }

    #tell(done : number, total : number) {
        const now = this.setup.now();
        this.#toldAt = now;
        this.setup.post({ kind: FromPainter.FILL, done, total, ms: done === total ? now - this.#began : 0 });
    }
}

/** Priority of a picture for the page's HTML: after what's drawn now. */
const IMAGE_PRIORITY = 3;

/** One picture of a request as a PNG at a resolution of its own, for the page's HTML; sent back once it's encoded. */
class ImageJob implements PaintJob {
    readonly priority = IMAGE_PRIORITY;

    constructor(readonly id : number, readonly request : PictureRequest, readonly key : string, readonly resolution : number, readonly setup : PaintServiceSetup) {}

    step() : boolean {
        answerRequest(this.request);
        const texture = pictureByKey(this.key);
        if (texture === null) throw new Error(`Running ${this.request.art} made no picture '${this.key}'`);
        const canvas = paintSpriteAt(texture, this.resolution);
        const id = this.id, setup = this.setup;
        setup.toPng(canvas).then(
            (png) => setup.post({ kind: FromPainter.IMAGE, id, png }),
            (error : unknown) => setup.post({ kind: FromPainter.FAILED, id, error: errorText(error) }),
        );
        return true;
    }
}

/** How long a slice of piecework may go on for (ms) before the turn is handed back: a few pieces of a floor. */
export const SLICE_MS = 2;

/**
 * A picture painted a piece at a time: each slice paints pieces until SLICE_MS have gone by (at least one), so a more
 * urgent ask is heard between slices. Once done, its picture is sent back moved across and its canvas goes back to the pool.
 */
class PiecesJob implements PaintJob {
    #ms = 0;
    #slices = 0;
    #longest = 0;

    constructor(readonly id : number, readonly priority : number, readonly job : PieceJob, readonly setup : PaintServiceSetup) {}

    step() : boolean {
        const setup = this.setup, job = this.job;
        const began = setup.now();
        let now = began;
        while (!job.isDone) {
            job.paintNext();
            job.settle?.();
            now = setup.now();
            if (now - began >= SLICE_MS) break;
        }
        const took = now - began;
        this.#ms += took;
        this.#slices++;
        this.#longest = Math.max(this.#longest, took);
        if (!job.isDone) return false;
        const picture = job.picture!;
        const width = picture.width, height = picture.height;
        const image = setup.toImage(picture, true);
        const plane = job.plane ?? null;
        const message : PictureMessage = { kind: FromPainter.PICTURE, id: this.id, picture: image, width, height, ms: this.#ms, slices: this.#slices, longestSliceMs: this.#longest };
        if (plane !== null) message.plane = setup.toImage(plane, true);
        job.release();
        setup.post(message);
        return true;
    }

    stop() {
        this.job.release();
    }
}

function errorText(error : unknown) : string {
    return error instanceof Error ? error.message : String(error);
}
