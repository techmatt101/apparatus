import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDocument } from '../testing/fakeCanvas';
import { sprite } from '../render/spriteCache';
import { art } from './artRegistry';
import { type PictureRequest, pictureRequest, requestText } from './PictureRequest';
import { PictureStore } from './PictureStore';
import { FakeCaches } from '../testing/fakeCaches';
import { registerPiecework } from './piecework';
import { FromPainter, type FromPainterMessage, ToPainter } from './paintMessages';
import { PaintService } from './PaintService';

// The registry and the sprite cache are the module's, for every test here: each names its own art and keys.

beforeEach(() => {
    vi.stubGlobal('document', fakeDocument);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const paintNothing = () => {};

/** A paint service whose turns are run by hand (`turn`), and what it sent and set; with `every`, it fills its store with those. */
function service(every : PictureRequest[] | null = null) {
    const posted : FromPainterMessage[] = [];
    const turns : (() => void)[] = [];
    const resolutions : number[] = [];
    let clock = 0;
    const painter = new PaintService({
        post: (message) => posted.push(message),
        later: (run) => turns.push(run),
        toImage: (canvas) => canvas,
        toPng: () => Promise.resolve(new Blob()),
        setResolution: (resolution) => resolutions.push(resolution),
        now: () => clock += 10,
        isStorable: (request) => request.art !== 'test-service-unstored',
        everyStorable: every === null ? undefined : () => every,
    });
    const turn = () => turns.shift()!();
    const runAll = () => {
        while (turns.length > 0) turn();
    };
    /** The ids answered, in order, painted or failed. */
    const answered = () => posted.flatMap((message) => (message.kind === FromPainter.READY || message.kind === FromPainter.FONTS_LATE || message.kind === FromPainter.FILL ? [] : [`${ANSWERS[message.kind]} ${message.id}`]));
    return { painter, posted, turns, resolutions, turn, runAll, answered };
}

const ANSWERS : Record<number, string> = { [FromPainter.PAINTED]: 'painted', [FromPainter.FAILED]: 'failed', [FromPainter.PICTURE]: 'pictured' };

/** Piecework of `data` pieces, each noted in `piecesPainted` as it's painted, and every release in `released`. */
const piecesPainted : string[] = [];
let released = 0;
registerPiecework('test-service-pieces', (data) => {
    const pieces = data as number;
    let painted = 0;
    const picture = { width: 4, height: 3 } as HTMLCanvasElement;
    return {
        get isDone() { return painted >= pieces; },
        get picture() { return painted > 0 ? picture : null; },
        paintNext: () => {
            if (painted >= pieces) return false;
            piecesPainted.push(`${pieces}:${painted++}`);
            return true;
        },
        release: () => released++,
    };
});

/** Piecework of one piece with a companion plane (normals) painted beside its picture. */
registerPiecework('test-service-planed', () => {
    let isDone = false;
    return {
        get isDone() { return isDone; },
        picture: { width: 4, height: 3, name: 'colour' } as unknown as HTMLCanvasElement,
        plane: { width: 4, height: 3, name: 'normals' } as unknown as HTMLCanvasElement,
        paintNext: () => !(isDone = true),
        release: () => released++,
    };
});

art('test-service-dot', (size : number) => sprite(`test-service-dot-${size}`, size, size, 0, paintNothing));
const dot = (size : number) => pictureRequest('test-service-dot', [size]);

describe('the paint service (the paint worker, all but its script)', () => {
    it('starts at the resolution asked for, and says it is ready', () => {
        const { painter, posted, resolutions } = service();
        painter.hear({ kind: ToPainter.START, resolution: 2, fonts: null });
        expect(resolutions).toEqual([2]);
        // With no store, there's nothing to fill: said at once, so the page waits for nothing.
        expect(posted).toEqual([{ kind: FromPainter.READY, ms: 10 }, { kind: FromPainter.FILL, done: 0, total: 0, ms: 0 }]);
    });

    it('answers a request with its sheet, its pictures and how long it took', () => {
        const { painter, posted, runAll } = service();
        painter.hear({ kind: ToPainter.PAINT, id: 1, request: dot(3), priority: 0 });
        runAll();
        const answer = posted[0];
        expect(answer).toMatchObject({ kind: FromPainter.PAINTED, id: 1, ms: 10 });
        if (answer.kind !== FromPainter.PAINTED) throw new Error('not painted');
        expect(answer.pictures.map((picture) => picture.key)).toEqual(['test-service-dot-3']);
        expect([answer.sheet.width, answer.sheet.height]).toEqual([answer.width, answer.height]);
    });

    it('paints one request a turn, the most urgent first, and asks for a turn only while there is work', () => {
        const { painter, turns, turn, answered } = service();
        painter.hear({ kind: ToPainter.PAINT, id: 1, request: dot(4), priority: 5 });
        painter.hear({ kind: ToPainter.PAINT, id: 2, request: dot(5), priority: 1 });
        painter.hear({ kind: ToPainter.PAINT, id: 3, request: dot(6), priority: 5 });
        expect(turns.length).toBe(1);
        turn();
        expect(answered()).toEqual(['painted 2']);
        turn();
        turn();
        expect(answered()).toEqual(['painted 2', 'painted 1', 'painted 3']);
        expect(turns.length).toBe(0);
        expect(painter.waiting).toBe(0);
    });

    it('cancels a request not yet begun: it is never answered', () => {
        const { painter, runAll, answered, turn } = service();
        painter.hear({ kind: ToPainter.PAINT, id: 1, request: dot(7), priority: 0 });
        painter.hear({ kind: ToPainter.PAINT, id: 2, request: dot(8), priority: 0 });
        turn();
        painter.hear({ kind: ToPainter.CANCEL, id: 2 });
        runAll();
        expect(answered()).toEqual(['painted 1']);
    });

    it('says a request failed and goes on with the next', () => {
        const { painter, posted, runAll, answered } = service();
        painter.hear({ kind: ToPainter.PAINT, id: 1, request: pictureRequest('test-service-nowhere', []), priority: 0 });
        painter.hear({ kind: ToPainter.PAINT, id: 2, request: dot(9), priority: 0 });
        runAll();
        expect(answered()).toEqual(['failed 1', 'painted 2']);
        expect(posted[0]).toEqual({ kind: FromPainter.FAILED, id: 1, error: "No art is named 'test-service-nowhere'" });
    });

    it('sets a new resolution between requests', () => {
        const { painter, resolutions, turn } = service();
        painter.hear({ kind: ToPainter.PAINT, id: 1, request: dot(10), priority: 0 });
        painter.hear({ kind: ToPainter.RESOLUTION, resolution: 1 });
        expect(resolutions).toEqual([1]);
        turn();
    });

    it('paints piecework a slice at a time, and sends its picture back once done, its canvas let go', () => {
        const { painter, posted, runAll } = service();
        piecesPainted.length = 0;
        released = 0;
        painter.hear({ kind: ToPainter.PIECES, id: 1, work: { art: 'test-service-pieces', data: 3 }, priority: 1 });
        runAll();
        // The clock moves 10 ms a reading, more than a slice: one piece a slice.
        expect(piecesPainted).toEqual(['3:0', '3:1', '3:2']);
        expect(posted).toEqual([{ kind: FromPainter.PICTURE, id: 1, picture: { width: 4, height: 3 }, width: 4, height: 3, ms: 30, slices: 3, longestSliceMs: 10 }]);
        expect(released).toBe(1);
    });

    it("sends a piecework's companion plane back beside its picture", () => {
        const { painter, posted, runAll } = service();
        painter.hear({ kind: ToPainter.PIECES, id: 1, work: { art: 'test-service-planed', data: null }, priority: 1 });
        runAll();
        expect(posted).toEqual([{ kind: FromPainter.PICTURE, id: 1, picture: { width: 4, height: 3, name: 'colour' }, plane: { width: 4, height: 3, name: 'normals' }, width: 4, height: 3, ms: 10, slices: 1, longestSliceMs: 10 }]);
    });

    it('answers a more urgent request between the slices of a floor', () => {
        const { painter, turn, runAll, answered } = service();
        painter.hear({ kind: ToPainter.PIECES, id: 1, work: { art: 'test-service-pieces', data: 4 }, priority: 2 });
        turn();
        painter.hear({ kind: ToPainter.PAINT, id: 2, request: dot(11), priority: 0 });
        runAll();
        expect(answered()).toEqual(['painted 2', 'pictured 1']);
    });

    it('drops piecework cancelled under way at its next slice, letting its canvas go, and never answers it', () => {
        const { painter, turn, runAll, answered } = service();
        piecesPainted.length = 0;
        released = 0;
        painter.hear({ kind: ToPainter.PIECES, id: 1, work: { art: 'test-service-pieces', data: 5 }, priority: 1 });
        turn();
        painter.hear({ kind: ToPainter.CANCEL, id: 1 });
        runAll();
        expect(piecesPainted).toEqual(['5:0']);
        expect(released).toBe(1);
        expect(answered()).toEqual([]);
        expect(painter.waiting).toBe(0);
    });

    it('says piecework of no known art failed', () => {
        const { painter, answered } = service();
        painter.hear({ kind: ToPainter.PIECES, id: 3, work: { art: 'test-service-nowhere', data: null }, priority: 1 });
        expect(answered()).toEqual(['failed 3']);
    });
});

/** A store over fake caches at resolution 2, whose pictures decode to a closeable stand-in. */
function storeAt2(caches = new FakeCaches()) {
    const store = new PictureStore({ name: 'cake-pictures', caches: caches.storage, origin: 'https://cake.example', decode: async () => ({ close: () => {} }) as unknown as ImageBitmap }, 'test');
    store.use(2);
    return store;
}

/** Lets every promise waiting settle (the store's reads and writes), running the service's turns as they're asked for. */
async function settle(runAll : () => void) {
    for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        runAll();
    }
}

describe('the paint service with a store', () => {
    it('paints a request it has not stored, answers it, and stores it; asked again, it answers from the store', async () => {
        const { painter, posted, runAll } = service();
        const store = storeAt2();
        painter.useStore(store);
        painter.hear({ kind: ToPainter.PAINT, id: 1, request: dot(21), priority: 0 });
        await settle(runAll);
        expect(posted).toMatchObject([{ kind: FromPainter.PAINTED, id: 1, isStored: false }]);
        expect(await store.missing([requestText(dot(21))])).toEqual([]);
        painter.hear({ kind: ToPainter.PAINT, id: 2, request: dot(21), priority: 0 });
        await settle(runAll);
        expect(posted[1]).toMatchObject({ kind: FromPainter.PAINTED, id: 2, isStored: true, pictures: [{ key: 'test-service-dot-21' }] });
    });

    it('never stores what is not to be stored, and drops an answer cancelled while it was looked for', async () => {
        const { painter, posted, runAll } = service();
        const store = storeAt2();
        painter.useStore(store);
        art('test-service-unstored', () => sprite('test-service-unstored', 2, 2, 0, paintNothing));
        painter.hear({ kind: ToPainter.PAINT, id: 1, request: pictureRequest('test-service-unstored', []), priority: 0 });
        painter.hear({ kind: ToPainter.PAINT, id: 2, request: dot(22), priority: 0 });
        painter.hear({ kind: ToPainter.CANCEL, id: 2 });
        await settle(runAll);
        expect(posted.map((message) => message.kind === FromPainter.PAINTED && message.id)).toEqual([1]);
        expect(await store.missing([requestText(pictureRequest('test-service-unstored', [])), requestText(dot(22))])).toHaveLength(2);
    });

    it('fills the store as it starts, saying how far it has got, and once full has nothing to fill next time', async () => {
        const every = [dot(31), dot(32), dot(33), dot(34), dot(35), dot(36)];
        const caches = new FakeCaches();
        const first = service(every);
        first.painter.useStore(storeAt2(caches));
        first.painter.hear({ kind: ToPainter.START, resolution: 2, fonts: null });
        await settle(first.runAll);
        const fills = first.posted.filter((message) => message.kind === FromPainter.FILL);
        expect(fills[0]).toMatchObject({ done: 0, total: 6 });
        expect(fills.at(-1)).toMatchObject({ done: 6, total: 6 });
        // It painted to store, and sent the page nothing but how far it had got.
        expect(first.answered()).toEqual([]);
        const second = service(every);
        second.painter.useStore(storeAt2(caches));
        second.painter.hear({ kind: ToPainter.START, resolution: 2, fonts: null });
        await settle(second.runAll);
        expect(second.posted.filter((message) => message.kind === FromPainter.FILL)).toMatchObject([{ kind: FromPainter.FILL, done: 0, total: 0 }]);
    });

    it('puts the fill behind what the page asks for', async () => {
        const { painter, posted, runAll, turn } = service([dot(41), dot(42), dot(43), dot(44), dot(45)]);
        painter.useStore(storeAt2());
        painter.hear({ kind: ToPainter.START, resolution: 2, fonts: null });
        // The fill's first requests are queued once the store has said what's missing.
        for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
        painter.hear({ kind: ToPainter.PAINT, id: 9, request: pictureRequest('test-service-unstored', []), priority: 0 });
        turn();
        expect(posted.filter((message) => message.kind === FromPainter.PAINTED).map((message) => message.kind === FromPainter.PAINTED && message.id)).toEqual([9]);
        await settle(runAll);
    });
});
