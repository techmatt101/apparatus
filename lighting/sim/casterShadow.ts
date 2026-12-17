/** How many wedges a caster's shadow is drawn in, round its far side. */
export const SHADOW_ARC_SEGMENTS : i32 = 4;
const VERTICES_PER_SEGMENT : i32 = 6;
const FLOATS_PER_VERTEX : i32 = 2;
/** How many floats `casterShadow` writes for a caster that casts a shadow: two triangles a wedge. */
export const FLOATS_PER_CASTER_SHADOW : i32 = SHADOW_ARC_SEGMENTS * VERTICES_PER_SEGMENT * FLOATS_PER_VERTEX;
const LONGEST_SHADOW_IN_LIGHT_RADII : number = 4;

/**
 * Writes the shadow a round body (centre (x, y), `radius`) casts from a light (centre (lightX, lightY), reaching `lightRadius`)
 * into `out` from `offset`, as triangles: from the body's far half (between the tangents from the light) out to where the
 * light's reach ends along each ray, never longer than four of its radii. Writes nothing for a light inside the body or a
 * body beyond its reach. Returns where it stopped writing; `out` must have room for `FLOATS_PER_CASTER_SHADOW` from `offset`.
 */
export function casterShadow(lightX : number, lightY : number, lightRadius : number, x : number, y : number, radius : number, out : Float32Array, offset : i32) : i32 {
    const towardsX = x - lightX, towardsY = y - lightY;
    const distance = Math.hypot(towardsX, towardsY);
    if (distance <= radius || distance - radius >= lightRadius) return offset;

    const awayFromLight = Math.atan2(towardsY, towardsX);
    const tangentAngle = Math.asin(radius / distance);
    const arcHalfSpan = Math.PI / 2 + tangentAngle;
    const reach = Math.min(lightRadius / Math.cos(tangentAngle), lightRadius * LONGEST_SHADOW_IN_LIGHT_RADII);

    let written = offset;
    let nearX : number = 0, nearY : number = 0, farX : number = 0, farY : number = 0;
    for (let i = 0; i <= SHADOW_ARC_SEGMENTS; i++) {
        const angle = awayFromLight - arcHalfSpan + (2 * arcHalfSpan * f64(i)) / f64(SHADOW_ARC_SEGMENTS);
        const edgeX = x + Math.cos(angle) * radius, edgeY = y + Math.sin(angle) * radius;
        const rayX = edgeX - lightX, rayY = edgeY - lightY;
        const rayScale = reach / Math.hypot(rayX, rayY);
        const castX = lightX + rayX * rayScale, castY = lightY + rayY * rayScale;
        if (i > 0) {
            written = writeQuad(out, written, nearX, nearY, edgeX, edgeY, castX, castY, farX, farY);
        }
        nearX = edgeX;
        nearY = edgeY;
        farX = castX;
        farY = castY;
    }
    return written;
}

/** The quad a, b, c, d as the triangles a b c and a c d. */
function writeQuad(out : Float32Array, offset : i32, ax : number, ay : number, bx : number, by : number, cx : number, cy : number, dx : number, dy : number) : i32 {
    out[offset] = ax as f32;
    out[offset + 1] = ay as f32;
    out[offset + 2] = bx as f32;
    out[offset + 3] = by as f32;
    out[offset + 4] = cx as f32;
    out[offset + 5] = cy as f32;
    out[offset + 6] = ax as f32;
    out[offset + 7] = ay as f32;
    out[offset + 8] = cx as f32;
    out[offset + 9] = cy as f32;
    out[offset + 10] = dx as f32;
    out[offset + 11] = dy as f32;
    return offset + VERTICES_PER_SEGMENT * FLOATS_PER_VERTEX;
}
