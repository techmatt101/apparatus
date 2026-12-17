import { CHUNK_SIZE, chunkId, chunkKey } from '../../contract/world/constants';
import { ChunkData } from '../../contract/world/chunk';
import { Signal } from '../util/Signal';
import { IVector } from '../../contract/world/IVector';
import { ChunkEvent, ChunkEventLog } from '../../contract/world/chunkEvents';
import { sortStably, StableSorter } from '../util/sortStably';
import { setValuesOf, valuesOf } from '../util/collections';
import { ChunkSpot, ChunksAhead } from './ChunksAhead';

export interface ChunkSource<D extends ChunkData = ChunkData> {
    readonly version : number;
    /**
     * Whether the chunks are generated from a seed as she goes (a ChunkStreamer), not built by hand. Asked
     * in place of `instanceof ChunkStreamer`, which asc reads as ChunkStreamer<ChunkData> (the default type
     * argument) and so never matches a house's ChunkStreamer<HouseChunkData>.
     */
    readonly isGenerated : boolean;
    /** The chunk at (cx, cy) while it's loaded, or null. */
    chunkAt(cx : number, cy : number) : D | null;
    chunks() : readonly D[];
    /** A chunk came in, or went. */
    readonly loaded : Signal<D>;
    readonly unloaded : Signal<D>;
    /** What happened to the chunks since whoever paints them last read it (loaded, unloaded, changed), in order: they clear it once read. */
    readonly events : ChunkEventLog;
    /** A chunk was made ahead, before it's wanted (see ChunkStreamer.prepareAhead): it will load just as it is, if it loads. A source that makes none never says so. */
    readonly madeAhead : Signal<D>;
    /** Says a loaded chunk looks different now (a secret room in it opened), so its picture is painted afresh. */
    changed(cx : number, cy : number) : void;
}

class ChunkRange {
    minCx! : number;
    maxCx! : number;
    minCy! : number;
    maxCy! : number;
}

const LOAD_MARGIN_CHUNKS : number = 1;
const UNLOAD_MARGIN_CHUNKS : number = 2;
/** Chunks are made ahead (`prepareAhead`) this far round what's wanted, and a chunk made ahead is let go once it's further off than AHEAD_KEPT_CHUNKS. */
const AHEAD_MARGIN_CHUNKS : number = 2;
const AHEAD_KEPT_CHUNKS : number = 3;
/** How far ahead (in chunks, at the speed the focus has been moving in chunks a step) the chunks made ahead are aimed. */
const AHEAD_STEPS : number = 30;
/** How quickly the focus's speed is learnt from its steps. */
const SPEED_LEARNT : number = 0.2;
/** One a frame: each new chunk is painted (by the client, as it reads `events`) and greyed, and two at once was a visible hitch on phones. They load a chunk ahead of the screen, so one a frame keeps up. */
const CHUNKS_GENERATED_PER_UPDATE : number = 1;

/**
 * What makes a ChunkStreamer's chunks, for a game that keeps them to make again: `make` gives the chunk at (cx, cy) as
 * the seed makes it, and `recycle` is handed each chunk once it has unloaded and every listener has heard (a chunk made
 * ahead and let go is not handed back). A maker that pools its chunks makes one from those handed back.
 */
export abstract class ChunkMaker<D extends ChunkData> {
    abstract make(seed : number, cx : number, cy : number) : D;

    /** Takes back a chunk that's unloaded, to make another from: nothing unless the maker keeps them. */
    recycle(chunk : D) : void {}
}

/** A ChunkMaker that calls a function, and keeps nothing (what `new ChunkStreamer(seed, generate)` makes with). */
class MakesWith<D extends ChunkData> extends ChunkMaker<D> {
    private readonly generate : (seed : number, cx : number, cy : number) => D;

    constructor(generate : (seed : number, cx : number, cy : number) => D) {
        super();
        this.generate = generate;
    }

    make(seed : number, cx : number, cy : number) : D {
        const generate = this.generate;
        return generate(seed, cx, cy);
    }
}

