/*
 * Pictures copied to the GPU whose canvases may not be given back yet. `copyExternalImageToTexture` returns at once,
 * but the WebGPU spec reads the source's pixels in the copy's queue-timeline steps, not at the call (MDN says the
 * picture is "captured at the exact moment" of the call, and Chrome does read it there, but a browser that reads
 * late would copy whatever was painted on the canvas since). So a canvas handed over is given back (`free`) only
 * once the queue has done every operation enqueued up to the copy (`GPUQueue.onSubmittedWorkDone()`, which covers
 * the queue's own operations as well as submitted command buffers, and resolves too once the device is lost).
 * `flush` gives every one back at once: the device that would have read them is gone (lost and replaced, or destroyed).
 */

/** Says when the work enqueued so far is done (`device.queue.onSubmittedWorkDone()`). */
export type WhenDone = () => Promise<unknown>;

export class CopiesInFlight {
    readonly #whenDone : WhenDone;
    /** Each copy's `free`, until it's been called. */
    readonly #waiting = new Set<() => void>();

    constructor(whenDone : WhenDone) {
        this.#whenDone = whenDone;
    }

    /** How many copies are still waiting to give their canvas back. */
    get count() : number {
        return this.#waiting.size;
    }

    /** A copy was just enqueued: `free` is called once it's done, never before, and only once. */
    add(free : () => void) {
        const waiting = this.#waiting;
        waiting.add(free);
        const settle = () => {
            if (waiting.delete(free)) free();
        };
        // Rejected (never, by the spec) counts as done: nothing is left waiting for good.
        this.#whenDone().then(settle, settle);
    }

    /** Every canvas given back now: nothing will read them. */
    flush() {
        const all = [...this.#waiting];
        this.#waiting.clear();
        for (const free of all) free();
    }
}
