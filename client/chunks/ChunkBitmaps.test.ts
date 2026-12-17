import { describe, expect, it, vi } from 'vitest';
import { ChunkBitmaps, FLOOR_MARGIN, FLOOR_SLACK, type FloorLooks, type FloorView } from './ChunkBitmaps';
import { HeldPicture, type HeldInParts, type HeldSource } from '../render/draw/HeldPicture';
import { type FloorAnswer, type FloorSource, IN_VIEW_PRIORITY, REPAINT_PRIORITY } from './FloorSource';
import { ChunkEvent, ChunkEventLog } from '../../contract/world/chunkEvents';
import { CHUNK_SIZE, chunkId } from '../../contract/world/constants';

/** The chunk a test names as 'cx,cy', as ChunkBitmaps keys it (chunkId). */
function idOf(name : string) : number {
    const [cx, cy] = name.split(',').map(Number);
    return chunkId(cx, cy);
}

vi.mock('../render/canvas2d', () => ({ releaseCanvas: () => {} }));

/** A chunk's look as a game might have it: where the chunk is, and one tile that stands for what's painted. */
class StandInLook {
    readonly chunk : { readonly cx : number; readonly cy : number; readonly key : string; readonly tile : number };

    constructor(cx : number, cy : number, tile : number) {
        this.chunk = { cx, cy, key: `${cx},${cy}`, tile };
    }
}

function lookOf(cx : number, cy : number, tile = 0) : StandInLook {
    return new StandInLook(cx, cy, tile);
}

/** The stand-in looks, from a map of them, alike when the chunk and its tile are. */
class StandInLooks implements FloorLooks<StandInLook> {
    constructor(readonly looks : Map<string, StandInLook>) {}

    lookAt(cx : number, cy : number) : StandInLook | null {
        return this.looks.get(`${cx},${cy}`) ?? null;
    }

    isSame(a : StandInLook, b : StandInLook) : boolean {
        return a.chunk.cx === b.chunk.cx && a.chunk.cy === b.chunk.cy && a.chunk.tile === b.chunk.tile;
    }
}

/** A view a chunk wide and high, its left edge at `x` and its top at `y` (world units). */
function viewAt(x : number, y = 0) : FloorView {
    return { x: x + CHUNK_SIZE / 2, y: y + CHUNK_SIZE / 2, left: x, top: y, right: x + CHUNK_SIZE, bottom: y + CHUNK_SIZE };
}

/** A picture as a worker sends it, noting when it's closed. */
class Picture {
    isClosed = false;

    constructor(readonly name : string, readonly width = 8, readonly height = 8) {}

    close() {
        this.isClosed = true;
    }
}

/** A floor source answering only when the test says. */
class StandInSource implements FloorSource<StandInLook> {
    readonly asks = new Map<number, { look : StandInLook; priority : number; answered : (answer : FloorAnswer) => void }>();
    readonly cancelled : number[] = [];
    #next = 0;

    ask(look : StandInLook, priority : number, answered : (answer : FloorAnswer) => void) : number {
        const id = this.#next++;
        this.asks.set(id, { look, priority, answered });
        return id;
    }

    cancel(id : number) {
        this.asks.delete(id);
        this.cancelled.push(id);
    }

    /** The chunks asked for and not answered, in the order asked. */
    get keys() : string[] {
        return [...this.asks.values()].map((ask) => ask.look.chunk.key);
    }

    idOf(cx : number, cy : number) : number {
        const ids = [...this.asks].filter(([, ask]) => ask.look.chunk.cx === cx && ask.look.chunk.cy === cy).map(([id]) => id);
        if (ids.length === 0) throw new Error(`no ask for ${cx},${cy}`);
        return ids.at(-1)!;
    }

    /** Answers the ask for this chunk with a picture (or a failure). */
    answer(cx : number, cy : number, picture : Picture | null = new Picture(`${cx},${cy}`), plane : Picture | null = null) : Picture | null {
        const id = this.idOf(cx, cy);
        const ask = this.asks.get(id)!;
        this.asks.delete(id);
        const answer : FloorAnswer = { picture: picture as unknown as HeldSource, ms: 7, error: picture === null ? 'it broke' : null };
        ask.answered(plane === null ? answer : { ...answer, plane: plane as unknown as HeldSource });
        return picture;
    }
}

