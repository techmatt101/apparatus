/** Hears what a Signal<T> announces. Extend it with a small named class that holds what it needs. */
export abstract class Listener<T> {
    abstract hear(value : T) : void;
}

/**
 * A tiny typed event: features announce things here without knowing who's listening. It carries one
 * value; one with nothing to carry is a Signal0, one with several carries a small class of them.
 */
export class Signal<T> {
    private listeners : Listener<T>[] = [];
    /** How many emits are going through `listeners` now: while any is, `on` and `off` change a copy (see emit). */
    private emitting : i32 = 0;

    on(listener : Listener<T>) : void {
        if (this.emitting > 0) this.listeners = this.listeners.slice();
        this.listeners.push(listener);
    }

    /** Stops a listener hearing any more (for something that listens only a while, like a favour's go). */
    off(listener : Listener<T>) : void {
        const index = this.listeners.indexOf(listener);
        if (index === -1) return;
        if (this.emitting > 0) this.listeners = this.listeners.slice();
        this.listeners.splice(index, 1);
    }

    /**
     * Tells every listener, in the order they began listening: those listening as it began, even one that stops as
     * another hears, and none that begins as it goes. It allocates nothing unless a listener starts or stops listening
     * as it hears (which then changes a copy).
     */
    emit(value : T) : void {
        const listeners = this.listeners;
        this.emitting++;
        for (let i = 0; i < listeners.length; i++) listeners[i].hear(value);
        this.emitting--;
    }

    /**
     * For tests: listens with a closure, wrapped as a Listener (which it
     * returns, for `off`). The game passes `on` a named Listener instead.
     */
    onClosure(hear : (value : T) => void) : Listener<T> {
        const listener = new ClosureListener<T>(hear);
        this.on(listener);
        return listener;
    }
}

/** Hears a Signal0, which carries nothing. */
export abstract class Listener0 {
    abstract hear() : void;
}

/** A signal that carries nothing. */
export class Signal0 {
    private listeners : Listener0[] = [];
    private emitting : i32 = 0;

    on(listener : Listener0) : void {
        if (this.emitting > 0) this.listeners = this.listeners.slice();
        this.listeners.push(listener);
    }

    off(listener : Listener0) : void {
        const index = this.listeners.indexOf(listener);
        if (index === -1) return;
        if (this.emitting > 0) this.listeners = this.listeners.slice();
        this.listeners.splice(index, 1);
    }

    /** As Signal's `emit`. */
    emit() : void {
        const listeners = this.listeners;
        this.emitting++;
        for (let i = 0; i < listeners.length; i++) listeners[i].hear();
        this.emitting--;
    }

    /** For tests, as Signal's `onClosure`. */
    onClosure(hear : () => void) : Listener0 {
        const listener = new ClosureListener0(hear);
        this.on(listener);
        return listener;
    }
}

/** For tests: a closure as a Listener (see `Signal.onClosure`). */
class ClosureListener<T> extends Listener<T> {
    private readonly call : (value : T) => void;

    constructor(call : (value : T) => void) {
        super();
        this.call = call;
    }

    hear(value : T) : void {
        const call = this.call;
        call(value);
    }
}

/** For tests: a closure as a Listener0. */
class ClosureListener0 extends Listener0 {
    private readonly call : () => void;

    constructor(call : () => void) {
        super();
        this.call = call;
    }

    hear() : void {
        const call = this.call;
        call();
    }
}
