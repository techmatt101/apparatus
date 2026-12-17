// The engine's primitives with a closure in place of the small named role class the game passes: for tests.
import { Claim, Claim0, Taker, Taker0 } from '../util/Claim';
import { Every, Wait } from '../util/Countdown';
import { Modal, ModalCloser, ModalQueue } from '../util/ModalQueue';
import { Pool, PoolFactory, type Poolable } from '../util/Pool';
import { Scale, Tunable } from '../util/Tunable';

class ClosureTaker<T> extends Taker<T> {
    readonly #call : (value : T) => boolean;

    constructor(call : (value : T) => boolean, priority : number) {
        super(priority);
        this.#call = call;
    }

    take(value : T) : boolean {
        return this.#call(value);
    }
}

class ClosureTaker0 extends Taker0 {
    readonly #call : () => boolean;

    constructor(call : () => boolean, priority : number) {
        super(priority);
        this.#call = call;
    }

    take() : boolean {
        return this.#call();
    }
}

/** Takes part in a claim with a closure, wrapped as a Taker (which it returns, for `remove`). */
export function takesPart<T>(claim : Claim<T>, take : (value : T) => boolean, priority? : number) : Taker<T>;
export function takesPart(claim : Claim0, take : () => boolean, priority? : number) : Taker0;
export function takesPart<T>(claim : Claim<T> | Claim0, take : ((value : T) => boolean) | (() => boolean), priority : number = 0) : Taker<T> | Taker0 {
    if (claim instanceof Claim0) {
        const taker = new ClosureTaker0(take as () => boolean, priority);
        claim.add(taker);
        return taker;
    }
    const taker = new ClosureTaker<T>(take as (value : T) => boolean, priority);
    claim.add(taker);
    return taker;
}

class ClosureScale extends Scale {
    readonly #call : () => number;

    constructor(call : () => number) {
        super();
        this.#call = call;
    }

    by() : number {
        return this.#call();
    }
}

/** Scales a tunable by what a closure says, wrapped as a Scale (which it returns, for `unscale`). */
export function scaledBy(tunable : Tunable, by : () => number) : Scale {
    const scale = new ClosureScale(by);
    tunable.scale(scale);
    return scale;
}

class ClosureFactory<T extends Poolable> extends PoolFactory<T> {
    readonly #call : () => T;

    constructor(call : () => T) {
        super();
        this.#call = call;
    }

    create() : T {
        return this.#call();
    }
}

/** A pool whose factory is a closure. */
export function poolOf<T extends Poolable>(create : () => T, prepopulate : number = 0, lastReleasedFirst : boolean = false) : Pool<T> {
    return new Pool<T>(new ClosureFactory<T>(create), prepopulate, lastReleasedFirst);
}

class ClosureWait extends Wait {
    readonly #call : () => number;

    constructor(call : () => number) {
        super();
        this.#call = call;
    }

    next() : number {
        return this.#call();
    }
}

/** `Every.drawn` with a closure for its Wait. */
export function everyDrawnBy(next : () => number, first : number) : Every {
    return Every.drawn(new ClosureWait(next), first);
}

class ShownBy extends Modal {
    readonly #show : (closer : ModalCloser) => void;

    constructor(show : (closer : ModalCloser) => void) {
        super();
        this.#show = show;
    }

    show(closer : ModalCloser) : void {
        this.#show(closer);
    }
}

/** `openModal` with a closure that puts the dialog up. */
export function openedBy(queue : ModalQueue, show : (closer : ModalCloser) => void) : void {
    queue.openModal(new ShownBy(show));
}
