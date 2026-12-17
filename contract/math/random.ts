const STEP : i32 = 0x6d2b79f5;
const TWO_32 : f64 = 4294967296;

/** JavaScript's ToInt32 (what `x | 0` does to any number), the same under asc, whose own `i32(x)` saturates. */
function toInt32(x : f64) : i32 {
    if (!Number.isFinite(x)) return 0;
    // From 0 up to 2^32, exactly (dividing by a power of two loses nothing): `%` needs a Math.mod asc's JSMath lacks.
    const whole = Math.trunc(x);
    let t = whole - Math.floor(whole / TWO_32) * TWO_32;
    if (t >= 2147483648) t -= TWO_32;
    return i32(t);
}

/** A stream of random numbers from a seed (mulberry32), the same numbers under tsc and asc. */
export class Random {
    private state : i32;

    /**
     * Any number: it is read as JavaScript's `seed >>> 0` would read it, so a seed worked out in
     * floating point (`seed * 7919 + x * 31 + y`, or `Math.floor(random.next() * 2 ** 32)`) gives the same stream.
     */
    constructor(seed : f64) {
        this.state = toInt32(seed);
    }

    /** The next number, from 0 up to (not including) 1. */
    next() : f64 {
        // `| 0` wraps the sum in JavaScript as i32 addition wraps under asc.
        const state = (this.state + STEP) | 0;
        this.state = state;
        let mixed = i32(Math.imul(state ^ (state >>> 15), state | 1));
        mixed = (mixed + i32(Math.imul(mixed ^ (mixed >>> 7), mixed | 61))) ^ mixed;
        // u32() reads the bits as unsigned on both sides (JavaScript's `>>> 0`).
        return f64(u32(mixed ^ (mixed >>> 14))) / TWO_32;
    }

    /** Where the stream is (its state's bits): for holding two builds' streams side by side, never for rolling. */
    stateBits() : f64 {
        return this.state;
    }

    /** A whole number from `min` to `max`, both included. */
    int(min : f64, max : f64) : f64 {
        return Math.floor(this.next() * (max - min + 1)) + min;
    }

    /** For tests: a Random that rolls what the closure returns. Not for the game. */
    static ofClosure(next : () => f64) : Random {
        return new ClosureRandom(next);
    }
}

/** What `Random.ofClosure` makes. */
class ClosureRandom extends Random {
    private readonly roll : () => f64;

    constructor(roll : () => f64) {
        super(0);
        this.roll = roll;
    }

    next() : f64 {
        return this.roll();
    }
}

// Coordinates hashed to a whole number from 0 to 2^32 - 1, one function per count of them (asc has no rest
// parameters). Each is read as JavaScript's `^` reads a number (its 32 bits), so a seed up to 2^32 - 1 or a
// sum worked out in floating point hashes as it always has; under asc, pass an i32 (`toInt32` for a seed).

function mix(hash : i32, value : i32) : i32 {
    hash = i32(Math.imul(hash ^ value, 0x9e3779b1));
    return hash ^ (hash >>> 15);
}

function finish(hash : i32) : number {
    hash = i32(Math.imul(hash ^ (hash >>> 16), 0x85ebca6b));
    hash = i32(Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35));
    return f64(u32(hash ^ (hash >>> 16)));
}

const OFFSET : i32 = i32(0x811c9dc5);

export function hashCoords2(a : i32, b : i32) : number {
    return finish(mix(mix(OFFSET, a), b));
}

export function hashCoords3(a : i32, b : i32, c : i32) : number {
    return finish(mix(mix(mix(OFFSET, a), b), c));
}

export function hashCoords4(a : i32, b : i32, c : i32, d : i32) : number {
    return finish(mix(mix(mix(mix(OFFSET, a), b), c), d));
}

export function hashCoords5(a : i32, b : i32, c : i32, d : i32, e : i32) : number {
    return finish(mix(mix(mix(mix(mix(OFFSET, a), b), c), d), e));
}

export function hashCoords6(a : i32, b : i32, c : i32, d : i32, e : i32, f : i32) : number {
    return finish(mix(mix(mix(mix(mix(mix(OFFSET, a), b), c), d), e), f));
}

/** A seed or any number as a hash takes it: its low 32 bits, as JavaScript's `^` reads it. */
export function seedBits(seed : number) : i32 {
    return toInt32(seed);
}

export function createRandom(seed : number) : Random {
    return new Random(seed);
}

export function randomInt(random : Random, min : number, max : number) : number {
    return random.int(min, max);
}
