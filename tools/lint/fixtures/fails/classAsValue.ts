// fails: asc. A class used as a value (`world.get(HidingFeature)`, `new ctor()`): see src/Feature.ts's `X.in(world)`.
class Thing {
    n : f64 = 1;
}

function make<T>(ctor : new () => T) : T {
    return new ctor();
}

export function classAsValue() : f64 {
    return make(Thing).n;
}
