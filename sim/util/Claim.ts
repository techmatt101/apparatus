import { HasPriority, Prioritised } from './Prioritised';

/**
 * May take over what a Claim<T> asks about. Extend it with a small named class that holds what it needs,
 * at its priority (0 unless given). Only the winner may have side effects.
 */
export abstract class Taker<T> extends HasPriority {
    constructor(priority : number = 0) {
        super(priority);
    }

    /** True to take it (and deal with it); false leaves everything as it was. */
    abstract take(value : T) : boolean;
}

/**
 * Something is about to happen that someone may take over (a thing about to fall, a snatch about to
 * land, a swing). The owner asks; the first taker to return true deals with it, and the owner skips
 * its usual. Takers are asked lowest priority number first (as in Prioritised), then in the order
 * they joined. Only the winner may have side effects: a taker that says no must leave everything as
 * it was, since the rest are asked after it. It carries one value; one about nothing in particular is
 * a Claim0, one about several things carries a small class of them.
 */
export class Claim<T> {
    private readonly takers : Prioritised<Taker<T>> = new Prioritised<Taker<T>>();

    add(taker : Taker<T>) : void {
        this.takers.add(taker);
    }

    remove(taker : Taker<T>) : void {
        this.takers.remove(taker);
    }

    /**
     * Asks each in turn, stopping at the first that takes it: true if someone did. A taker joining or
     * leaving while it's asked is asked (or not) from the next time.
     */
    claim(value : T) : boolean {
        const takers = this.takers.items;
        for (let i = 0; i < takers.length; i++) {
            if (takers[i].take(value)) return true;
        }
        return false;
    }
}

/** May take over what a Claim0 asks about. */
export abstract class Taker0 extends HasPriority {
    constructor(priority : number = 0) {
        super(priority);
    }

    abstract take() : boolean;
}

/** A claim about nothing in particular (the button, a swing, being knocked). */
export class Claim0 {
    private readonly takers : Prioritised<Taker0> = new Prioritised<Taker0>();

    add(taker : Taker0) : void {
        this.takers.add(taker);
    }

    remove(taker : Taker0) : void {
        this.takers.remove(taker);
    }

    claim() : boolean {
        const takers = this.takers.items;
        for (let i = 0; i < takers.length; i++) {
            if (takers[i].take()) return true;
        }
        return false;
    }
}
