// fails: asc. `JSON` (and `console`, `Date.now`, `performance`): not in the game; the host parses and passes values in.
export function parse() : f64 {
    return JSON.parse('1');
}
