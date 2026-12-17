import { WorkerAsk, WorkerTold, type FromWorker, type MakeMessage, type StartMessage } from './chunkWorkerMessages';

/** How many things are asked of the worker at once: the next few chunks she's heading for, and a zone's tables. */
const DEPTH = 4;
/** An answer this late (ms) is given up on: its place is asked for again if it's still wanted (the game makes it itself meanwhile). */
const GIVE_UP_MS = 4000;

/** What the worker makes for: the host playing the game (WasmSim). */
export interface MadeFor {
    /** Up to `count` things wanted (three numbers each, see SimHost.wantedElsewhere). */
    wantedElsewhere(count : number) : Float64Array;
    takeMadeElsewhere(numbers : Float64Array) : void;
    madeElsewhere(isOn : boolean) : void;
}

/**
 * The page's side of the chunk worker (`makerWorker.ts`): starts it with the compiled module (or, if the browser won't
 * send one, where to fetch it) and what it needs of this game, asks it for what the game wants made ahead as there's
 * room, and hands what comes back to the game as it arrives (always between calls into the module: a message is a task
 * of its own). The game makes everything itself until the worker is ready, and from then on whatever's about to be
 * wanted and hasn't come. A worker that fails is logged and let go, and the game goes on making everything itself.
 */
export class ChunkWorker {
    readonly #worker : Worker;
    readonly #for : MadeFor;
    readonly #pending = new Map<number, number>();
    #nextId = 0;
    #isReady = false;
    #isGone = false;
    /** From being started to ready (ms), and the worker's memory as it last said (bytes). */
    startMs = 0;
    memory = 0;
    /** Told how long handing each thing made to the game took on this thread (ms). */
    onTaken : ((ms : number) => void) | null = null;

    /** `setup` is what the game's maker starts from, as numbers (the game's own; `aheadSetupNumbers`). */
    constructor(worker : Worker, module : WebAssembly.Module, url : string, setup : Float64Array, madeFor : MadeFor) {
        this.#worker = worker;
        this.#for = madeFor;
        worker.onmessage = (event : MessageEvent<FromWorker>) => this.#heard(event.data);
        worker.onerror = (event) => this.#fail(event.message);
        const start : StartMessage = { kind: WorkerAsk.START, module, url, setup };
        try {
            worker.postMessage(start);
        } catch {
            // A browser that can't send a compiled module: the worker fetches and compiles its own.
            worker.postMessage({ ...start, module: null });
        }
    }

    get isReady() : boolean {
        return this.#isReady && !this.#isGone;
    }

    /** Asks for as much as there's room for of what the game wants made ahead. */
    ask(now : number) : void {
        if (!this.isReady) return;
        for (const [id, at] of this.#pending) if (now - at > GIVE_UP_MS) this.#pending.delete(id);
        const room = DEPTH - this.#pending.size;
        if (room <= 0) return;
        const wanted = this.#for.wantedElsewhere(room);
        for (let i = 0; i + 2 < wanted.length; i += 3) {
            const id = this.#nextId++;
            this.#pending.set(id, now);
            const message : MakeMessage = { kind: WorkerAsk.MAKE, id, made: wanted[i], a: wanted[i + 1], b: wanted[i + 2] };
            this.#worker.postMessage(message);
        }
    }

    /** Lets the worker go (the game's taken down). */
    stop() : void {
        this.#isGone = true;
        this.#worker.terminate();
    }

    #heard(message : FromWorker) : void {
        if (this.#isGone) return;
        switch (message.kind) {
            case WorkerTold.READY:
                this.#isReady = true;
                this.startMs = message.ms;
                this.memory = message.memory;
                this.#for.madeElsewhere(true);
                break;
            case WorkerTold.MADE: {
                this.#pending.delete(message.id);
                this.memory = message.memory;
                const began = performance.now();
                this.#for.takeMadeElsewhere(message.numbers);
                this.onTaken?.(performance.now() - began);
                break;
            }
            default:
                this.#fail(message.error);
        }
    }

    #fail(error : string) : void {
        if (this.#isGone) return;
        console.error(`The chunk worker stopped, so the game makes its chunks itself: ${error}`);
        this.stop();
        this.#for.madeElsewhere(false);
    }
}
