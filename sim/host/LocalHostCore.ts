import { Camera } from '../view/Camera';
import { ChunkStreamer } from '../world/ChunkStreamer';
import { NumbersReader } from '../../contract/host/NumbersReader';
import { ChunkData } from '../../contract/world/chunk';
import { Spot } from '../../contract/world/IVector';

/**
 * The engine's part of a host running a game's world in this page (as TypeScript, or inside the WebAssembly module):
 * the camera the chunks stream round, the streamer (null for a level with nothing to stream), and the chunks made
 * ahead between frames, here or by another instance of the game (`isMadeElsewhere`). Generic over the game's chunk
 * (`D`), so it names nothing of what a game keeps in one. A game's host holds one and hands it the work that is the
 * same for every game; what a game makes beside its chunks, and how it reads one sent from elsewhere, stay the game's.
 */
export class LocalHostCore<D extends ChunkData> {
    readonly camera : Camera;
    readonly streamer : ChunkStreamer<D> | null;
    /** Whether another instance of the game makes the chunks ahead (see `madeElsewhere`). */
    isMadeElsewhere : bool = false;
    /** Reads what the other instance sends (`reader`). */
    private readonly madeReader : NumbersReader = new NumbersReader();

    constructor(camera : Camera, streamer : ChunkStreamer<D> | null) {
        this.camera = camera;
        this.streamer = streamer;
    }

    /** Streams the chunks round where the camera is heading (or is), for a step that isn't paused. */
    follow() : void {
        const camera = this.camera;
        const target = camera.target;
        const streamer = this.streamer;
        if (streamer !== null) streamer.update(target !== null ? target : camera.pos, camera.halfView.x, camera.halfView.y);
    }

    /**
     * Between frames: whether that's all there's time for, or a chunk was made ahead (the next one she's heading for,
     * as the seed makes it; with chunks made elsewhere, only one about to be wanted). False leaves time for the game's
     * own work ahead.
     */
    madeAheadBetween(msLeft : number) : boolean {
        if (msLeft <= 0) return true;
        const streamer = this.streamer;
        return streamer !== null && streamer.prepareAhead(this.isMadeElsewhere);
    }

    /** Whether another instance makes the chunks ahead; turned off, what was asked of it and never came is made here again. */
    madeElsewhere(isOn : bool) : void {
        this.isMadeElsewhere = isOn;
        if (isOn) return;
        const streamer = this.streamer;
        if (streamer !== null) streamer.forgetAsked();
    }

    /** Up to `count` chunks for the other instance to make, nearest to where she's heading first, each added to `out` as `kind`, cx, cy. */
    askAhead(count : i32, kind : number, out : number[]) : void {
        const streamer = this.streamer;
        if (streamer === null) return;
        const spots = streamer.askAhead(count);
        for (let i = 0; i < spots.length; i++) {
            out.push(kind);
            out.push(spots[i].cx);
            out.push(spots[i].cy);
        }
    }

    /** What the other instance sent, to read from. */
    reader(numbers : Float64Array) : NumbersReader {
        return this.madeReader.load(numbers);
    }

    /** Whether a chunk made elsewhere is still wanted: not loaded, and not already made ahead here. */
    isWanted(cx : number, cy : number) : boolean {
        const streamer = this.streamer;
        return streamer !== null && !streamer.isLoaded(cx, cy) && !streamer.isMadeAhead(cx, cy);
    }

    /** Keeps a chunk made elsewhere for the streamer to load as if made here. */
    keepMadeElsewhere(chunk : D) : void {
        const streamer = this.streamer;
        if (streamer !== null) streamer.keepMadeElsewhere(chunk);
    }

    /** How the chunks loaded so far came to be made, all told: elsewhere, here between frames, here as they loaded. */
    chunkOrigins() : Float64Array {
        const out = new Float64Array(3);
        const streamer = this.streamer;
        if (streamer === null) return out;
        out[0] = streamer.origins.madeElsewhere;
        out[1] = streamer.origins.madeAhead;
        out[2] = streamer.origins.madeAtLoad;
        return out;
    }

    /** The chunks made ahead in the order they're expected to load, up to `count`, as cx, cy pairs. */
    aheadInOrder(count : i32) : Float64Array {
        const streamer = this.streamer;
        if (streamer === null) return new Float64Array(0);
        const chunks = streamer.aheadInOrder(count);
        const out = new Float64Array(chunks.length * 2);
        for (let i = 0; i < chunks.length; i++) {
            out[i * 2] = chunks[i].cx;
            out[i * 2 + 1] = chunks[i].cy;
        }
        return out;
    }

    /** A chunk made ahead and waiting to load, or null. */
    madeAheadAt(cx : number, cy : number) : D | null {
        const streamer = this.streamer;
        return streamer === null ? null : streamer.madeAheadAt(cx, cy);
    }

    /** The screen changed: its middle (CSS pixels), how far in the world is drawn, and the UI's scale. */
    resize(screenCentreX : number, screenCentreY : number, zoom : number, uiScale : number) : void {
        const screenCentre : Spot = { x: screenCentreX, y: screenCentreY };
        this.camera.resize(screenCentre, zoom);
        this.camera.uiScale = uiScale;
    }

    /** Takes the streaming down for good. */
    stop() : void {
        const streamer = this.streamer;
        if (streamer !== null) streamer.stop();
    }
}

