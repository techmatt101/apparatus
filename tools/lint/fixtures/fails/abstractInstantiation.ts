// fails: tsc. Making an abstract class (both refuse; listed so the rule is checked by both).
abstract class Base {
    n : f64 = 1;
}

export function makeAbstract() : f64 {
    return new Base().n;
}
