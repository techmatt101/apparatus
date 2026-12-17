import { SpriteInstance } from '../contract/frame/SpriteInstance';
import type { SpriteList } from '../contract/frame/SpriteList';
import { readSprite, SPRITE_STRIDE } from '../contract/frame/spriteNumbers';
import { WireReader } from './WireReader';
import type { ChunkWorker } from './ChunkWorker';

/**
 * When the module's garbage is collected. The module is built with asc's minimal runtime, which never collects on its
 * own (and so keeps no shadow stack, which makes the rules twice as fast); its collection (`__collect`, only ever
 * between calls into the module) marks everything alive and frees every dead object one by one, so it costs what's
 * alive plus what the steps since have left (a house leaves a few hundred KB a step): 2 to 4 ms in a house on a fast
 * machine, four times that on a slow phone. It's due every COLLECT_EVERY steps and done between frames (`between`),
 * once the page has painted, if it fits in the time left before the next frame (judged by the last one's cost for each
 * step's garbage, times the steps since), or else at the first chance after COLLECT_OVERDUE steps whatever the time
 * left. A host that's never asked (the tests, the side-by-side proof) collects in the step after COLLECT_IN_STEP steps.
 */
const COLLECT_EVERY = 60;
const COLLECT_OVERDUE = 180;
const COLLECT_IN_STEP = 300;

/** What a collection is guessed to cost a step's garbage before one's been timed (ms), and the margin kept on the guess. */
const FIRST_COLLECT_GUESS = 4 / COLLECT_EVERY;
const COLLECT_MARGIN = 1.25;
/** Between frames with less time left than this (ms), the module isn't asked to work ahead (a chunk made ahead takes a fraction of a millisecond, a zone's plan several). */
const AHEAD_MIN_MS = 3;

const NO_TEXTS : string[] = [];

/** What every game's module exports for its host (see WasmHost), as the bindings give them. */
export interface WasmCoreExports {
    readonly memory : WebAssembly.Memory;
    /** Collects the module's garbage (asc's minimal runtime collects only when asked): only between calls, with nothing of the module running. */
    __collect() : void;
    /** Work ahead between frames, with about `msLeft` before the next. */
    between(msLeft : number) : void;
    /** How many texts the wire last written carries, and the texts. */
    wireTextCount() : number;
    wireTexts() : string[];
    /** The last frame's sprites: how many, and the first standing one. */
    spriteCount() : number;
    firstStanding() : number;
}

/** The same exports as the module itself gives them, before the bindings: a typed array is its place in memory. */
export interface WasmCoreRaw {
    spriteNumbers() : number;
    wireNumbers() : number;
}

