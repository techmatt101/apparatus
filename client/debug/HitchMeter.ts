import { FloorCounts } from '../chunks/FloorSource';
import { PictureCounts } from '../paint/PictureSupply';

/** The parts a frame's work is split into, for the hitch readout. */
export enum FramePart {
    /** The rules' step (inside the module, with a collection of its garbage if one fell in it). */
    STEP,
    /** Getting things across the module's edge: the frame, the events and effects and the chunks' log, and hearing them. */
    ACROSS,
    /** Painting: the chunks' pictures, the colour on them and the frame itself. */
    PAINT,
    /** Everything else the frame does (input, the HUD, the painters' clocks). */
    OTHER,
}

/** What one frame did and how long each part took, in milliseconds. */
export class FrameRecord {
    /** When the frame began (the page's clock). */
    at = 0;
    /** From this frame's start to the next frame's start: what the player sees as this frame's length (0 until the next arrives). */
    gap = 0;
    /** The frame's own work, all parts together. */
    work = 0;
    step = 0;
    across = 0;
    paint = 0;
    other = 0;
    /** Chunks that came in, and the time taking them took (part of `paint`). */
    chunks = 0;
    chunkPictures = 0;
    /** A collection of the module's garbage (0 none), wherever it ran: inside the step, or between frames. */
    collection = 0;
    /** Work the host did between this frame and the next, which play never sees (a collection, chunks made ahead). */
    between = 0;
    /** Pictures left out of this frame as not ready (their sprites' pictures hadn't come from the paint worker). */
    skipped = 0;
    /** How the chunks that came in were made: by the chunk worker, here between frames, or here in the step as they loaded. */
    fromWorker = 0;
    madeAhead = 0;
    madeInStep = 0;
    /** Things the chunk worker made, handed to the game after this frame, and the time that took on this thread. */
    taken = 0;
    takenMs = 0;

    copy(from : FrameRecord) : FrameRecord {
        Object.assign(this, from);
        return this;
    }
}

/**
 * What the pictures hold as the frame ends, in bytes: on this page, the floor pictures come from the paint worker and
 * not yet copied to the GPU; and what the GPU holds (the floor's pictures, its colour masks, and every texture). The
 * page paints no picture, so it has no canvases of its own to count.
 */
export class PictureMemory {
    waitingFloorBytes = 0;
    floorTextures = 0;
    floorTextureBytes = 0;
    maskTextures = 0;
    maskTextureBytes = 0;
    textureBytes = 0;
}

const MB = 1048576;
const megabytes = (bytes : number) => `${(bytes / MB).toFixed(1)}M`;

/** The readout's line for what the pictures hold. */
export function memoryLine(memory : PictureMemory) : string {
    return `floors waiting ${megabytes(memory.waitingFloorBytes)}`
        + ` | gpu floor ${memory.floorTextures} ${megabytes(memory.floorTextureBytes)} masks ${memory.maskTextures} all ${megabytes(memory.textureBytes)}`;
}

/**
 * The curtain over the game while the view isn't ready (its floors not come): how often it fell during play,
 * how long it was down all told and at the longest, how many times it gave up waiting, how long it was down as the last
 * level started (that wait is not a fall), and of the last fall: how long, and how many steps the game ran behind it
 * (while chunks in view were still loading) and the game time they covered.
 */
export class CurtainCounts {
    falls = 0;
    downMs = 0;
    longestMs = 0;
    gaveUp = 0;
    startMs = 0;
    lastMs = 0;
    lastSteps = 0;
    lastStepMs = 0;

    reset() {
        this.falls = this.downMs = this.longestMs = this.gaveUp = this.startMs = this.lastMs = this.lastSteps = this.lastStepMs = 0;
    }
}

/** The readout's line for the floors from the paint worker: asked for, come, cancelled, failed and let go of; paint times and round trips, mean and worst (ms). */
export function floorsLine(floors : FloorCounts) : string {
    const mean = (ms : number) => (floors.arrived === 0 ? 0 : ms / floors.arrived).toFixed(0);
    return `floors: asked ${floors.asked} came ${floors.arrived} cancelled ${floors.cancelled} failed ${floors.failed} let go ${floors.letGo}`
        + ` | paint ${mean(floors.paintMs)}/${floors.paintMsWorst.toFixed(0)} trip ${mean(floors.roundTripMs)}/${floors.roundTripMsWorst.toFixed(0)}`;
}

