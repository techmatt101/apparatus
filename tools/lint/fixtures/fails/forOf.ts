// fails: asc. `for…of` (the repo has 600): an indexed loop.
export function sum() : f64 {
    const numbers : f64[] = [1, 2, 3];
    let total : f64 = 0;
    for (const n of numbers) total += n;
    return total;
}
