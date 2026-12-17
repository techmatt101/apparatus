// fails: asc. An optional parameter (`x? : f64`) left out at a call: asc wants an initialiser (ok/parameters.ts compiles only because every call passes it). Give a default: `x : f64 = 0`.
function addOne(x? : f64) : f64 {
    return x! + 1;
}

export function optionalNumberAbsent() : f64 {
    return addOne();
}