/** How a ChunkStreamer streams: as it always has unless a game says otherwise. */
export class ChunkStreamerOptions<D extends ChunkData> {
    /** How many missing chunks `update` loads at most, nearest first. */
    loadsPerUpdate : i32 = i32(CHUNKS_GENERATED_PER_UPDATE);
    /** Whether the first `update` loads every chunk wanted round the focus at once, as `loadAround` does. */
    loadsAllAtFirstUpdate : boolean = false;
    /** What makes the chunks, in place of the function the streamer was given (one that pools them, say), or null. */
    maker : ChunkMaker<D> | null = null;
}

export function chunkIndexOf(position : number) : number {
    return Math.floor(position / CHUNK_SIZE);
}

/** A chunk not loaded yet, and how far it is from the middle of what's wanted. */
class Missing {
    cx : number = 0;
    cy : number = 0;
    distance : number = 0;
}

/** How the chunks loaded so far came to be made: elsewhere (another instance of the game), here between frames, or here as they loaded. */
export class ChunkOrigins {
    madeElsewhere : i32 = 0;
    madeAhead : i32 = 0;
    madeAtLoad : i32 = 0;
}

/** A chunk made ahead (by its place among them) with how soon it's expected to load (see ChunkStreamer.loadRank). */
class RankedChunk {
    index : i32 = 0;
    rank : number = 0;
}

function lowerRankFirst(a : RankedChunk, b : RankedChunk) : i32 {
    return a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0;
}

/** Moving at least this fast along an axis (chunks a step) counts as heading that way. */
const HEADING_SPEED : number = 0.002;

function nearerSpotFirst(a : ChunkSpot, b : ChunkSpot) : i32 {
    return a.distance < b.distance ? -1 : a.distance > b.distance ? 1 : 0;
}

function nearerFirst(a : Missing, b : Missing) : i32 {
    return a.distance < b.distance ? -1 : a.distance > b.distance ? 1 : 0;
}

function rangeAroundInto(range : ChunkRange, focus : IVector, halfWidth : number, halfHeight : number, marginChunks : number) : ChunkRange {
    range.minCx = chunkIndexOf(focus.x - halfWidth) - marginChunks;
    range.maxCx = chunkIndexOf(focus.x + halfWidth) + marginChunks;
    range.minCy = chunkIndexOf(focus.y - halfHeight) - marginChunks;
    range.maxCy = chunkIndexOf(focus.y + halfHeight) + marginChunks;
    return range;
}

function isInRange(range : ChunkRange, cx : number, cy : number) : boolean {
    return cx >= range.minCx && cx <= range.maxCx && cy >= range.minCy && cy <= range.maxCy;
}

export function isInChunk(chunk : ChunkData, point : IVector) : boolean {
    return chunkIndexOf(point.x) === chunk.cx && chunkIndexOf(point.y) === chunk.cy;
}

export class ChunkStreamer<D extends ChunkData = ChunkData> implements ChunkSource<D> {
    readonly seed : number;
    readonly isGenerated : boolean = true;
    readonly events : ChunkEventLog = new ChunkEventLog();
    readonly loaded : Signal<D> = new Signal<D>();
    readonly unloaded : Signal<D> = new Signal<D>();
    /** Makes the chunk at (cx, cy) of the world grown from a seed. */
    private maker : ChunkMaker<D>;
    private loadsPerUpdate : number;
    private loadsAllAtNextUpdate : boolean;
    private chunksValue : Map<i32, D> = new Map<i32, D>();
    private chunkList : D[] = [];
    private versionValue : number = 0;
    private wanted : ChunkRange | null = null;
    private wantedCx : number = 0;
    private wantedCy : number = 0;
    /** Chunks made ahead of time (see prepareAhead), taken from here as they load: whoever made them. */
    readonly ahead : ChunksAhead<D> = new ChunksAhead<D>();
    /** Chunks asked of another instance of the game (askAhead) and not here yet, and those of `ahead` made there, by key. */
    private asked : Map<i32, ChunkSpot> = new Map<i32, ChunkSpot>();
    private madeElsewhere : Set<i32> = new Set<i32>();
    /** How the chunks loaded so far came to be made (for the hitch readout). */
    readonly origins : ChunkOrigins = new ChunkOrigins();
    /** Where the focus was (in chunks), how fast it's been moving (chunks a step), and the half view it was given. */
    private focusCx : number = 0;
    private focusCy : number = 0;
    private speedCx : number = 0;
    private speedCy : number = 0;
    private hasFocus : boolean = false;
    private halfWidth : number = 0;
    private halfHeight : number = 0;
    /** The chunks missing from what's wanted, nearest first, and every Missing made so far to fill it: kept from step to step. */
    private missing : Missing[] = [];
    private spareMissing : Missing[] = [];
    private missingSorter : StableSorter<Missing> = new StableSorter<Missing>();
    /** The ranges `retarget` works out, kept from step to step. */
    private keptRange : ChunkRange = new ChunkRange();
    private wantedRange : ChunkRange = new ChunkRange();

