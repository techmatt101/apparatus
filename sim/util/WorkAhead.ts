/**
 * One piece of work done ahead of when the rules want it, which changes nothing they'll see: a plan worked out early
 * and kept, from what can't change (the seed, what the level was built with), so it's the same plan whenever it's
 * worked out. It must not draw a random number, change the world or tell anyone anything.
 */
export abstract class AheadJob {
    /** Does one piece of the work; false if there was none left to do. */
    abstract doSome() : boolean;
}

/**
 * The work the world can do ahead of time, between frames (see SimHost.between): each feature with a plan it would
 * otherwise work out in the middle of a step (as a chunk loads) adds a job from its constructor. One piece at a time,
 * the first job with any left first.
 */
export class WorkAhead {
    private readonly jobs : AheadJob[] = [];
    /**
     * Whether another instance of the game is working out the zones' plans and sending them (see SimHost.madeElsewhere):
     * a job for a plan it sends does nothing meanwhile.
     */
    isElsewhere : boolean = false;

    add(job : AheadJob) : void {
        this.jobs.push(job);
    }

    /** Does one piece of the first job with any left; false if none had any. */
    doSome() : boolean {
        const jobs = this.jobs;
        for (let i = 0; i < jobs.length; i++) {
            if (jobs[i].doSome()) return true;
        }
        return false;
    }
}
