// fails: asc. Array destructuring (`const [a, b] = pair`): index the array.
export function destructureArray() : f64 {
    const pair : f64[] = [1, 2];
    const [a, b] = pair;
    return a + b;
}
