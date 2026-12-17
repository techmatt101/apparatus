// The module ok/importShapes.ts imports from.
export class Shape {
    width : f64;
    height : f64;

    constructor(width : f64, height : f64) {
        this.width = width;
        this.height = height;
    }
}

export type ShapeKind = i32;

export function makeShape(width : f64, height : f64) : Shape {
    return new Shape(width, height);
}
