// fails: asc. An optional parameter of a reference type (`x? : Thing`): `x : Thing | null = null`.
class Thing {
    n : f64 = 1;
}

function read(thing? : Thing) : f64 {
    return thing === null ? 0 : thing!.n;
}

export function optionalReference() : f64 {
    return read();
}
