// fails: asc. An index signature on a class or interface (`[key : string] : V`): a Map.
class Bag {
    [key : string] : f64;
}

export function indexSignature() : f64 {
    const bag = new Bag();
    bag['a'] = 1;
    return bag['a'];
}
