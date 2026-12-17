import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDocument } from '../testing/fakeCanvas';
import { sprite } from '../render/spriteCache';
import { art } from './artRegistry';
import { pictureRequest } from './PictureRequest';
import { LocalPainter } from './LocalPainter';
import type { PaintAnswer, PiecesAnswer } from './Painter';
import { FromPainter, type FromPainterMessage, ToPainter, type ToPainterMessage } from './paintMessages';
import { PaintService } from './PaintService';
import { type PaintWorkerLike, WorkerPainter } from './WorkerPainter';

beforeEach(() => {
    vi.stubGlobal('document', fakeDocument);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const paintNothing = () => {};
art('test-worker-dot', (size : number) => sprite(`test-worker-dot-${size}`, size, size, 0, paintNothing));
const dot = (size : number) => pictureRequest('test-worker-dot', [size]);

/** Stands in for a worker: notes what it's sent, and says what the test has it say. */
class StandInWorker implements PaintWorkerLike {
    readonly posted : ToPainterMessage[] = [];
    onmessage : ((event : MessageEvent<FromPainterMessage>) => void) | null = null;
    onerror : ((event : ErrorEvent) => void) | null = null;
    onmessageerror : ((event : MessageEvent) => void) | null = null;
    isTerminated = false;

    postMessage(message : ToPainterMessage) {
        this.posted.push(message);
    }

    terminate() {
        this.isTerminated = true;
    }

    say(message : FromPainterMessage) {
        this.onmessage!({ data: message } as MessageEvent<FromPainterMessage>);
    }

    painted(id : number) {
        this.say({ kind: FromPainter.PAINTED, id, sheet: fakeDocument.createElement() as unknown as HTMLCanvasElement, planes: null, width: 1, height: 1, pictures: [], ms: 3, isStored: false });
    }
}

/** A painter over a stand-in worker, and every answer it gives, by id. */
function painterOver() {
    const worker = new StandInWorker();
    let clock = 0;
    const painter = new WorkerPainter(worker, 2, null, () => clock += 5);
    const answers = new Map<number, PaintAnswer>();
    const ask = (size : number, priority = 0) => painter.ask(dot(size), priority, (answer) => answers.set(answer.id, answer));
    return { worker, painter, answers, ask };
}

describe('the painter over a worker', () => {
    it('starts the worker at its resolution, and times it to ready', () => {
        const { worker, painter } = painterOver();
        expect(worker.posted).toEqual([{ kind: ToPainter.START, resolution: 2, fonts: null, images: [] }]);
        const ready : number[] = [];
        painter.onReady = (ms) => ready.push(ms);
        worker.say({ kind: FromPainter.READY, ms: 40 });
        expect([painter.startMs, painter.workerStartMs, ready]).toEqual([5, 40, [5]]);
    });

    it('posts each ask, and calls it back with its own answer as it comes', () => {
        const { worker, answers, ask } = painterOver();
        const first = ask(3, 1), second = ask(4, 0);
        expect(worker.posted.slice(1)).toEqual([
            { kind: ToPainter.PAINT, id: first, request: dot(3), priority: 1 },
            { kind: ToPainter.PAINT, id: second, request: dot(4), priority: 0 },
        ]);
        worker.painted(second);
        expect([...answers.keys()]).toEqual([second]);
        expect(answers.get(second)).toMatchObject({ width: 1, height: 1, ms: 3, error: null });
        worker.painted(first);
        expect([...answers.keys()]).toEqual([second, first]);
    });

    it('cancels an ask: the worker is told, and an answer that comes anyway is dropped', () => {
        const { worker, painter, answers, ask } = painterOver();
        const id = ask(5);
        painter.cancel(id);
        expect(worker.posted.at(-1)).toEqual({ kind: ToPainter.CANCEL, id });
        worker.painted(id);
        expect(answers.size).toBe(0);
        expect(painter.waiting).toBe(0);
    });

    it('posts piecework, answers it with its picture, and drops a cancelled one\'s picture as it comes', () => {
        const { worker, painter } = painterOver();
        const answers = new Map<number, PiecesAnswer>();
        const work = { art: 'test-floor', data: { look: 1 } };
        const id = painter.askPieces(work, 3, (answer) => answers.set(answer.id, answer));
        expect(worker.posted.at(-1)).toEqual({ kind: ToPainter.PIECES, id, work, priority: 3 });
        let closed = 0;
        const picture = () => ({ width: 8, height: 8, close: () => closed++ }) as unknown as ImageBitmap;
        worker.say({ kind: FromPainter.PICTURE, id, picture: picture(), width: 8, height: 8, ms: 12, slices: 4, longestSliceMs: 3 });
        expect(answers.get(id)).toMatchObject({ width: 8, height: 8, ms: 12, slices: 4, longestSliceMs: 3, error: null });
        const dropped = painter.askPieces(work, 3, (answer) => answers.set(answer.id, answer));
        painter.cancel(dropped);
        expect(worker.posted.at(-1)).toEqual({ kind: ToPainter.CANCEL, id: dropped });
        worker.say({ kind: FromPainter.PICTURE, id: dropped, picture: picture(), width: 8, height: 8, ms: 12, slices: 4, longestSliceMs: 3 });
        expect(answers.has(dropped)).toBe(false);
        expect(closed).toBe(1);
        // Failed piecework, and piecework waiting as the worker dies, are answered with the error.
        const failing = painter.askPieces(work, 3, (answer) => answers.set(answer.id, answer));
        worker.say({ kind: FromPainter.FAILED, id: failing, error: 'no such floor' });
        expect(answers.get(failing)).toMatchObject({ picture: null, error: 'no such floor' });
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const waiting = painter.askPieces(work, 3, (answer) => answers.set(answer.id, answer));
        worker.say({ kind: FromPainter.FAILED, id: null, error: 'gone' });
        expect(answers.get(waiting)).toMatchObject({ picture: null, error: 'gone' });
    });

    it('fails only the ask the worker says failed', () => {
        const { worker, answers, ask } = painterOver();
        const bad = ask(6), good = ask(7);
        worker.say({ kind: FromPainter.FAILED, id: bad, error: 'no such art' });
        worker.painted(good);
        expect(answers.get(bad)).toMatchObject({ sheet: null, error: 'no such art' });
        expect(answers.get(good)!.error).toBeNull();
    });

    it('fails every waiting ask once the worker dies, says so once, and fails every ask after at once', () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { worker, painter, answers, ask } = painterOver();
        const first = ask(8), second = ask(9);
        worker.onerror!({ message: 'boom' } as ErrorEvent);
        worker.onerror!({ message: 'boom again' } as ErrorEvent);
        expect(answers.get(first)!.error).toBe('boom');
        expect(answers.get(second)!.error).toBe('boom');
        expect(errors).toHaveBeenCalledTimes(1);
        expect(worker.isTerminated).toBe(true);
        expect(painter.error).toBe('boom');
        const later = ask(10);
        expect(answers.get(later)!.error).toBe('boom');
        expect(worker.posted.filter((message) => message.kind === ToPainter.PAINT).length).toBe(2);
    });

    it('takes the worker saying it has failed, or a message it could not read, as its death', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const said = painterOver();
        const id = said.ask(11);
        said.worker.say({ kind: FromPainter.FAILED, id: null, error: 'out of memory' });
        expect(said.answers.get(id)!.error).toBe('out of memory');
        const unread = painterOver();
        unread.ask(12);
        unread.worker.onmessageerror!({} as MessageEvent);
        expect(unread.painter.error).toMatch(/could not be read/);
    });

    it('answers a request as the painter in this thread does, over a worker running the paint service', () => {
        const turns : (() => void)[] = [];
        const worker = new StandInWorker();
        const service = new PaintService({
            post: (message) => worker.say(structuredClone(message)), later: (run) => turns.push(run), toImage: (canvas) => canvas,
            toPng: () => Promise.resolve(new Blob()), setResolution: () => {}, now: () => 0,
        });
        worker.postMessage = (message) => service.hear(structuredClone(message));
        const painter = new WorkerPainter(worker, 2);
        let fromWorker : PaintAnswer | null = null, here : PaintAnswer | null = null;
        painter.ask(dot(13), 0, (answer) => fromWorker = answer);
        while (turns.length > 0) turns.shift()!();
        new LocalPainter(() => {}).ask(dot(13), 0, (answer) => here = answer);
        expect(painter.startMs).not.toBeNull();
        expect(fromWorker!.pictures).toEqual(here!.pictures);
        expect([fromWorker!.width, fromWorker!.height]).toEqual([here!.width, here!.height]);
    });
});
