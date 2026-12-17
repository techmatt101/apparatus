/** Kept back from the time left before the next frame, for the browser's own work. */
const SAFETY_MS = 1.5;
/** A frame interval outside these (ms) is the loop stopping and starting, not the screen's rate. */
const SHORTEST_INTERVAL = 4;
const LONGEST_INTERVAL = 50;
/** How quickly the screen's rate is learnt from the frames' intervals. */
const LEARN = 0.1;

/**
 * Work in the time between a painted frame and the next: `afterPaint` (at the end of a frame) posts a task, which the
 * browser runs once it has painted the frame, and the task is told about how long is left before the next frame
 * should begin (from when this one began and the screen's rate, learnt from the frames as they come). At most one
 * task waits at a time.
 */
export class BetweenFrames {
    readonly #channel = new MessageChannel();
    readonly #run : (msLeft : number) => void;
    readonly #clock : () => number;
    #waiting = false;
    #frameAt = 0;
    #interval = 1000 / 60;
    #isStopped = false;

    constructor(run : (msLeft : number) => void, clock : () => number = () => performance.now()) {
        this.#run = run;
        this.#clock = clock;
        this.#channel.port1.onmessage = () => this.#ran();
    }

    /** A frame began now. */
    frameBegan() : void {
        const now = this.#clock();
        const interval = now - this.#frameAt;
        if (interval > SHORTEST_INTERVAL && interval < LONGEST_INTERVAL) this.#interval += (interval - this.#interval) * LEARN;
        this.#frameAt = now;
    }

    /** The frame is done: the work runs once the browser has painted it. */
    afterPaint() : void {
        if (this.#waiting || this.#isStopped) return;
        this.#waiting = true;
        this.#channel.port2.postMessage(null);
    }

    /** No more work: a task already posted does nothing. */
    stop() : void {
        this.#isStopped = true;
        this.#channel.port1.onmessage = null;
        this.#channel.port1.close();
        this.#channel.port2.close();
    }

    #ran() : void {
        this.#waiting = false;
        if (this.#isStopped) return;
        this.#run(this.#frameAt + this.#interval - SAFETY_MS - this.#clock());
    }
}
