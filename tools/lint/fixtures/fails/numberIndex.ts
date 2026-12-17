// fails: asc. A `number` (f64) cannot index an array, and `Math.floor` gives an f64: convert with `i32(...)`.
const TABLE : f64[] = [1, 2, 3];

export function numberAsIndex() : f64 {
    const x : number = 1.5;
    return TABLE[Math.floor(x)];
}

export function numberCounter() : f64 {
    let sum : f64 = 0;
    for (let i : number = 0; i < TABLE.length; i++) sum += TABLE[i];
    return sum;
}
