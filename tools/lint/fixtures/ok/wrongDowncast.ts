// A downcast to the wrong class: unchecked in JavaScript (it reads whatever is there), checked under
// asc (the module aborts). Listed in test/matrixParity.test.ts as differing: a lookup must be by id,
// never by guessing.
abstract class Feature {
    tag : i32 = 0;
}

class HidingFeature extends Feature {
    spots : i32 = 3;
}

class NappingFeature extends Feature {
    naps : i32 = 9;
}

function anyFeature() : Feature {
    return new NappingFeature();
}

export function wrongDowncast() : i32 {
    const feature = anyFeature();
    const hiding = feature as HidingFeature;
    return hiding.spots;
}
