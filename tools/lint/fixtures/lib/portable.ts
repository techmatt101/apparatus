// The few helpers whose body must differ between the two compilers. Each branches on ASC_TARGET
// (0 when the file runs as JavaScript, 1 under asc): asc compiles only the branch it takes, and
// tsc type-checks both, so the asc branch is written with `changetype` to satisfy tsc.

/** A map's keys as an array, in insertion order (asc's `keys()` is an array, JavaScript's an iterator). */
export function keysOf<K, V>(map : Map<K, V>) : K[] {
    if (ASC_TARGET == 0) return Array.from<K>(map.keys());
    return changetype<K[]>(map.keys());
}

/** A map's values as an array, in insertion order. */
export function valuesOf<K, V>(map : Map<K, V>) : V[] {
    if (ASC_TARGET == 0) return Array.from<V>(map.values());
    return changetype<V[]>(map.values());
}

/** A set's values as an array, in insertion order. */
export function setValuesOf<T>(set : Set<T>) : T[] {
    if (ASC_TARGET == 0) return Array.from<T>(set.values());
    return changetype<T[]>(set.values());
}

const TWO_32 : f64 = 4294967296;

/**
 * JavaScript's ToUint32 (what `x >>> 0` does to any number): truncates towards zero and wraps into
 * 0..2^32-1. NaN and the infinities give 0. asc's own `u32(x)` saturates instead, so the dialect
 * never converts a number that may be out of range without this.
 */
export function toUint32(x : f64) : u32 {
    if (!isFinite(x)) return 0;
    let t = x < 0 ? Math.ceil(x) : Math.floor(x);
    t = t % TWO_32;
    if (t < 0) t += TWO_32;
    return u32(t);
}

/** JavaScript's ToInt32 (what `x | 0` does to any number): ToUint32, then read as signed. */
export function toInt32(x : f64) : i32 {
    if (!isFinite(x)) return 0;
    let t = x < 0 ? Math.ceil(x) : Math.floor(x);
    t = t % TWO_32;
    if (t < 0) t += TWO_32;
    if (t >= 2147483648) t -= TWO_32;
    return i32(t);
}

/**
 * A number as JavaScript's `String(n)` prints it, for whole numbers in the i32 range (asc prints an
 * f64 3 as "3.0"); anything else goes out as a number and is formatted on the TypeScript side.
 */
export function wholeToString(n : f64) : string {
    return i32(n).toString();
}
