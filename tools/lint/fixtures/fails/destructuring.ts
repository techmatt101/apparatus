// fails: asc. Object destructuring (`const { x, y } = p`, and in parameters): read the fields.
class Point {
    x : f64 = 0;
    y : f64 = 0;
}

export function destructure() : f64 {
    const p : Point = { x: 1, y: 2 };
    const { x, y } = p;
    return x + y;
}