    /** `generate` makes the chunk at (cx, cy) from the seed; `options` say how to stream, if not as ever (see ChunkStreamerOptions). */
    constructor(seed : number, generate : (seed : number, cx : number, cy : number) => D, options : ChunkStreamerOptions<D> | null = null) {
        this.seed = seed;
        const maker = options !== null ? options.maker : null;
        this.maker = maker !== null ? maker : new MakesWith<D>(generate);
        this.loadsPerUpdate = options !== null ? options.loadsPerUpdate : CHUNKS_GENERATED_PER_UPDATE;
        this.loadsAllAtNextUpdate = options !== null && options.loadsAllAtFirstUpdate;
    }

    get madeAhead() : Signal<D> {
        return this.ahead.kept;
    }

    /** Whether the chunk at (cx, cy) has been made ahead and is waiting to load. */
    isMadeAhead(cx : number, cy : number) : boolean {
        return this.ahead.has(cx, cy);
    }

    get version() : number {
        return this.versionValue;
    }

    get loadedCount() : number {
        return this.chunkList.length;
    }

    chunks() : readonly D[] {
        return this.chunkList;
    }

    chunkAt(cx : number, cy : number) : D | null {
        const id = chunkId(cx, cy);
        return this.chunksValue.has(id) ? this.chunksValue.get(id)! : null;
    }

    /** Lets every chunk go at once, as the game is taken down: no one is told (whoever painted them lets their pictures go too). */
    stop() : void {
        this.chunksValue.clear();
        this.chunkList = [];
        this.wanted = null;
        this.events.clear();
        this.ahead.clear();
        this.asked.clear();
        this.madeElsewhere.clear();
    }

    /**
     * Makes one chunk ahead of time, if there's one to make (see nextAhead), and keeps it in `ahead` until it's loaded,
     * which then takes it in place of making it then, or it's let go once the focus has moved well away. Making a chunk
     * is a matter of the seed and where it is alone, so what's loaded, when, and in what order, are just as they would
     * be: only the time it's made in moves (between frames, see SimHost.between). With `onlyWanted`, only a chunk
     * already wanted (about to load), even one asked of another instance of the game (see askAhead) and not here yet.
     * Returns whether it made one.
     */
    prepareAhead(onlyWanted : boolean = false) : boolean {
        const spots = this.nextAhead(1, onlyWanted ? LOAD_MARGIN_CHUNKS : AHEAD_MARGIN_CHUNKS, !onlyWanted);
        if (spots.length === 0) return false;
        this.ahead.keep(this.maker.make(this.seed, spots[0].cx, spots[0].cy));
        return true;
    }

    /**
     * Up to `count` chunks for another instance of the game to make ahead (see nextAhead), each counted as asked for so
     * it isn't asked for again while it's round her. What it makes comes back through `keepMadeElsewhere`.
     */
    askAhead(count : i32) : ChunkSpot[] {
        const spots = this.nextAhead(count, AHEAD_MARGIN_CHUNKS, true);
        for (let i = 0; i < spots.length; i++) {
            const spot = spots[i];
            this.asked.set(chunkId(spot.cx, spot.cy), spot);
        }
        return spots;
    }

