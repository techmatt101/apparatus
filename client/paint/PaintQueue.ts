/**
 * A piece of the paint worker's work, done a slice at a time: `step()` does the next slice and says whether it's finished.
 * A request is one slice; a long job (a floor, piece by piece) is many, with messages heard between them.
 */
export interface PaintJob {
    readonly id : number;
    /** Lower is sooner. */
    readonly priority : number;
    step() : boolean;
    /** Lets go of what it holds, if it's dropped part way (cancelled while under way). */
    stop? () : void;
}

/** A job waiting or under way, and when it was asked for. */
class Queued {
    isBegun = false;

    constructor(readonly job : PaintJob, readonly order : number) {}
}

/**
 * The paint worker's jobs, in the order they're to be done: the lowest priority number first, and of one priority the
 * oldest. A job is begun when it's first handed out (`next`), and stays in the queue until it's finished (`finish`); a
 * begun job is handed out again by the same rule, so a more urgent one asked for meanwhile goes first between its slices.
 * A job may be cancelled whether begun or not: one under way is dropped before its next slice (and told, `stop`).
 */
export class PaintQueue {
    readonly #queued : Queued[] = [];
    #asked = 0;

    /** How many jobs are waiting or under way. */
    get size() : number {
        return this.#queued.length;
    }

    add(job : PaintJob) {
        this.#queued.push(new Queued(job, this.#asked++));
    }

    /** Takes a job out of the queue, begun or not (one under way is told to stop): true if it was there. */
    cancel(id : number) : boolean {
        const at = this.#queued.findIndex((queued) => queued.job.id === id);
        if (at < 0) return false;
        const [queued] = this.#queued.splice(at, 1);
        if (queued.isBegun) queued.job.stop?.();
        return true;
    }

    /** The job to do a slice of next (now begun), or null if there's none. */
    next() : PaintJob | null {
        let best : Queued | null = null;
        for (const queued of this.#queued) {
            if (best === null || queued.job.priority < best.job.priority || (queued.job.priority === best.job.priority && queued.order < best.order)) best = queued;
        }
        if (best === null) return null;
        best.isBegun = true;
        return best.job;
    }

    /** Takes a finished (or failed) job out of the queue. */
    finish(job : PaintJob) {
        const at = this.#queued.findIndex((queued) => queued.job === job);
        if (at >= 0) this.#queued.splice(at, 1);
    }
}
