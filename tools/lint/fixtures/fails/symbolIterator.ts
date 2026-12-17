// fails: asc. `[Symbol.iterator]` (today's Prioritised): expose the array, or `size`/`at(i)`.
class Bag {
    items : f64[] = [1];

    [Symbol.iterator]() : Iterator<f64> {
        return this.items[Symbol.iterator]();
    }
}

export function iterate() : f64 {
    return new Bag().items[0];
}
