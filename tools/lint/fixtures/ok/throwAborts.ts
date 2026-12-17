// `throw` compiles under asc, as a call to `abort` that stops the module (the bindings throw a
// JavaScript Error from it). Nothing can catch it inside, so the dialect uses it only for "cannot happen".
function checked(value : f64) : f64 {
    if (value < 0) throw new Error('negative');
    return value;
}

export function throwNotTaken() : f64 {
    return checked(2);
}

export function throwTaken() : f64 {
    return checked(-1);
}
