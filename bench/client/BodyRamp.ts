/** How a `BodyRamp` adds bodies: how many at a time, how often, and the frame rate it keeps above. */
export interface BodyRampOptions {
    perAdd : number;
    everyMs : number;
    keepsAbove : number;
}

/** The ramp the bench was first run with: ten bodies every fifth of a second while the frames keep above 56 a second. */
export const BODY_RAMP : BodyRampOptions = { perAdd: 10, everyMs: 200, keepsAbove: 56 };

/** Frames averaged into each reading of the frame rate. */
const FRAMES_PER_READING = 64;
const NO_READING_YET = 1000;

/**
 * Adds bodies to a bench while its frames keep up: `perAdd` every `everyMs` until the frame rate, averaged over each
 * 64 frames it is told of (`frame`), falls to `keepsAbove` or below; then it stops and says how many it carried.
 */
export class BodyRamp {
    fps = NO_READING_YET;
    bodyCount = 0;
    readonly #add : (count : number) => void;
    readonly #options : BodyRampOptions;
    readonly #frameRates : number[] = [];
    #timer : ReturnType<typeof setInterval> | undefined;

    constructor(add : (count : number) => void, options : BodyRampOptions = BODY_RAMP) {
        this.#add = add;
        this.#options = options;
    }

    /** Starts adding, on the page's timers. */
    start() {
        const options = this.#options;
        const timer = setInterval(() => {
            if (this.fps > options.keepsAbove) {
                this.#add(options.perAdd);
                this.bodyCount += options.perAdd;
            } else {
                clearInterval(timer);
                console.info(`Bodies carried: ${this.bodyCount}`);
            }
        }, options.everyMs);
        this.#timer = timer;
    }

    stop() {
        clearInterval(this.#timer);
    }

    /** A frame `seconds` long has passed: once 64 have, their average rate is the new reading. */
    frame(seconds : number) {
        const rates = this.#frameRates;
        if (rates.length > FRAMES_PER_READING) {
            let sum = 0;
            for (let i = 0; i < rates.length; i++) sum += rates[i];
            this.fps = Math.trunc(sum / rates.length);
            rates.length = 0;
        }
        rates.push(1 / seconds);
    }
}