/**
 * The readout's line for the sprites' pictures from the paint worker: requests asked for, come (of them, read from its
 * store) and failed, the pictures they brought and those the GPU lost since; paint times, store reads and round trips,
 * mean and worst (ms); and pictures left out as not ready, in the last frame and all told, the frames that left any out
 * and the longest run of them (ms).
 */
export function picturesLine(pictures : PictureCounts) : string {
    const mean = (ms : number, count : number) => (count === 0 ? 0 : ms / count).toFixed(0);
    const painted = pictures.arrived - pictures.stored;
    return `pictures: asked ${pictures.asked} came ${pictures.arrived} (${pictures.stored} stored, ${pictures.pictures} pics) failed ${pictures.failed} lost ${pictures.lost}`
        + ` | paint ${mean(pictures.paintMs, painted)}/${pictures.paintMsWorst.toFixed(0)} read ${mean(pictures.readMs, pictures.stored)}/${pictures.readMsWorst.toFixed(0)}`
        + ` trip ${mean(pictures.roundTripMs, pictures.arrived)}/${pictures.roundTripMsWorst.toFixed(0)}`
        + ` | skipped ${pictures.skippedNow} now, ${pictures.skipped} in ${pictures.framesSkipping} frames, longest ${pictures.longestSkipMs.toFixed(0)}ms`;
}

/** The readout's line for the curtain. */
export function curtainLine(curtain : CurtainCounts) : string {
    return `curtain: fell ${curtain.falls} for ${curtain.downMs.toFixed(0)}ms (longest ${curtain.longestMs.toFixed(0)}) gave up ${curtain.gaveUp}`
        + ` | start ${curtain.startMs.toFixed(0)}ms | last ${curtain.lastMs.toFixed(0)}ms ${curtain.lastSteps} steps ${curtain.lastStepMs.toFixed(0)}ms unseen`;
}

/** The worst of one second. */
export class SecondRecord {
    /** The second, on the page's clock (whole seconds). */
    second = 0;
    /** The longest gap between two frames in it, and the most work one frame did. */
    worstGap = 0;
    worstWork = 0;
    frames = 0;
}

/** A frame is long when the next one is this late: at 60 a second, it missed its turn. */
export const LONG_FRAME_MS = 20;
/** A gap longer than this is the loop stopping (paused, the tab hidden), not a slow frame. */
const STOPPED_MS = 500;
/** How many frames are kept whole (half a minute at 60 a second), how many seconds' worst, how many long frames told of. */
const FRAMES_KEPT = 2048;
const SECONDS_KEPT = 10;
const LONG_KEPT = 6;

/**
 * A number a game keeps for the readout beside the meter's own (entities, collision pairs, lights in view, draw calls):
 * its name, and how to read it. It is read once as each frame finishes (`HitchMeter.addCounter`).
 */
export interface HitchCounter {
    readonly name : string;
    readonly read : () => number;
}

/** A game's counter as the last finished frame left it. */
export interface HitchCount {
    readonly name : string;
    readonly value : number;
}

/** What the hitch meter's `report()` gives (a game may offer it on its debug console). */
export interface HitchReport {
    frames : number;
    /** Frames whose next came more than LONG_FRAME_MS later. */
    long : number;
    /** The last seconds' worst gap and work, oldest first. */
    seconds : SecondRecord[];
    /** The mean of each part over the frames kept. */
    mean : { work : number; step : number; across : number; paint : number; other : number };
    /** The last few long frames, oldest first. */
    longFrames : FrameRecord[];
    /** What the pictures hold now (2D canvases and the GPU's textures), or null if nobody says. */
    memory : PictureMemory | null;
    /** The paint worker's floors, and the curtain while the view waits for them. */
    floors : FloorCounts;
    curtain : CurtainCounts;
    /** The sprites' pictures from the paint worker. */
    pictures : PictureCounts;
    /** Each of the game's counters (`addCounter`) as the last finished frame left it, in the order they were added. */
    counts : HitchCount[];
}

/**
 * The hitch readout's measure (the page makes one for every game; the debug menu's Frame hitches shows it): each frame's work split into the rules'
 * step, getting things across the module's edge, and painting (`lap` after each part), what happened in it (chunks
 * in and their pictures, a collection, sprites painted for the first time), and how long until the next frame began.
 * It keeps the last half minute of frames, the worst of each of the last ten seconds and the last few long frames.
 * The page's clock is read only here and by those who time a part for it.
 */
