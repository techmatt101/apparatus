// fails: asc. Object spread (`{ ...a, x: 1 }`): copy the fields by hand, or a `copyFrom` method.
class Point {
    x : f64 = 0;
    y : f64 = 0;
}

export function spreadObject() : f64 {
    const a : Point = { x: 1, y: 2 };
    const b : Point = { ...a, x: 3 };
    return b.x + b.y;
}
