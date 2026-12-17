// fails: asc. `as const` and `satisfies` (today's BUBU_STATES is both): rows of a class, typed plainly.
const TABLE = [1, 2, 3] as const;

export function asConst() : f64 {
    return TABLE[0];
}
