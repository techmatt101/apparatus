// Where a value typed as an integer under asc silently computes differently from JavaScript.
// Each passes both compilers; the results differ (listed in test/matrixParity.test.ts).
const ITEMS : f64[] = [1, 2, 3, 4];

export function counterOverLength() : f64 {
    // `i / ITEMS.length`: i32 / i32 is integer division under asc. Write f64(i) / f64(ITEMS.length).
    let sum : f64 = 0;
    for (let i = 0; i < ITEMS.length; i++) sum += i / ITEMS.length;
    return sum;
}

export function counterOverLengthFixed() : f64 {
    let sum : f64 = 0;
    for (let i = 0; i < ITEMS.length; i++) sum += f64(i) / f64(ITEMS.length);
    return sum;
}

export function halfOfLength() : f64 {
    // A literal takes the other side's type: `ITEMS.length / 2` is 2 and `5 / 2` would be 2 too.
    const odd : f64[] = [1, 2, 3];
    return odd.length / 2;
}

export function halfOfLengthFixed() : f64 {
    const odd : f64[] = [1, 2, 3];
    return f64(odd.length) / 2;
}

export function inferredIntOverflow() : f64 {
    // `let big = 100000` is an i32 under asc: squaring it wraps.
    const big = 100000;
    return big * big;
}

export function inferredIntOverflowFixed() : f64 {
    const big : f64 = 100000;
    return big * big;
}

export function literalFirstBitwise() : i32 {
    // `1 | state` where the result goes to an f64 parameter does not compile (the literal is taken as
    // i64); `state | 1` does. See src/random.ts.
    const state : i32 = 6;
    return i32(Math.imul(state, state | 1));
}