export class HitchMeter {
    private readonly kept : FrameRecord[] = [];
    /** Where the next frame goes in `kept` once it's full. */
    private next = 0;
    private current : FrameRecord | null = null;
    private lapAt = 0;
    /** The worst of each of the last seconds, oldest first. */
    readonly seconds : SecondRecord[] = [];
    /** The last few long frames, oldest first. */
    readonly longFrames : FrameRecord[] = [];
    /** Frames finished, and how many of them were long, since the start or the last reset. */
    frameCount = 0;
    longCount = 0;
    private readonly mean = new FrameRecord();
    private readonly clock : () => number;
    private readonly counters : HitchCounter[] = [];
    private readonly counted : number[] = [];

    constructor(clock : () => number = () => performance.now()) {
        this.clock = clock;
    }

    /**
     * Adds a game's counter to the readout, after those it has: `read` is called once as each frame finishes, and what
     * it gave is the counter's value (`count`, `report().counts`) until the next finishes. Returns its place, for `count`.
     */
    addCounter(name : string, read : () => number) : number {
        this.counters.push({ name, read });
        this.counted.push(0);
        return this.counters.length - 1;
    }

    /** How many counters the game has added. */
    get counterCount() : number {
        return this.counters.length;
    }

    /** The name of the counter at `index` (the order they were added). */
    counterName(index : number) : string {
        return this.counters[index].name;
    }

    /** The counter at `index` as the last finished frame left it (0 before one has). */
    count(index : number) : number {
        return this.counted[index];
    }

    /** A frame begins: the one before it is finished, its gap known. */
    frameStarted() : void {
        const now = this.clock();
        const last = this.current;
        if (last !== null) this.finish(last, now);
        const record = this.kept.length < FRAMES_KEPT ? new FrameRecord() : this.kept[this.next];
        record.copy(EMPTY);
        record.at = now;
        if (this.kept.length < FRAMES_KEPT) this.kept.push(record);
        this.next = (this.next + 1) % FRAMES_KEPT;
        this.current = record;
        this.lapAt = now;
    }

    /** The time since the last lap (or the frame's start) went on `part`. */
    lap(part : FramePart) : void {
        const record = this.current;
        if (record === null) return;
        const now = this.clock();
        const spent = now - this.lapAt;
        this.lapAt = now;
        record.work += spent;
        switch (part) {
            case FramePart.STEP: record.step += spent; break;
            case FramePart.ACROSS: record.across += spent; break;
            case FramePart.PAINT: record.paint += spent; break;
            default: record.other += spent; break;
        }
    }

    /** Chunks came in this frame, taken in `ms`. */
    chunksLoaded(count : number, ms : number) : void {
        const record = this.current;
        if (record === null || count === 0) return;
        record.chunks += count;
        record.chunkPictures += ms;
    }

    /** Pictures left out of this frame as not ready. */
    picturesSkipped(count : number) : void {
        const record = this.current;
        if (record !== null) record.skipped += count;
    }

    /** The module's garbage was collected, in `ms` (inside this frame's step, or after it). */
    collected(ms : number) : void {
        const record = this.current;
        if (record !== null) record.collection += ms;
    }

    /** How the chunks loaded this frame were made (see FrameRecord.fromWorker). */
    chunksMade(fromWorker : number, madeAhead : number, madeInStep : number) : void {
        const record = this.current;
        if (record === null) return;
        record.fromWorker += fromWorker;
        record.madeAhead += madeAhead;
        record.madeInStep += madeInStep;
    }

    /** Something the chunk worker made was handed to the game, taking `ms` on this thread. */
    tookFromWorker(ms : number) : void {
        this.workerTaken++;
        const record = this.current;
        if (record === null) return;
        record.taken++;
        record.takenMs += ms;
    }

    /** What the readout says of the chunk worker (its start, its memory, how much it's sent), or null with none. */
    workerLine : () => string | null = () => null;
    /** What the readout says of the GPU's last frame (draw calls, instances, bytes uploaded, texture memory), or null with no GPU (a test). */
    gpuLine : () => string | null = () => null;
    /** What the pictures hold now, on 2D canvases and on the GPU, or null if nobody says. */
    memory : () => PictureMemory | null = () => null;
    /** Things the chunk worker has made and handed over, all told. */
    workerTaken = 0;
    /** The floors from the paint worker, and the curtain while the view waits for them, kept from level to level. */
    readonly floors = new FloorCounts();
    readonly curtain = new CurtainCounts();
    /** The sprites' pictures from the paint worker, kept from level to level. */
    readonly pictures = new PictureCounts();