/** A hand-off that notes what it holds and lets go, copying two strips a picture when asked, and frees each picture once copied. */
function handOff() {
    const held = new Map<HeldPicture, string>();
    const lettingGo : string[] = [];
    const strips : string[] = [];
    const planes = new Map<HeldPicture, string>();
    return {
        held, lettingGo, strips, planes,
        hold(picture : HeldSource, free : () => void, plane? : HeldSource | null) : HeldPicture {
            const made = new HeldPicture(picture.width, picture.height);
            held.set(made, (picture as unknown as Picture).name);
            if (plane !== undefined && plane !== null) planes.set(made, (plane as unknown as Picture).name);
            free();
            return made;
        },
        holdInParts(picture : HeldSource, free : () => void) : HeldInParts {
            const made = new HeldPicture(picture.width, picture.height);
            const name = (picture as unknown as Picture).name;
            held.set(made, name);
            let copied = 0;
            const parts = {
                held: made,
                get isDone() { return copied >= 2; },
                get copied() { return copied; },
                copyNext: () => {
                    strips.push(name);
                    if (++copied >= 2) free();
                },
                finish: () => {
                    while (copied < 2) parts.copyNext();
                },
                stop: () => free(),
            };
            return parts;
        },
        letGo(picture : HeldPicture) {
            lettingGo.push(held.get(picture) ?? '?');
            held.delete(picture);
        },
    };
}

/** The chunks' floors from a stand-in source, and what their listeners hear. */
function floors() {
    const looks = new Map<string, StandInLook>();
    const source = new StandInSource();
    const gpu = handOff();
    const gone : string[] = [];
    let clock = 0;
    const pictures = new ChunkBitmaps(new StandInLooks(looks), source, gpu, { clock: () => clock += 10, onGone: (error) => gone.push(error) });
    const told : string[] = [];
    pictures.listen({ pictured: (chunk) => told.push(`pictured ${chunk.cx},${chunk.cy}`), forgotten: (chunk) => told.push(`forgotten ${chunk.cx},${chunk.cy}`) });
    const event = (kind : ChunkEvent, cx : number, cy : number) => {
        const log = new ChunkEventLog();
        log.record(kind, cx, cy);
        pictures.take(log);
    };
    const load = (cx : number, cy : number, tile = 0) => {
        looks.set(`${cx},${cy}`, lookOf(cx, cy, tile));
        event(ChunkEvent.LOADED, cx, cy);
    };
    /** Loads a row of chunks from cx 0 to `last`, at cy 0. */
    const loadRow = (last : number) => {
        for (let cx = 0; cx <= last; cx++) load(cx, 0);
    };
    const drawn = (key : string) => {
        const held = pictures.at(idOf(key))?.held;
        return held === null || held === undefined ? null : gpu.held.get(held);
    };
    return { looks, source, gpu, pictures, told, gone, event, load, loadRow, drawn };
}

