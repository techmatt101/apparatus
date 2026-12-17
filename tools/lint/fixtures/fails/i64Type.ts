// fails: tsc. `i64`/`u64` are not declared by the portable types (and would not be exact as JavaScript numbers).
export function i64Value() : f64 {
    const big : i64 = 1;
    return f64(big);
}
