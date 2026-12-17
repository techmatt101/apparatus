// fails: asc. `undefined` and `T | undefined`: `T | null` (references only) or a sentinel value.
let found : f64 | undefined = undefined;

export function undefinedValue() : f64 {
    return found === undefined ? 0 : 1;
}
