/**
 * `x % y` for numbers, the same to the bit in both builds: what JavaScript's `%` gives (the exact remainder, with the
 * sign of `x`), which a build on the engine's Math can't write as `%` (asc reads it as Math.mod). Each step takes off
 * the largest doubling of `|y|` that fits, which is exact, so the result is too. NaN for a y of 0 or a NaN or infinite x.
 */
export function remainderOf(x : number, y : number) : number {
    const divisor = Math.abs(y);
    if (divisor === 0 || x !== x || divisor !== divisor || Math.abs(x) === Infinity) return Number.NaN;
    if (x === 0 || divisor === Infinity) return x;
    let rest = Math.abs(x);
    while (rest >= divisor) {
        let part = divisor;
        while (part <= rest / 2) part *= 2;
        rest -= part;
    }
    return x < 0 ? -rest : rest;
}
