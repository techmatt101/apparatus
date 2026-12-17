/**
 * A count down from `total` to zero by the time each `tick` is given, stopping at zero: a cooldown,
 * a flash fading, a line said for a while. Ticked once a frame by its owner, so it runs by whatever
 * clock that is (game time, a cutscene's own).
 */
export class Countdown {
    private leftValue : number = 0;
    private totalValue : number = 0;

    /** How long is left: 0 once it's run out, or before it's started. */
    get left() : number {
        return this.leftValue;
    }

    /** What it was last started from. */
    get total() : number {
        return this.totalValue;
    }

    get isRunning() : boolean {
        return this.leftValue > 0;
    }

    /** How much of the total is left: 1 as it starts, down to 0 as it runs out (0 too if started from 0). */
    get fractionLeft() : number {
        return this.totalValue > 0 ? this.leftValue / this.totalValue : 0;
    }

    /** Starts it counting down from `total`, from wherever it was. */
    start(total : number) : void {
        this.totalValue = total;
        this.leftValue = total;
    }

    /** Stops it where it is, as if it had run out (without `tick` saying so). */
    stop() : void {
        this.leftValue = 0;
    }

    /** Counts it down by `dt`, never below 0: true on the tick it runs out, and only that one. */
    tick(dt : number) : boolean {
        const was = this.leftValue;
        this.leftValue = Math.max(was - dt, 0);
        return was > 0 && this.leftValue === 0;
    }
}

/** How long an Every waits each time it starts again, asked there and then (a random wait, say). */
export abstract class Wait {
    abstract next() : number;
}

/**
 * Something that happens every so often: each `tick` counts down by its `dt`, and on the tick it
 * reaches zero it goes off (`tick` returns true) and starts again, from a fixed time or from what a
 * Wait says there and then (`Every.drawn`). What's left over past zero isn't carried on.
 */
export class Every {
    private leftValue : number;
    private readonly every : number;
    private readonly wait : Wait | null;

    /** Goes off every `every`; `first` is how long until it first does (by default `every`). */
    constructor(every : number, first : number = every, wait : Wait | null = null) {
        this.every = every;
        this.wait = wait;
        this.leftValue = first;
    }

    /** One that waits whatever `wait` says each time it starts again, first going off after `first`. */
    static drawn(wait : Wait, first : number) : Every {
        return new Every(0, first, wait);
    }

    /** How long until it next goes off. */
    get left() : number {
        return this.leftValue;
    }

    /** Starts its wait again: it next goes off after `wait`, and carries on as before. */
    restart(wait : number) : void {
        this.leftValue = wait;
    }

    /** Counts down by `dt`: true if it went off, when it starts again. */
    tick(dt : number) : boolean {
        this.leftValue -= dt;
        if (this.leftValue <= 0) {
            const wait = this.wait;
            this.leftValue = wait !== null ? wait.next() : this.every;
            return true;
        }
        return false;
    }
}
