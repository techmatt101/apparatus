/**
 * A chunk worker: an instance of a game's module of its own, playing no game, that makes the chunks and plans for the
 * instance the page plays (see ChunkWorker). Told first to start (the compiled module, or where to fetch it if the
 * browser couldn't send it, and the setup), then to make each thing wanted; it answers ready once, then with each thing
 * made, its numbers moved across, not copied. A game's worker script is one line round it (`runMakerWorker(instantiate)`).
 */
import { WorkerAsk, WorkerTold, type StartMessage, type MakeMessage, type ToWorker } from './chunkWorkerMessages';

/** The worker's own garbage is collected after this many things made (it keeps nothing between them but the plans' caches). */
const COLLECT_EVERY = 8;

/** What the chunk worker needs of a game's module: its maker (`makerStart`, `makerMake`), its memory and its collector. */
export interface MakerExports {
    readonly memory : WebAssembly.Memory;
    __collect() : void;
    makerStart(setup : Float64Array) : void;
    makerMake(made : number, a : number, b : number) : Float64Array;
}

/** The bindings' `instantiate` for a game's module (its `virtual:<game>-wasm`). */
export type InstantiateMaker = (module : WebAssembly.Module, imports : object) => Promise<MakerExports>;

interface WorkerScope {
    onmessage : ((event : MessageEvent<ToWorker>) => void) | null;
    postMessage(message : unknown, transfer? : Transferable[]) : void;
}
let scope : WorkerScope;
let instantiate : InstantiateMaker;

let game : MakerExports | null = null;
let made = 0;
const waiting : MakeMessage[] = [];

async function start(message : StartMessage) : Promise<void> {
    const began = performance.now();
    try {
        const module = message.module ?? await WebAssembly.compileStreaming(fetch(message.url));
        const started = await instantiate(module, {});
        started.makerStart(message.setup);
        game = started;
        scope.postMessage({ kind: WorkerTold.READY, ms: performance.now() - began, memory: started.memory.buffer.byteLength });
        while (waiting.length > 0) make(waiting.shift()!);
    } catch (error) {
        scope.postMessage({ kind: WorkerTold.FAILED, error: String(error) });
    }
}

function make(message : MakeMessage) : void {
    const making = game;
    if (making === null) {
        waiting.push(message);
        return;
    }
    try {
        const began = performance.now();
        const numbers = making.makerMake(message.made, message.a, message.b);
        if (++made % COLLECT_EVERY === 0) making.__collect();
        scope.postMessage({ kind: WorkerTold.MADE, id: message.id, numbers, ms: performance.now() - began, memory: making.memory.buffer.byteLength }, [numbers.buffer]);
    } catch (error) {
        game = null;
        scope.postMessage({ kind: WorkerTold.FAILED, error: String(error) });
    }
}

/** Runs this worker as a game's chunk worker, its module made with the game's `instantiate`: called once, by the game's own worker script. */
export function runMakerWorker(instantiateModule : InstantiateMaker) : void {
    instantiate = instantiateModule;
    scope = self as unknown as WorkerScope;
    scope.onmessage = (event) => {
        const message = event.data;
        if (message.kind === WorkerAsk.START) void start(message);
        else make(message);
    };
}
