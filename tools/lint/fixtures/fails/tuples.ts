// fails: asc. Tuple types (`[f64, string]`): a small value class.
export function tuple() : f64 {
    const pair : [f64, string] = [1, 'one'];
    return pair[0];
}
