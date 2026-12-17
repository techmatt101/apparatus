// Numeric enums, `const enum`, `switch` on an enum, an enum as an array index and a Map key.
export enum Zone {
    HOME,
    CASTLE,
    GARDEN = 5,
    MALL,
}

export const enum Speed {
    SLOW = 1,
    FAST = 3,
}

function describe(zone : Zone) : i32 {
    switch (zone) {
        case Zone.HOME:
            return 10;
        case Zone.CASTLE:
        case Zone.GARDEN:
            return 20;
        default:
            return 30;
    }
}

export function switchOnEnum() : i32 {
    return describe(Zone.HOME) + describe(Zone.GARDEN) + describe(Zone.MALL);
}

export function enumValues() : i32 {
    return Zone.GARDEN * 100 + Zone.MALL;
}

export function constEnum() : i32 {
    return Speed.FAST * Speed.SLOW;
}

const COSTS : f64[] = [1.5, 2.5, 0, 0, 0, 3.5, 4.5];

export function enumAsIndex() : f64 {
    return COSTS[Zone.GARDEN] + COSTS[Zone.CASTLE];
}

export function enumInMap() : i32 {
    const counts = new Map<Zone, i32>();
    counts.set(Zone.MALL, 4);
    return counts.has(Zone.MALL) && !counts.has(Zone.HOME) ? counts.get(Zone.MALL)! : -1;
}
