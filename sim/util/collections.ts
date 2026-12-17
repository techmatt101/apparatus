// A Map's or Set's contents as arrays, in insertion order, on both compilers: JavaScript's keys() and values()
// are iterators, asc's are arrays.

/** A map's keys as an array, in insertion order. */
export function keysOf<K, V>(map : Map<K, V>) : K[] {
    if (ASC_TARGET === 0) return Array.from<K>(map.keys());
    return changetype<K[]>(map.keys());
}

/** A map's values as an array, in insertion order. */
export function valuesOf<K, V>(map : Map<K, V>) : V[] {
    if (ASC_TARGET === 0) return Array.from<V>(map.values());
    return changetype<V[]>(map.values());
}

/** A set's values as an array, in insertion order. */
export function setValuesOf<T>(set : Set<T>) : T[] {
    if (ASC_TARGET === 0) return Array.from<T>(set.values());
    return changetype<T[]>(set.values());
}
