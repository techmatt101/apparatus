// fails: asc. A closure that captures a local or parameter (the repo has 1,430 capturing closures): a named class holding what it needs.
// (A `const` local with a constant initialiser is inlined by asc, so capturing that alone compiles: see ok/constCapture.ts.)
function scaler(by : f64) : (x : f64) => f64 {
    return (x : f64) : f64 => x * by;
}

export function capturing() : f64 {
    return scaler(3)(2);
}
