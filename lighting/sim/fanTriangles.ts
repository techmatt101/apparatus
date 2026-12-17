const VERTICES_PER_TRIANGLE : i32 = 3;
const FLOATS_PER_VERTEX : i32 = 2;

/** How many floats `fanTriangles` writes for a polygon of `polygonFloats` numbers: a triangle for each of its edges. */
export function fanFloatCount(polygonFloats : i32) : i32 {
    return (polygonFloats >> 1) * VERTICES_PER_TRIANGLE * FLOATS_PER_VERTEX;
}

/**
 * Writes a fan of triangles from an origin to every edge of a polygon (`floats` numbers of `points`, x then y for each), the
 * last edge closing back to the first point, into `out` from `offset`: each triangle the origin, a point and the next.
 * Returns where it stopped writing. `out` must have room for `fanFloatCount(floats)` from `offset`.
 */
export function fanTriangles(originX : number, originY : number, points : Float32Array, floats : i32, out : Float32Array, offset : i32) : i32 {
    const lastPoint = floats - 2;
    const x = originX as f32, y = originY as f32;
    let next = offset;
    for (let i = 0; i < floats; i += 2) {
        const following = i === lastPoint ? 0 : i + 2;
        out[next++] = x;
        out[next++] = y;
        out[next++] = points[i];
        out[next++] = points[i + 1];
        out[next++] = points[following];
        out[next++] = points[following + 1];
    }
    return next;
}