    /**
     * A chunk another instance of the game made ahead, from the same seed: kept as one made here is, unless it's loaded
     * already (or made here meanwhile). Returns whether it was kept.
     */
    keepMadeElsewhere(chunk : D) : boolean {
        const id = chunkId(chunk.cx, chunk.cy);
        this.asked.delete(id);
        if (this.chunksValue.has(id) || this.ahead.has(chunk.cx, chunk.cy)) return false;
        this.madeElsewhere.add(id);
        this.ahead.keep(chunk);
        return true;
    }

    /**
     * The chunks made ahead and waiting, in the order they're expected to load, up to `count`: first those already
     * wanted (missing from what's loaded round her), in the order the streamer loads them; then the row or column that
     * comes into what's wanted next as she goes the way she's going, then the one after; then the rest, nearest where
     * she's heading first (see loadRank).
     */
    aheadInOrder(count : i32) : D[] {
        const ahead = this.ahead;
        const ranked : RankedChunk[] = [];
        for (let i = 0; i < ahead.count; i++) {
            const chunk = ahead.at(i);
            const entry = new RankedChunk();
            entry.index = i;
            entry.rank = this.loadRank(chunk.cx, chunk.cy);
            ranked.push(entry);
        }
        sortStably(ranked, lowerRankFirst);
        const ordered : D[] = [];
        for (let i = 0; i < ranked.length && i < count; i++) ordered.push(ahead.at(ranked[i].index));
        return ordered;
    }

    /** The chunk made ahead for (cx, cy), if one is waiting to load (left where it is). */
    madeAheadAt(cx : number, cy : number) : D | null {
        for (let i = 0; i < this.ahead.count; i++) {
            const chunk = this.ahead.at(i);
            if (chunk.cx === cx && chunk.cy === cy) return chunk;
        }
        return null;
    }

    /**
     * How soon a chunk is expected to load, lowest first: already wanted (0 and up, by distance from the focus's chunk,
     * as generateMissingChunks orders them); in the row or column that comes into what's wanted with the next chunk she
     * crosses the way she's going (1000 and up), or the one after (2000 and up); anywhere else (3000 and up, by distance
     * from where she's heading).
     */
    private loadRank(cx : number, cy : number) : number {
        const wanted = this.wanted;
        if (wanted === null) return 3000;
        const fromFocus = Math.hypot(cx - this.wantedCx, cy - this.wantedCy);
        if (isInRange(wanted, cx, cy)) return fromFocus;
        const stepX : number = this.speedCx > HEADING_SPEED ? 1 : this.speedCx < -HEADING_SPEED ? -1 : 0;
        const stepY : number = this.speedCy > HEADING_SPEED ? 1 : this.speedCy < -HEADING_SPEED ? -1 : 0;
        for (let k = 1; k <= 2 && (stepX !== 0 || stepY !== 0); k++) {
            const shiftX = stepX * k, shiftY = stepY * k;
            const isInShifted = cx >= wanted.minCx + shiftX && cx <= wanted.maxCx + shiftX && cy >= wanted.minCy + shiftY && cy <= wanted.maxCy + shiftY;
            if (isInShifted) return k * 1000 + Math.hypot(cx - this.wantedCx - shiftX, cy - this.wantedCy - shiftY);
        }
        const aimCx = this.focusCx + this.speedCx * AHEAD_STEPS;
        const aimCy = this.focusCy + this.speedCy * AHEAD_STEPS;
        return 3000 + Math.hypot(cx + 0.5 - aimCx, cy + 0.5 - aimCy);
    }

    /** Forgets every chunk asked of another instance of the game and not here yet: made here, as ever, if wanted. */
    forgetAsked() : void {
        this.asked.clear();
    }

    isLoaded(cx : number, cy : number) : boolean {
        return this.chunksValue.has(chunkId(cx, cy));
    }

