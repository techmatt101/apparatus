/** What the page tells the chunk worker. */
export enum WorkerAsk {
    START,
    MAKE,
}

/** What the chunk worker tells the page. */
export enum WorkerTold {
    READY,
    MADE,
    FAILED,
}

export interface StartMessage {
    kind : WorkerAsk.START;
    /** The compiled module, or null to fetch and compile it from `url` (a browser that won't send one). */
    module : WebAssembly.Module | null;
    url : string;
    /** What the game's maker starts from, as numbers the game wrote (its `aheadSetupNumbers`): the worker only hands them on. */
    setup : Float64Array;
}

export interface MakeMessage {
    kind : WorkerAsk.MAKE;
    id : number;
    /** A MadeKind, and its a and b (see `sim/host/ChunkMaker.ts`). */
    made : number;
    a : number;
    b : number;
}

export type ToWorker = StartMessage | MakeMessage;

export interface ReadyMessage {
    kind : WorkerTold.READY;
    /** From being told to start to ready (ms), and the size of its memory (bytes). */
    ms : number;
    memory : number;
}

export interface MadeMessage {
    kind : WorkerTold.MADE;
    id : number;
    numbers : Float64Array;
    /** How long making it took in the worker (ms), and its memory since (bytes). */
    ms : number;
    memory : number;
}

export interface FailedMessage {
    kind : WorkerTold.FAILED;
    error : string;
}

export type FromWorker = ReadyMessage | MadeMessage | FailedMessage;
