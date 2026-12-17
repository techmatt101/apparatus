import { vi } from 'vitest';

/** One thing asked of an audio parameter, with the time it was asked for. */
export type ParamEvent =
    | { readonly kind : 'cancel'; readonly time : number }
    | { readonly kind : 'set'; readonly value : number; readonly time : number }
    | { readonly kind : 'ramp'; readonly value : number; readonly time : number }
    | { readonly kind : 'curve'; readonly value : number; readonly time : number }
    | { readonly kind : 'target'; readonly value : number; readonly time : number; readonly ease : number };

/** An AudioParam that keeps everything asked of it, in order. Its `value` only changes when it's set directly. */
export class FakeParam {
    value : number;
    readonly events : ParamEvent[] = [];

    constructor(value : number) {
        this.value = value;
    }

    cancelScheduledValues(time : number) {
        this.events.push({ kind: 'cancel', time });
    }

    setValueAtTime(value : number, time : number) {
        this.events.push({ kind: 'set', value, time });
    }

    linearRampToValueAtTime(value : number, time : number) {
        this.events.push({ kind: 'ramp', value, time });
    }

    exponentialRampToValueAtTime(value : number, time : number) {
        this.events.push({ kind: 'curve', value, time });
    }

    setTargetAtTime(value : number, time : number, ease : number) {
        this.events.push({ kind: 'target', value, time, ease });
    }

    /** The last ramp asked for, if any. */
    get lastRamp() : { value : number; time : number } | undefined {
        for (let i = this.events.length - 1; i >= 0; i--) {
            const event = this.events[i];
            if (event.kind === 'ramp') return { value: event.value, time: event.time };
        }
        return undefined;
    }

    /** The last eased change asked for, if any. */
    get lastTarget() : { value : number; time : number; ease : number } | undefined {
        for (let i = this.events.length - 1; i >= 0; i--) {
            const event = this.events[i];
            if (event.kind === 'target') return { value: event.value, time: event.time, ease: event.ease };
        }
        return undefined;
    }
}

export class FakeNode {
    readonly outputs : FakeNode[] = [];

    connect(node : FakeNode) {
        this.outputs.push(node);
        return node;
    }
}

export class FakeGain extends FakeNode {
    readonly gain = new FakeParam(1);
}

export class FakeFilter extends FakeNode {
    type = 'lowpass';
    readonly frequency = new FakeParam(350);
    readonly Q = new FakeParam(1);
}

/** An oscillator, keeping when it was started and stopped. */
export class FakeOscillator extends FakeNode {
    type = 'sine';
    readonly frequency = new FakeParam(440);
    readonly detune = new FakeParam(0);
    startedAt : number | null = null;
    stoppedAt : number | null = null;

    start(time = 0) {
        this.startedAt = time;
    }

    stop(time = 0) {
        this.stoppedAt = time;
    }
}

/** A compressor: only its settings. */
export class FakeCompressor extends FakeNode {
    readonly threshold = new FakeParam(-24);
    readonly knee = new FakeParam(30);
    readonly ratio = new FakeParam(12);
    readonly attack = new FakeParam(0.003);
    readonly release = new FakeParam(0.25);
}

/** A decoded file, as far as the fakes go: just its name. */
export interface FakeBuffer {
    readonly file : string;
    readonly duration : number;
}

export class FakeSource extends FakeNode {
    buffer : FakeBuffer | null = null;
    loop = false;
    loopStart = 0;
    loopEnd = 0;
    readonly playbackRate = { value: 1 };
    started : number[] | null = null;
    stoppedAt : number | null = null;

    get file() {
        return this.buffer?.file;
    }

    start(...args : number[]) {
        this.started = args;
    }

    stop(time = 0) {
        this.stoppedAt = time;
    }
}

/** Just enough of an AudioContext to mix with, keeping every node it makes. */
export class FakeAudioContext {
    static last : FakeAudioContext | null = null;
    state = 'running';
    /** Not zero, so a ramp's end shows it was measured from now. */
    currentTime = 5;
    readonly destination = new FakeNode();
    readonly gains : FakeGain[] = [];
    readonly filters : FakeFilter[] = [];
    readonly sources : FakeSource[] = [];
    readonly oscillators : FakeOscillator[] = [];
    readonly sampleRate = 8000;
    /** Every file decoded, by name, in order. */
    readonly decoded : string[] = [];