    /** Whether a chunk's been asked of another instance of the game and isn't here yet. */
    isAsked(cx : number, cy : number) : boolean {
        return this.asked.has(chunkId(cx, cy));
    }

    /**
     * The chunks to make ahead next, in the order they're expected to load (see loadRank), up to `count`: of the chunks round
     * what's wanted (`margin` past its edge) that are neither loaded nor made ahead already (nor, with `skipAsked`,
     * asked of another instance of the game).
     */
    nextAhead(count : i32, margin : number, skipAsked : boolean) : ChunkSpot[] {
        const found : ChunkSpot[] = [];
        if (this.wanted === null || !this.hasFocus) return found;
        const range = this.aheadRange(margin);
        for (let cy = range.minCy; cy <= range.maxCy; cy++) {
            for (let cx = range.minCx; cx <= range.maxCx; cx++) {
                const id = chunkId(cx, cy);
                if (this.chunksValue.has(id) || this.ahead.has(cx, cy) || (skipAsked && this.asked.has(id))) continue;
                const spot = new ChunkSpot();
                spot.cx = cx;
                spot.cy = cy;
                spot.distance = this.loadRank(cx, cy);
                found.push(spot);
            }
        }
        sortStably(found, nearerSpotFirst);
        if (found.length > count) found.length = count;
        return found;
    }

    /** The chunks round the focus's last place, `margin` chunks past its half view. */
    private aheadRange(margin : number) : ChunkRange {
        return {
            minCx: chunkIndexOf((this.focusCx * CHUNK_SIZE) - this.halfWidth) - margin,
            maxCx: chunkIndexOf((this.focusCx * CHUNK_SIZE) + this.halfWidth) + margin,
            minCy: chunkIndexOf((this.focusCy * CHUNK_SIZE) - this.halfHeight) - margin,
            maxCy: chunkIndexOf((this.focusCy * CHUNK_SIZE) + this.halfHeight) + margin,
        };
    }

    /** The chunk at (cx, cy) as the seed makes it: the one made ahead, if there is one (taken), or made now. */
    private made(cx : number, cy : number) : D {
        const ahead = this.ahead.take(cx, cy);
        if (ahead === null) {
            this.origins.madeAtLoad++;
            return this.maker.make(this.seed, cx, cy);
        }
        const id = chunkId(cx, cy);
        if (this.madeElsewhere.has(id)) {
            this.madeElsewhere.delete(id);
            this.origins.madeElsewhere++;
        } else {
            this.origins.madeAhead++;
        }
        return ahead;
    }

    /** Lets go of the chunks made ahead that the focus has moved well away from. */
    private forgetFarAhead() : void {
        if (this.ahead.count === 0 && this.asked.size === 0) return;
        const kept = this.aheadRange(AHEAD_KEPT_CHUNKS);
        this.ahead.forgetOutside(kept.minCx, kept.maxCx, kept.minCy, kept.maxCy);
        // Asked of another instance and still not here, or made there and let go: forgotten too, to be asked for again if wanted.
        const asked = valuesOf(this.asked);
        for (let i = 0; i < asked.length; i++) {
            if (!isInRange(kept, asked[i].cx, asked[i].cy)) this.asked.delete(chunkId(asked[i].cx, asked[i].cy));
        }
        const elsewhere = setValuesOf(this.madeElsewhere);
        for (let i = 0; i < elsewhere.length; i++) {
            if (!this.ahead.hasId(elsewhere[i])) this.madeElsewhere.delete(elsewhere[i]);
        }
    }

    changed(cx : number, cy : number) : void {
        if (this.chunksValue.has(chunkId(cx, cy))) this.events.record(ChunkEvent.CHANGED, cx, cy);
    }

    update(focus : IVector, halfWidth : number, halfHeight : number) : void {
        this.retarget(focus, halfWidth, halfHeight);
        const loadsAll = this.loadsAllAtNextUpdate;
        this.loadsAllAtNextUpdate = false;
        this.generateMissingChunks(loadsAll ? Infinity : this.loadsPerUpdate);
    }

