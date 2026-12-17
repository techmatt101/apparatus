// `number` (an alias of f64 under asc), `i32` counters mixed with f64 arithmetic, `Math.floor(x)`
// as an index, `%` on negatives and floats, NaN and Infinity, integer division.
const TABLE : f64[] = [10, 11, 12, 13, 14];

export function numberIsF64() : number {
    const half : number = 1 / 2;
    return half;
}

export function floorAsIndexWithCall() : f64 {
    const x : number = 2.7;
    return TABLE[i32(Math.floor(x))];
}

export function floorAsIndexWithCast() : f64 {
    const x : number = 3.2;
    return TABLE[<i32>Math.floor(x)];
}

export function numberCountersAsIndex() : f64 {
    // A loop counter of type `number` cannot index an array under asc (see fails/numberIndex.ts);
    // an `i32` counter can, and mixes with f64 arithmetic once converted with `f64()`.
    let sum : f64 = 0;
    for (let i : i32 = 0; i < TABLE.length; i++) sum += TABLE[i] * f64(i) / 2;
    return sum;
}

export function inferredLoopCounter() : f64 {
    // `let i = 0` is an i32 under asc and a number under tsc: fine as an index, and `i * 0.5`
    // is converted to f64 by asc implicitly (an i32 widens to f64 without a cast).
    let sum : f64 = 0;
    for (let i = 0; i < TABLE.length; i++) sum += TABLE[i] * 0.5 + i * 0.25;
    return sum;
}

export function i32Arithmetic() : i32 {
    const a : i32 = 7;
    const b : i32 = 2;
    // `/` on two i32s is integer division under asc but 3.5 in JavaScript: write `i32(a / b)`.
    return i32(a / b) * 100 + a % b;
}

export function i32DivisionDiffers() : f64 {
    const a : i32 = 7;
    const b : i32 = 2;
    return f64(a / b);
}

export function moduloNegative() : f64 {
    const a : f64 = -7;
    return a % 3;
}

export function moduloNegativeI32() : i32 {
    const a : i32 = -7;
    return a % 3;
}

export function moduloFloat() : f64 {
    const a : f64 = 5.5;
    return a % 2 + (-5.5 % 2) * 10;
}

export function negativeZeroModulo() : f64 {
    const a : f64 = -4;
    return a % 2;
}

export function nanAndInfinity() : f64 {
    const nan = NaN;
    const inf = Infinity;
    let flags : f64 = 0;
    if (isNaN(nan)) flags += 1;
    if (!isFinite(inf)) flags += 10;
    if (Number.isFinite(1.5)) flags += 100;
    if (nan !== nan) flags += 1000;
    if (inf > 1e308) flags += 10000;
    return flags;
}

export function nanComparisons() : i32 {
    const nan : f64 = NaN;
    return (nan < 1 ? 1 : 0) + (nan > 1 ? 10 : 0) + (nan === nan ? 100 : 0) + (Math.max(nan, 1) !== Math.max(nan, 1) ? 1000 : 0);
}

export function f64ToI32InRange() : i32 {
    return i32(-3.7) * 100 + i32(3.7);
}

export function u32OfNegative() : f64 {
    // JavaScript: -1 >>> 0 = 4294967295. Under asc, u32(-1.0) saturates to 0. Differs.
    const x : f64 = -1;
    return f64(u32(x));
}

export function i32OfLargeF64() : f64 {
    // JavaScript: 4294967295 | 0 = -1. Under asc, i32(4294967295.0) saturates to 2147483647. Differs.
    const x : f64 = 4294967295;
    return f64(i32(x));
}

export function integerOverflowI32() : i32 {
    const big : i32 = 2147483647;
    // asc wraps; JavaScript gives 2147483648. `| 0` makes both wrap.
    return (big + 1) | 0;
}

export function exactIntegersInF64() : f64 {
    const seed : f64 = 4294967295;
    return seed * 7919 + 31;
}

export function minMaxOnI32() : i32 {
    const a : i32 = 3;
    const b : i32 = -4;
    return i32(Math.max(a, b)) * 10 + i32(Math.abs(b));
}

export function booleanArithmetic() : i32 {
    const yes = true;
    return (yes ? 1 : 0) + i32(yes);
}