    /** The host worked between this frame and the next for `ms`. */
    workedBetween(ms : number) : void {
        const record = this.current;
        if (record !== null) record.between += ms;
    }

    private finish(record : FrameRecord, now : number) : void {
        const counters = this.counters, counted = this.counted;
        for (let i = 0; i < counters.length; i++) counted[i] = counters[i].read();
        const gap = now - record.at;
        if (gap > STOPPED_MS) return;
        record.gap = gap;
        this.frameCount++;
        if (gap > LONG_FRAME_MS) {
            this.longCount++;
            const told = this.longFrames.length < LONG_KEPT ? new FrameRecord() : this.longFrames.shift()!;
            this.longFrames.push(told.copy(record));
        }
        const second = Math.floor(record.at / 1000);
        let worst = this.seconds.length > 0 ? this.seconds[this.seconds.length - 1] : null;
        if (worst === null || worst.second !== second) {
            worst = this.seconds.length < SECONDS_KEPT ? new SecondRecord() : this.seconds.shift()!;
            worst.second = second;
            worst.worstGap = 0;
            worst.worstWork = 0;
            worst.frames = 0;
            this.seconds.push(worst);
        }
        worst.frames++;
        worst.worstGap = Math.max(worst.worstGap, gap);
        worst.worstWork = Math.max(worst.worstWork, record.work);
    }

    /** Forgets everything measured so far. */
    reset() : void {
        this.kept.length = 0;
        this.next = 0;
        this.current = null;
        this.seconds.length = 0;
        this.longFrames.length = 0;
        this.frameCount = 0;
        this.longCount = 0;
        this.floors.reset();
        this.curtain.reset();
        this.pictures.reset();
    }

    /** Every finished frame kept, oldest first (the last half minute), copied. */
    frames() : FrameRecord[] {
        const kept = this.kept;
        const ordered = kept.length < FRAMES_KEPT ? [...kept] : [...kept.slice(this.next), ...kept.slice(0, this.next)];
        return ordered.filter((record) => record.gap > 0).map((record) => new FrameRecord().copy(record));
    }

    /** The mean of each part over the last `count` frames finished (one record, reused). */
    recentMean(count : number) : FrameRecord {
        const mean = this.mean.copy(EMPTY);
        const kept = this.kept;
        let taken = 0;
        for (let back = 1; back <= kept.length && taken < count; back++) {
            const record = kept[(this.next - back + kept.length * 2) % kept.length];
            if (record.gap === 0) continue;
            taken++;
            mean.gap += record.gap;
            mean.work += record.work;
            mean.step += record.step;
            mean.across += record.across;
            mean.paint += record.paint;
            mean.other += record.other;
        }
        if (taken > 0) {
            mean.gap /= taken;
            mean.work /= taken;
            mean.step /= taken;
            mean.across /= taken;
            mean.paint /= taken;
            mean.other /= taken;
        }
        return mean;
    }

    /** What the readout shows, as plain data. */
    report() : HitchReport {
        const frames = this.frames();
        const mean = { work: 0, step: 0, across: 0, paint: 0, other: 0 };
        for (const frame of frames) {
            mean.work += frame.work;
            mean.step += frame.step;
            mean.across += frame.across;
            mean.paint += frame.paint;
            mean.other += frame.other;
        }
        const count = Math.max(frames.length, 1);
        for (const key of Object.keys(mean) as (keyof typeof mean)[]) mean[key] /= count;
        return {
            frames: this.frameCount,
            long: this.longCount,
            seconds: this.seconds.map((second) => Object.assign(new SecondRecord(), second)),
            mean,
            longFrames: this.longFrames.map((record) => new FrameRecord().copy(record)),
            memory: this.memory(),
            floors: Object.assign(new FloorCounts(), this.floors),
            curtain: Object.assign(new CurtainCounts(), this.curtain),
            pictures: Object.assign(new PictureCounts(), this.pictures),
            counts: this.counters.map((counter, i) => ({ name: counter.name, value: this.counted[i] })),
        };
    }
}

const EMPTY = new FrameRecord();
