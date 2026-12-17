// `<i32>x` and `x as i32` are conversions under asc but only type assertions in TypeScript: on a
// fraction they part. `i32(x)` converts on both.
export function angleCastOfFraction() : f64 {
    const x : f64 = 2.7;
    return f64(<i32>x);
}

export function asCastOfFraction() : f64 {
    const x : f64 = -2.7;
    return f64(x as i32);
}

export function callConversionOfFraction() : f64 {
    const x : f64 = -2.7;
    return f64(i32(x));
}

export function mapGetMissing() : i32 {
    const map = new Map<i32, i32>();
    return map.get(5)!;
}

export function arrayReadPastEnd() : f64 {
    const values : f64[] = [1];
    return values[3];
}

export function divideByZero() : f64 {
    const zero : f64 = 0;
    return 1 / zero;
}

export function integerDivideByZero() : i32 {
    const zero : i32 = 0;
    return i32(7 / zero);
}

export function mathSignOfNegativeZero() : f64 {
    return 1 / Math.sign(-0.0);
}
