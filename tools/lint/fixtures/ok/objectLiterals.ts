// Object literals where the type is a bare class (fields with initialisers, no constructor):
// alone, nested, and in an array literal.
class Point {
    x : f64 = 0;
    y : f64 = 0;
}

class Aim {
    angle : f64 = 0;
    length : f64 = 0;
    isStraight : bool = false;
    from : Point = new Point();
}

export function literalAsClass() : f64 {
    const p : Point = { x: 3, y: 4 };
    return p.x * 10 + p.y;
}

export function nestedLiteral() : f64 {
    const aim : Aim = { angle: 1, length: 2, isStraight: true, from: { x: 5, y: 6 } };
    return aim.from.x * 10 + aim.from.y + aim.length;
}

export function literalsInArray() : f64 {
    const aims : Aim[] = [
        { angle: 1, length: 2, isStraight: true, from: { x: 5, y: 6 } },
        { angle: 3, length: 4, isStraight: false, from: { x: 7, y: 8 } },
    ];
    aims.push({ angle: 9, length: 10, isStraight: false, from: { x: 0, y: 0 } });
    return aims[1].angle + aims[2].length + (aims[0].isStraight ? 100 : 0);
}

export function literalIsAClassInstance() : bool {
    const p : Point = { x: 1, y: 2 };
    return p instanceof Point;
}
