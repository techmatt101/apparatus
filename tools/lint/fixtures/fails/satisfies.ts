// fails: asc. `satisfies`.
class Row {
    x : f64 = 0;
}

const ROW = { x: 1 } satisfies Row;

export function satisfiesRow() : f64 {
    return ROW.x;
}
