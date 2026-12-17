// fails: asc. `String(n)` is not callable under asc (AS234): write `n.toString()` or a template literal.
export function stringOfNumber() : string {
    const count : i32 = 3;
    return String(count);
}
