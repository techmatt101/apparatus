import { IVector } from '../../contract/world/IVector';

/*
 * Watchers that notice something walking about is stuck. They only notice: each is told every frame where
 * the thing is and whether it's trying to get somewhere, and says when it's stuck. What to do about it
 * (plan another way, give up, hop it clear) is the walker's own business.
 */

/** What a ProgressWatch made of a frame: one slow window short of stuck, stuck, or nothing to say. */
export enum Progress {
    STRIKE,
    STUCK,
    NONE,
}

/** How a ProgressWatch judges: a window of `every`, `atLeast` to get in it, `strikes` slow windows to be stuck. */
export class ProgressRules {
    every : number = 0;
    atLeast : number = 0;
    strikes : number = 0;
}

/** How a LoiterWatch judges: within `radius` of one spot for `time`. */
export class LoiterRules {
    radius : number = 0;
    time : number = 0;
}

/** How a HeadwayWatch judges: less than `share` of a stride's worth of moving, for `time`. */
export class HeadwayRules {
    share : number = 0;
    time : number = 0;
}

/**
 * Too little progress over a sampling window, several windows running. Every `every` of time spent trying, it
 * checks how far the thing got since the last check: less than `atLeast` is a strike, and `strikes` in a row
 * is stuck (the count starting again). A window that gets far enough clears the strikes. A frame not trying
 * starts the window again from where it stands, but keeps the strikes, so stopping between tries doesn't
 * let it off.
 */
export class ProgressWatch {
    private readonly every : number;
    private readonly atLeast : number;
    private readonly strikesToStuck : number;
    private time : number = 0;
    private strikesValue : i32 = 0;
    private fromX : number = 0;
    private fromY : number = 0;

    constructor(options : ProgressRules) {
        this.every = options.every;
        this.atLeast = options.atLeast;
        this.strikesToStuck = options.strikes;
    }

    /** Slow windows in a row so far. */
    get strikes() : number {
        return this.strikesValue;
    }

    /** Starts afresh from here: no strikes, a new window. */
    reset(pos : IVector) : void {
        this.strikesValue = 0;
        this.time = 0;
        this.fromX = pos.x;
        this.fromY = pos.y;
    }

    /** Takes in a frame of `dt`, the thing at `pos`: a strike on a window that ended short, stuck on the last strike. */
    update(pos : IVector, dt : number, isTrying : boolean) : Progress {
        if (!isTrying) {
            this.time = 0;
            this.fromX = pos.x;
            this.fromY = pos.y;
            return Progress.NONE;
        }
        this.time += dt;
        if (this.time < this.every) return Progress.NONE;
        const moved = Math.hypot(pos.x - this.fromX, pos.y - this.fromY);
        this.time = 0;
        this.fromX = pos.x;
        this.fromY = pos.y;
        if (moved >= this.atLeast) {
            this.strikesValue = 0;
            return Progress.NONE;
        }
        this.strikesValue++;
        if (this.strikesValue < this.strikesToStuck) return Progress.STRIKE;
        this.strikesValue = 0;
        return Progress.STUCK;
    }
}

/**
 * Hanging about within `radius` of one spot for too long while trying to move. Only time spent trying counts
 * towards `time`, but time not trying doesn't let it off either: only getting further than `radius` from the
 * spot (or a reset) does, and that makes wherever it is the new spot. Once it's been too long it says so every
 * frame until then.
 */
export class LoiterWatch {
    private readonly radius : number;
    private readonly limit : number;
    private atX : number = 0;
    private atY : number = 0;
    private timeValue : number = 0;

    constructor(options : LoiterRules) {
        this.radius = options.radius;
        this.limit = options.time;
    }

    /** How long it's been trying to get away from the spot. */
    get time() : number {
        return this.timeValue;
    }

    /** Makes this the spot, with no time spent on it yet. */
    reset(pos : IVector) : void {
        this.atX = pos.x;
        this.atY = pos.y;
        this.timeValue = 0;
    }

    /** Takes in a frame of `dt`, the thing at `pos`: true while it's been trying to get away for too long. */
    update(pos : IVector, dt : number, isTrying : boolean) : boolean {
        if (Math.hypot(pos.x - this.atX, pos.y - this.atY) > this.radius) {
            this.reset(pos);
            return false;
        }
        if (!isTrying) return false;
        this.timeValue += dt;
        return this.timeValue >= this.limit;
    }
}

/**
 * Making too little headway step by step: each update, it's moved less than `share` of the `stride` it should
 * have made since the last. `time` of that while trying is stuck (the count starting again). A good step, a
 * frame not trying or no stride at all starts the count again.
 */
export class HeadwayWatch {
    private readonly share : number;
    private readonly limit : number;
    private lastX : number = 0;
    private lastY : number = 0;
    private timeValue : number = 0;

    constructor(options : HeadwayRules) {
        this.share = options.share;
        this.limit = options.time;
    }

    /** How long it's been making too little headway. */
    get time() : number {
        return this.timeValue;
    }

    /** Starts the count again, still measuring the next step from where it was last seen. */
    restart() : void {
        this.timeValue = 0;
    }

    /** Starts the count again, measuring the next step from here. */
    reset(pos : IVector) : void {
        this.timeValue = 0;
        this.lastX = pos.x;
        this.lastY = pos.y;
    }

    /** Takes in a step of `dt` that should have covered `stride`, the thing now at `pos`: true when it's stuck. */
    update(pos : IVector, dt : number, isTrying : boolean, stride : number) : boolean {
        const moved = Math.hypot(pos.x - this.lastX, pos.y - this.lastY);
        this.lastX = pos.x;
        this.lastY = pos.y;
        if (!isTrying || stride <= 0 || moved >= stride * this.share) {
            this.timeValue = 0;
            return false;
        }
        this.timeValue += dt;
        if (this.timeValue < this.limit) return false;
        this.timeValue = 0;
        return true;
    }
}