describe('the floors near the screen', () => {
    it('asks for the floors of the loaded chunks near the view, those in it first, and none further off', () => {
        const { source, loadRow, pictures } = floors();
        loadRow(6);
        expect(source.keys).toEqual([]);
        // The view over chunks 2 and 3, a quarter of a chunk from 1 and three quarters from 4: those in it first, then 1.
        const view = viewAt(2.25 * CHUNK_SIZE);
        pictures.keepNear(view, 0);
        expect(source.keys.slice(0, 2).sort()).toEqual(['2,0', '3,0']);
        expect(source.keys.slice(2)).toEqual(['1,0']);
        expect(source.asks.get(source.idOf(2, 0))!.priority).toBe(IN_VIEW_PRIORITY);
        expect(source.asks.get(source.idOf(1, 0))!.priority).toBeGreaterThan(IN_VIEW_PRIORITY);
        // Asked for once.
        pictures.keepNear(view, 1);
        expect(source.asks.size).toBe(3);
    });

    it('places a floor for a chunk in view as it comes, and its picture is closed once copied', () => {
        const { source, pictures, told, load, drawn } = floors();
        load(0, 0);
        pictures.keepNear(viewAt(0), 0);
        expect(pictures.isPictured(idOf('0,0'))).toBe(false);
        const picture = source.answer(0, 0)!;
        expect(drawn('0,0')).toBe('0,0');
        expect(told).toEqual(['pictured 0,0']);
        expect(picture.isClosed).toBe(true);
        expect(pictures.counts).toMatchObject({ asked: 1, arrived: 1, paintMs: 7, roundTripMs: 10 });
    });

    it('copies a floor for a chunk round the view a strip at a time between frames, or all at once if its chunk comes into view first', () => {
        const { source, gpu, pictures, loadRow, drawn } = floors();
        loadRow(4);
        // The view over chunks 1 and 2, chunk 0 just off its left.
        pictures.keepNear(viewAt(1.25 * CHUNK_SIZE), 0);
        source.answer(0, 0);
        expect(drawn('0,0')).toBeNull();
        pictures.copyBetween(Infinity);
        expect(gpu.strips).toEqual(['0,0', '0,0']);
        expect(drawn('0,0')).toBe('0,0');
        // Chunk 3 just off its right, not copied yet when the view reaches it: copied now, whole.
        pictures.keepNear(viewAt(1.75 * CHUNK_SIZE), 1);
        source.answer(3, 0);
        expect(drawn('3,0')).toBeNull();
        pictures.keepNear(viewAt(2.5 * CHUNK_SIZE), 1);
        expect(drawn('3,0')).toBe('3,0');
        expect(gpu.strips).toEqual(['0,0', '0,0']);
    });

    it('holds a floor with a companion plane whole as it comes, in view or not, its plane beside it and both closed once copied', () => {
        const { source, gpu, pictures, loadRow, drawn } = floors();
        loadRow(4);
        pictures.keepNear(viewAt(1.25 * CHUNK_SIZE), 0);
        const plane = new Picture('0,0 normals');
        const picture = source.answer(0, 0, new Picture('0,0'), plane)!;
        expect(drawn('0,0')).toBe('0,0');
        expect(gpu.planes.get(pictures.at(idOf('0,0'))!.held!)).toBe('0,0 normals');
        expect(gpu.strips).toEqual([]);
        expect([picture.isClosed, plane.isClosed]).toEqual([true, true]);
    });

    it('closes the plane of a floor that comes once no longer wanted', () => {
        const { source, pictures, load, event } = floors();
        load(0, 0);
        pictures.keepNear(viewAt(0), 0);
        const id = source.idOf(0, 0);
        const ask = source.asks.get(id)!;
        event(ChunkEvent.UNLOADED, 0, 0);
        const picture = new Picture('0,0'), plane = new Picture('0,0 normals');
        ask.answered({ picture: picture as unknown as HeldSource, plane: plane as unknown as HeldSource, ms: 7, error: null });
        expect([picture.isClosed, plane.isClosed]).toEqual([true, true]);
    });

    it('lets go of a floor only once its chunk is beyond the margin and the slack, so walking to and fro asks for nothing again', () => {
        const { source, gpu, pictures, loadRow, drawn } = floors();
        loadRow(6);
        // Chunk 2 is within the margin of the view's right edge.
        const view = viewAt(0.75 * CHUNK_SIZE);
        expect(2 * CHUNK_SIZE - view.right).toBeLessThan(FLOOR_MARGIN);
        pictures.keepNear(view, 0);
        for (const key of source.keys) {
            const [cx, cy] = key.split(',').map(Number);
            source.answer(cx, cy);
        }
        pictures.copyBetween(Infinity);
        expect(drawn('2,0')).toBe('2,0');
        // Back until chunk 2 is beyond the margin but within the slack, then forward again: kept, and nothing asked.
        const back = viewAt(0.35 * CHUNK_SIZE);
        expect(2 * CHUNK_SIZE - back.right).toBeGreaterThan(FLOOR_MARGIN);
        expect(2 * CHUNK_SIZE - back.right).toBeLessThan(FLOOR_MARGIN + FLOOR_SLACK);
        const asked = pictures.counts.asked;
        pictures.keepNear(back, 0);
        pictures.keepNear(view, 0);
        expect(drawn('2,0')).toBe('2,0');
        expect(pictures.counts.asked).toBe(asked);
        // Far back: let go of, and asked for again when the view comes back.
        pictures.keepNear(viewAt(-CHUNK_SIZE), 0);
        expect(drawn('2,0')).toBeNull();
        expect(gpu.lettingGo).toContain('2,0');
        expect(pictures.counts.letGo).toBeGreaterThan(0);
        pictures.keepNear(view, 0);
        expect(source.keys).toContain('2,0');
    });

    it('cancels the ask for a chunk gone far, or unloaded, before its floor came', () => {
        const { source, pictures, loadRow, event } = floors();
        loadRow(4);
        pictures.keepNear(viewAt(0), 0);
        const far = source.idOf(1, 0);
        pictures.keepNear(viewAt(3 * CHUNK_SIZE), 0);
        expect(source.cancelled).toContain(far);
        const unloaded = source.idOf(4, 0);
        event(ChunkEvent.UNLOADED, 4, 0);
        expect(source.cancelled).toContain(unloaded);
    });

    it('reaches further the way the view is moving', () => {
        const still = floors(), moving = floors();
        still.loadRow(6);
        moving.loadRow(6);
        const at = 0.25 * CHUNK_SIZE;
        for (let i = 0; i < 10; i++) still.pictures.keepNear(viewAt(at), 1);
        expect(still.source.keys).not.toContain('2,0');
        // Coming to the same place moving right, 50 units a step (a little under a trolley ride's top speed).
        for (let i = 10; i >= 0; i--) moving.pictures.keepNear(viewAt(at - i * 50), 1);
        expect(moving.source.keys).toContain('2,0');
    });

    it('asks once more for a floor that failed, and gives the floors up if it fails again', () => {
        const { source, pictures, load, drawn, gone } = floors();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        load(0, 0);
        pictures.keepNear(viewAt(0), 0);
        source.answer(0, 0, null);
        expect(gone).toEqual([]);
        source.answer(0, 0);
        expect(drawn('0,0')).toBe('0,0');
        load(1, 0);
        pictures.keepNear(viewAt(0), 0);
        source.answer(1, 0, null);
        source.answer(1, 0, null);
        expect(gone).toEqual(['it broke']);
        expect(pictures.counts.failed).toBe(3);
        warn.mockRestore();
    });

    it("draws a chunk's old picture while a secret room's repaint is painted, then hands it back to fade out", () => {
        const { source, gpu, pictures, load, drawn, looks } = floors();
        load(0, 0);
        pictures.keepNear(viewAt(0), 0);
        source.answer(0, 0, new Picture('shut'));
        const chunk = pictures.at(idOf('0,0'))!;
        const opened = lookOf(0, 0, 5);
        looks.set('0,0', opened);
        expect(pictures.repaint(chunk, opened)).toBeNull();
        expect(source.asks.get(source.idOf(0, 0))!.priority).toBe(REPAINT_PRIORITY);
        // Asked again while it's painted: still the old one, nothing asked twice.
        expect(pictures.repaint(chunk, opened)).toBeNull();
        expect(source.asks.size).toBe(1);
        source.answer(0, 0, new Picture('open'));
        // Come: held, but swapped in only when asked, so whoever drew the change fades the old one out from then.
        expect(drawn('0,0')).toBe('shut');
        const old = pictures.repaint(chunk, opened);
        expect(old === null ? null : gpu.held.get(old)).toBe('shut');
        expect(drawn('0,0')).toBe('open');
        expect(chunk.look).toBe(opened);
        expect(gpu.lettingGo).toEqual([]);
    });

    it('keeps every old picture drawn until its new one comes when all are painted afresh, but not after the GPU lost them', () => {
        const { source, gpu, pictures, loadRow, drawn } = floors();
        loadRow(1);
        pictures.keepNear(viewAt(0), 0);
        source.answer(0, 0, new Picture('old a'));
        source.answer(1, 0, new Picture('old b'));
        pictures.repaintAll();
        expect([drawn('0,0'), drawn('1,0')]).toEqual(['old a', 'old b']);
        source.answer(0, 0, new Picture('new a'));
        expect([drawn('0,0'), drawn('1,0')]).toEqual(['new a', 'old b']);
        expect(gpu.lettingGo).toEqual(['old a']);
        pictures.repaintAll(true);
        expect([pictures.isPictured(idOf('0,0')), pictures.isPictured(idOf('1,0'))]).toEqual([false, false]);
        source.answer(1, 0, new Picture('again b'));
        expect(drawn('1,0')).toBe('again b');
    });
});
