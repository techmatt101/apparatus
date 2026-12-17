// fails: asc. Spread in an array literal (`[...items, item]`): `items.concat([item])`, or `slice()` then `push`.
export function spread() : f64 {
    const a : f64[] = [1, 2];
    const b : f64[] = [...a, 3];
    return b[2];
}
