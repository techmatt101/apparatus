// fails: asc. An object literal typed as a class that has a constructor: `new Point(1, 2)`, or drop the constructor.
class Point {
    x : f64;
    y : f64;

    constructor(x : f64, y : f64) {
        this.x = x;
        this.y = y;
    }
}

export function literalForCtorClass() : f64 {
    const p : Point = { x: 1, y: 2 };
    return p.x;
}