    loadAround(focus : IVector, halfWidth : number, halfHeight : number) : void {
        this.retarget(focus, halfWidth, halfHeight);
        this.generateMissingChunks(Infinity);
    }

    private retarget(focus : IVector, halfWidth : number, halfHeight : number) : void {
        const kept = rangeAroundInto(this.keptRange, focus, halfWidth, halfHeight, UNLOAD_MARGIN_CHUNKS);
        const chunkList = this.chunkList;
        for (let i = chunkList.length - 1; i >= 0; i--) {
            if (!isInRange(kept, chunkList[i].cx, chunkList[i].cy)) {
                this.unload(chunkList[i]);
            }
        }
        this.wanted = rangeAroundInto(this.wantedRange, focus, halfWidth, halfHeight, LOAD_MARGIN_CHUNKS);
        this.wantedCx = chunkIndexOf(focus.x);
        this.wantedCy = chunkIndexOf(focus.y);
        // Where it's heading, for the chunks made ahead: nothing the chunks loaded depend on.
        const cx = focus.x / CHUNK_SIZE;
        const cy = focus.y / CHUNK_SIZE;
        const movedCx = cx - this.focusCx;
        const movedCy = cy - this.focusCy;
        if (!this.hasFocus || Math.abs(movedCx) > 1 || Math.abs(movedCy) > 1) {
            // Sent somewhere (a teleport, the start): no way to tell where it's heading yet.
            this.speedCx = 0;
            this.speedCy = 0;
        } else {
            this.speedCx += (movedCx - this.speedCx) * SPEED_LEARNT;
            this.speedCy += (movedCy - this.speedCy) * SPEED_LEARNT;
        }
        this.focusCx = cx;
        this.focusCy = cy;
        this.hasFocus = true;
        this.halfWidth = halfWidth;
        this.halfHeight = halfHeight;
        this.forgetFarAhead();
    }

    private generateMissingChunks(limit : number) : void {
        const wanted = this.wanted;
        if (wanted === null) return;

        const missing = this.missing, spare = this.spareMissing;
        for (let i = 0; i < missing.length; i++) spare.push(missing[i]);
        missing.length = 0;
        for (let cy = wanted.minCy; cy <= wanted.maxCy; cy++) {
            for (let cx = wanted.minCx; cx <= wanted.maxCx; cx++) {
                if (!this.chunksValue.has(chunkId(cx, cy))) {
                    const chunk = spare.length > 0 ? spare.pop()! : new Missing();
                    chunk.cx = cx;
                    chunk.cy = cy;
                    chunk.distance = Math.hypot(cx - this.wantedCx, cy - this.wantedCy);
                    missing.push(chunk);
                }
            }
        }
        this.missingSorter.sort(missing, nearerFirst);

        const count = Math.min(missing.length, limit);
        for (let i = 0; i < count; i++) {
            this.load(this.made(missing[i].cx, missing[i].cy));
        }
    }

    private load(data : D) : void {
        const chunk = data;
        chunk.key = chunkKey(data.cx, data.cy);
        chunk.listIndex = this.chunkList.length;
        this.chunksValue.set(chunkId(data.cx, data.cy), chunk);
        this.chunkList.push(chunk);
        this.versionValue++;
        this.events.record(ChunkEvent.LOADED, chunk.cx, chunk.cy);
        this.loaded.emit(chunk);
    }

    private unload(chunk : D) : void {
        this.chunksValue.delete(chunkId(chunk.cx, chunk.cy));
        this.removeFromChunkList(chunk);
        this.versionValue++;
        this.events.record(ChunkEvent.UNLOADED, chunk.cx, chunk.cy);
        this.unloaded.emit(chunk);
        this.maker.recycle(chunk);
    }

    private removeFromChunkList(chunk : D) : void {
        const chunkList = this.chunkList;
        const last = chunkList.pop()!;
        if (last !== chunk) {
            chunkList[chunk.listIndex] = last;
            last.listIndex = chunk.listIndex;
        }
    }
}
