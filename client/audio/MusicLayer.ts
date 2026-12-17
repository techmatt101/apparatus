import { clamp01 } from '../../contract/math/easing';

/** A layer heard through a wall: quieter, and dull. */
export interface ThroughWall {
    /** How loud it is right up against the wall, against hearing it in full. */
    readonly volume : number;
    /** The low-pass's cutoff while it's only heard through the wall. */
    readonly hz : number;
    /** How quickly its volume follows the listener nearing or leaving the wall. */
    readonly followSeconds : number;
    /** How quickly its low-pass eases open as the listener goes in, or shut as they come out. */
    readonly filterEaseSeconds : number;
}

/** A track looped over the main music while something calls for it, each layer on a volume of its own. */
export interface MusicLayerSettings {
    /** The file it loops, from the top each time it starts. */
    readonly file : string;
    readonly volume : number;
    /** What the main music drops to, as a fraction of where it was, while this layer is on in full. */
    readonly ducksMainTo : number;
    readonly fadeInSeconds : number;
    readonly fadeOutSeconds : number;
    /** How quickly the main music dips as it comes on, if not over its fade in. */
    readonly duckSeconds? : number;
    /**
     * While it's sounding, every other layer falls silent, the main music drops to this layer's
     * `ducksMainTo` alone, and the main music's own fades wait until it's gone.
     */
    readonly takesOver? : boolean;
    /** Lets it be heard through a wall (`setThroughWall`): left out, it's only ever on or off. */
    readonly throughWall? : ThroughWall;
}

/** A layer of music, as whoever added it to the mixer turns it on and off. */
export interface MusicLayer {
    /** Whether it's on in full. */
    readonly isOn : boolean;
    /** How near the wall it's heard through the listener is, 0 (out of earshot) to 1 (right up against it). */
    readonly nearness : number;
    /** Whether it's playing at all: on, or heard through its wall. */
    readonly isPlaying : boolean;
    /** Turns it on in full, or off (still heard through its wall if near it). */
    setOn(isOn : boolean) : void;
    /**
     * Plays it muffled, as if through a wall, while the listener is near: `nearness` 0 (out of
     * earshot, so it stops) to 1 (right up against the wall). Only for a layer with `throughWall`.
     */
    setThroughWall(nearness : number) : void;
}

/**
 * One playing of a layer's track. Its own volume is its fade: in from silence as it starts, out
 * to silence as it stops, so one started again while the last is still going out comes in over it.
 */
export interface LayerCopy {
    readonly source : AudioBufferSourceNode;
    readonly gain : GainNode;
}

/** What it takes to follow a change in a layer: called with how quickly to get there. */
export type FollowLayer = (layer : Layer, seconds : number) => void;

/** A layer's state and its nodes, which the mixer builds and plays through. */
export class Layer implements MusicLayer {
    readonly settings : MusicLayerSettings;
    /**
     * How loud it is while it plays (in full, or by how near its wall the listener is), and its
     * low-pass if it can be heard through a wall: built with the audio context.
     */
    bus : GainNode | null = null;
    filter : BiquadFilterNode | null = null;
    /** The copy playing now, if any: there's none while its track is still loading. */
    copy : LayerCopy | null = null;
    /** When the last copy stopped will have faded right out, on the audio context's clock. */
    fadingUntil = 0;
    #isOn = false;
    #nearness = 0;
    readonly #follow : FollowLayer;

    constructor(settings : MusicLayerSettings, follow : FollowLayer) {
        this.settings = settings;
        this.#follow = follow;
    }

    get file() {
        return this.settings.file;
    }

    get isOn() {
        return this.#isOn;
    }

    get nearness() {
        return this.#nearness;
    }

    get isPlaying() {
        return this.#isOn || this.#nearness > 0;
    }

    /** Whether it can be heard in full right now: on, and its track playing. */
    get isSounding() {
        return this.#isOn && this.copy !== null;
    }

    setOn(isOn : boolean) {
        if (isOn === this.#isOn) return;
        this.#isOn = isOn;
        const { duckSeconds, fadeInSeconds, fadeOutSeconds } = this.settings;
        this.#follow(this, isOn ? duckSeconds ?? fadeInSeconds : fadeOutSeconds);
    }

    setThroughWall(nearness : number) {
        const wall = this.settings.throughWall;
        if (wall === undefined) return;
        const amount = clamp01(nearness);
        const isOn = amount > 0, wasOn = this.#nearness > 0;
        if (isOn === wasOn && Math.abs(amount - this.#nearness) < 0.02) return;
        this.#nearness = amount;
        this.#follow(this, wall.followSeconds);
    }
}
