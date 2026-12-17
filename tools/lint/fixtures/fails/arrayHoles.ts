// fails: asc. Reading past the end of an array is a trap under asc and `undefined` in JavaScript; tsc accepts `T | undefined` reads of `find`.
class Item {
    n : f64 = 1;
}

export function findMissing() : f64 {
    const items : Item[] = [];
    const found = items.find((item : Item) : bool => item.n > 5);
    return found === undefined ? 0 : found.n;
}
