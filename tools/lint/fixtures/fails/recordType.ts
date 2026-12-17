// fails: asc. `Record<K, V>` and computed keys in a literal: an array indexed by the enum, or a Map.
enum Zone {
    HOME,
    CASTLE,
}

const COSTS : Record<Zone, f64> = { [Zone.HOME]: 1, [Zone.CASTLE]: 2 };

export function record() : f64 {
    return COSTS[Zone.CASTLE];
}