/** The module stopped (an abort or a trap inside it): what it said, and where. */
export class WasmStopped extends Error {
    constructor(readonly cause : unknown) {
        super(`The game stopped: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
}

/**
 * The engine's part of a host running a game's WebAssembly module in the page: whether the module has stopped (and
 * telling of it once), when its garbage is collected (counted by the step, done between frames when it fits), the work
 * ahead between frames, the chunk worker, the wire and the frame's sprites read where they lie in its memory. A game's
 * host holds one and calls its own exports round it, each guarded: once the module stops, nothing calls into it again.
 */
export class WasmHost {
    readonly #game : WasmCoreExports;
    readonly #raw : WasmCoreRaw;
    readonly #memory : InPlace;
    /** What the module last wrote on the wire (`loadWire`). */
    readonly wire = new WireReader();
    #stopped : WasmStopped | null = null;
    #worker : ChunkWorker | null = null;
    #stepsSinceCollect = 0;
    /**
     * How long the last collection took for each step's garbage it freed (ms): whether the next fits between two frames
     * is judged by it, times the steps since (so one put off, and so bigger, doesn't make the next look as big).
     */
    #collectCostPerStep = FIRST_COLLECT_GUESS;
    /** Debug only (the hitch readout): told how long each collection of the module's garbage took, in ms. */
    onCollected : ((ms : number) => void) | null = null;
    /** Told once if the module stops, with what it said. */
    onStop : (stopped : WasmStopped) => void = (stopped) => console.error(stopped.message, stopped.cause);

    constructor(game : WasmCoreExports, raw : WasmCoreRaw) {
        this.#game = game;
        this.#raw = raw;
        this.#memory = new InPlace(game.memory);
    }

    /** Whether the module has stopped (see onStop). */
    get isStopped() : boolean {
        return this.#stopped !== null;
    }

    /** The module stopped with `error`: told once, and nothing calls into it again. */
    stop(error : unknown) : void {
        if (this.#stopped !== null) return;
        const stopped = this.#stopped = new WasmStopped(error);
        this.onStop(stopped);
    }

    /** A step is about to be taken: the garbage collected first if no one has asked for it between frames for long. */
    beforeStep() : void {
        if (++this.#stepsSinceCollect >= COLLECT_IN_STEP) this.collect();
    }

    /**
     * One thing between frames: the module's garbage collected, if that's due and fits in the time left (or is overdue);
     * else, with time enough, the module's own work ahead (a chunk made before it's wanted, a plan worked out early).
     */
    between(msLeft : number) : void {
        if (this.#stopped !== null) return;
        const steps = this.#stepsSinceCollect;
        const fits = msLeft >= this.#collectCostPerStep * steps * COLLECT_MARGIN;
        try {
            if (steps >= COLLECT_OVERDUE || (steps >= COLLECT_EVERY && fits)) {
                this.collect();
            } else if (msLeft >= AHEAD_MIN_MS) {
                this.#game.between(msLeft);
            }
            // What the worker's to make next, as there's room for it.
            this.#worker?.ask(performance.now());
        } catch (error) {
            this.stop(error);
        }
    }

    /** Collects the module's garbage now (never with any of the module on the stack: only between calls into it), timed. */
    collect() : void {
        const steps = this.#stepsSinceCollect;
        this.#stepsSinceCollect = 0;
        const started = performance.now();
        this.#game.__collect();
        const took = performance.now() - started;
        if (steps > 0) this.#collectCostPerStep = took / steps;
        const told = this.onCollected;
        if (told !== null) told(took);
    }

    /** What the module last wrote on the wire, read where it lies (its texts copied, if any), into `wire`. */
    loadWire() : WireReader {
        const game = this.#game;
        this.wire.load(this.#memory.f64(this.#raw.wireNumbers()), game.wireTextCount() === 0 ? NO_TEXTS : game.wireTexts());
        return this.wire;
    }

    /** The frame's sprites, read where they lie in the module's memory into the instances kept from frame to frame. */
    readSprites(list : SpriteList) : void {
        const game = this.#game;
        const count = game.spriteCount();
        const numbers = this.#memory.f64(this.#raw.spriteNumbers());
        list.firstStanding = game.firstStanding();
        list.count = count;
        const items = list.items;
        while (items.length < count) items.push(new SpriteInstance());
        for (let i = 0; i < count; i++) readSprite(numbers, i * SPRITE_STRIDE, items[i]);
    }

    /** A Float64Array of the module's at `pointer` (as its raw export gives it), read in place. */
    f64(pointer : number) : Float64Array {
        return this.#memory.f64(pointer);
    }

    /** Has chunks and plans made ahead by a worker (see ChunkWorker), asked for between frames. */
    useWorker(worker : ChunkWorker) : void {
        this.#worker = worker;
    }

    get worker() : ChunkWorker | null {
        return this.#worker;
    }

    /** The game is taken down: its worker stopped. */
    stopWorker() : void {
        this.#worker?.stop();
        this.#worker = null;
    }
}

/** Typed arrays read where they lie in the module's memory, made again only when the memory grows or the array moves. */
export class InPlace {
    readonly #memory : WebAssembly.Memory;
    #buffer : ArrayBuffer | null = null;
    #view : DataView | null = null;
    readonly #arrays = new Map<number, { start : number; array : Float64Array }>();
    readonly #f32 = new Map<number, { start : number; length : number; array : Float32Array }>();
    readonly #i32 = new Map<number, { start : number; length : number; array : Int32Array }>();
    readonly #u32 = new Map<number, { start : number; length : number; array : Uint32Array }>();
    readonly #u8 = new Map<number, { start : number; length : number; array : Uint8Array }>();

    constructor(memory : WebAssembly.Memory) {
        this.#memory = memory;
    }

    /** The Float64Array whose object is at `pointer` (as the module's own export gives it), in place. */
    f64(pointer : number) : Float64Array {
        const view = this.#viewNow();
        const start = view.getUint32(pointer + 4, true);
        const kept = this.#arrays.get(pointer);
        if (kept !== undefined && kept.start === start) return kept.array;
        const array = new Float64Array(this.#buffer!, start, view.getUint32(pointer + 8, true) / 8);
        this.#arrays.set(pointer, { start, array });
        return array;
    }

    /** As `f64`, a Float32Array (a game's sprite or light numbers kept as f32), in place. */
    f32(pointer : number) : Float32Array {
        return this.#typed(this.#f32, pointer, Float32Array.BYTES_PER_ELEMENT, (buffer, start, length) => new Float32Array(buffer, start, length));
    }

    /** As `f64`, an Int32Array, in place. */
    i32(pointer : number) : Int32Array {
        return this.#typed(this.#i32, pointer, Int32Array.BYTES_PER_ELEMENT, (buffer, start, length) => new Int32Array(buffer, start, length));
    }

    /** As `f64`, a Uint32Array, in place. */
    u32(pointer : number) : Uint32Array {
        return this.#typed(this.#u32, pointer, Uint32Array.BYTES_PER_ELEMENT, (buffer, start, length) => new Uint32Array(buffer, start, length));
    }

    /** As `f64`, a Uint8Array (a mask, a chunk's tiles), in place. */
    u8(pointer : number) : Uint8Array {
        return this.#typed(this.#u8, pointer, Uint8Array.BYTES_PER_ELEMENT, (buffer, start, length) => new Uint8Array(buffer, start, length));
    }

    /** The memory's view, every array kept over the old one forgotten when it has grown (its buffer is then a new one). */
    #viewNow() : DataView {
        const buffer = this.#memory.buffer;
        if (buffer !== this.#buffer) {
            this.#buffer = buffer;
            this.#view = new DataView(buffer);
            this.#arrays.clear();
            this.#f32.clear();
            this.#i32.clear();
            this.#u32.clear();
            this.#u8.clear();
        }
        return this.#view!;
    }

    /** The typed array whose object is at `pointer`, made afresh only when its data moved or its length changed. */
    #typed<T>(kept : Map<number, { start : number; length : number; array : T }>, pointer : number, bytes : number,
        make : (buffer : ArrayBuffer, start : number, length : number) => T) : T {
        const view = this.#viewNow();
        const start = view.getUint32(pointer + 4, true);
        const length = view.getUint32(pointer + 8, true) / bytes;
        const found = kept.get(pointer);
        if (found !== undefined && found.start === start && found.length === length) return found.array;
        const array = make(this.#buffer!, start, length);
        kept.set(pointer, { start, length, array });
        return array;
    }
}