    constructor() {
        FakeAudioContext.last = this;
    }

    addEventListener() {}

    resume() {
        this.state = 'running';
        return Promise.resolve();
    }

    suspend() {
        this.state = 'suspended';
        return Promise.resolve();
    }

    createGain() {
        const gain = new FakeGain();
        this.gains.push(gain);
        return gain;
    }

    createBiquadFilter() {
        const filter = new FakeFilter();
        this.filters.push(filter);
        return filter;
    }

    createBuffer(_channels = 1, length = 1) {
        return { file: '(silence)', duration: 0, getChannelData: () => new Float32Array(length) };
    }

    createOscillator() {
        const oscillator = new FakeOscillator();
        this.oscillators.push(oscillator);
        return oscillator;
    }

    createDynamicsCompressor() {
        return new FakeCompressor();
    }

    createBufferSource() {
        const source = new FakeSource();
        this.sources.push(source);
        return source;
    }

    decodeAudioData(data : { readonly file : string }, resolve : (buffer : FakeBuffer) => void) {
        this.decoded.push(data.file);
        resolve({ file: data.file, duration: 60 });
    }

    /** The low-pass everything goes through on its way out. */
    get muffle() {
        const muffle = this.filters.find((filter) => filter.outputs.includes(this.destination));
        if (muffle === undefined) throw new Error('No muffle');
        return muffle;
    }

    /** The gain everything goes through before the muffle. */
    get master() {
        const master = this.gains.find((gain) => gain.outputs.includes(this.muffle));
        if (master === undefined) throw new Error('No master');
        return master;
    }

    /** Every source made to play a file, oldest first. */
    sourcesOf(file : string) {
        return this.sources.filter((source) => source.file === file);
    }

    /** The gain a source plays into first: its own volume. */
    envelopeOf(source : FakeSource) {
        const gain = source.outputs[0];
        if (!(gain instanceof FakeGain)) throw new Error(`No gain for ${source.file}`);
        return gain;
    }

    /** The bus a source plays through, past its own gain. */
    busOf(source : FakeSource) {
        const bus = this.envelopeOf(source).outputs[0];
        if (!(bus instanceof FakeGain)) throw new Error(`No bus for ${source.file}`);
        return bus;
    }

    /** The low-pass a node plays into. */
    filterAfter(node : FakeNode) {
        const filter = node.outputs[0];
        if (!(filter instanceof FakeFilter)) throw new Error('No filter');
        return filter;
    }
}

export interface FakeWebAudio {
    /** What's kept in localStorage, by key. */
    readonly storage : Map<string, string>;
    /** Files the fake server hasn't got, by name. */
    readonly missing : Set<string>;
    /** Every file fetched, by name, in order. */
    readonly fetched : string[];
    /** Lets every fetch and decode under way finish. */
    settle() : Promise<void>;
}

/** The name of a file from its URL: no folders, no extension. */
const fileOf = (url : string) => url.replace(/^.*\//, '').replace(/\.[^.]*$/, '');

/**
 * Puts a fake Web Audio, fetch and localStorage in place of the browser's, until
 * `vi.unstubAllGlobals()`. A storage that throws stands in for one a browser won't allow.
 */
export function installFakeWebAudio(options : { storageThrows? : boolean } = {}) : FakeWebAudio {
    FakeAudioContext.last = null;
    const storage = new Map<string, string>();
    const missing = new Set<string>();
    const fetched : string[] = [];
    const localStorage = {
        getItem(key : string) {
            if (options.storageThrows === true) throw new Error('not allowed');
            return storage.get(key) ?? null;
        },
        setItem(key : string, value : string) {
            if (options.storageThrows === true) throw new Error('not allowed');
            storage.set(key, value);
        },
    };
    vi.stubGlobal('window', { AudioContext: FakeAudioContext, addEventListener: () => {}, localStorage });
    vi.stubGlobal('fetch', (url : string) => {
        const file = fileOf(url);
        fetched.push(file);
        const ok = !missing.has(file);
        const bytes = { file, slice: () => ({ file }) };
        return Promise.resolve({ ok, status: ok ? 200 : 404, arrayBuffer: () => Promise.resolve(bytes) });
    });
    return {
        storage,
        missing,
        fetched,
        settle: () => new Promise((resolve) => setTimeout(resolve, 0)),
    };
}
