// The quad pipeline's shader (WGSL), as a string the executor compiles (GpuExecutor.ts): a TypeScript module, so
// the engine's files need no bundler loader to be read.
export const QUAD_SHADER = `// One quad an instance: a sprite, a shape drawn by its distance, a fill, or a backdrop's full-screen
// read of the frame so far (greyed, torn or doubled). What an instance's numbers mean is \`InstanceAt\` (Batcher.ts). Colours
// come in straight and go out premultiplied, for the blend states in GpuExecutor.ts.

struct Look {
    // The grey's luminance weights (r, g, b, unused).
    weights : vec4f,
    // The grey's shade (as a canvas fills it, to 255 steps), the grey backing where a picture is see-through, unused, unused.
    shade : vec4f,
    // The grey's lift (r, g, b, 0 to 1), unused.
    lift : vec4f,
};

@group(0) @binding(0) var<uniform> look : Look;
@group(0) @binding(1) var filtering : sampler;
@group(1) @binding(0) var picture : texture_2d_array<f32>;
// A sprite's mask (a data picture: how much of its own colours shows, in its alpha), or a blank one.
@group(2) @binding(0) var mask : texture_2d<f32>;

const SPRITE : u32 = 16u;
const BACKDROP_GREY : u32 = 32u;
const DISC : u32 = 0u;
const ELLIPSE : u32 = 1u;
const RING : u32 = 2u;
const ARC : u32 = 3u;
const WEDGE : u32 = 4u;
const BAR : u32 = 5u;
const CAPSULE : u32 = 6u;
const GLOW : u32 = 7u;
const RECT : u32 = 8u;
const PI : f32 = 3.14159265358979;
const FULL_TURN : f32 = 6.28318530717959;

struct Instance {
    @builtin(vertex_index) corner : u32,
    @location(0) matrix : vec4f,
    @location(1) moveKindLayer : vec4f,
    @location(2) box : vec4f,
    @location(3) q0 : vec4f,
    @location(4) q1 : vec4f,
    @location(5) c0 : vec4f,
    @location(6) c1 : vec4f,
    @location(7) c2 : vec4f,
};

struct Fragment {
    @builtin(position) position : vec4f,
    @location(0) local : vec2f,
    @location(1) uv : vec2f,
    @location(2) @interpolate(flat) kind : u32,
    @location(3) @interpolate(flat) layer : u32,
    @location(4) @interpolate(flat) q0 : vec4f,
    @location(5) @interpolate(flat) q1 : vec4f,
    @location(6) @interpolate(flat) c0 : vec4f,
    @location(7) @interpolate(flat) c1 : vec4f,
    @location(8) @interpolate(flat) c2 : vec4f,
    @location(9) maskUv : vec2f,
};

@vertex fn quadVertex(in : Instance) -> Fragment {
    let corner = vec2f(f32(in.corner & 1u), f32(in.corner >> 1u));
    let local = mix(in.box.xy, in.box.zw, corner);
    var out : Fragment;
    out.position = vec4f(in.matrix.x * local.x + in.matrix.z * local.y + in.moveKindLayer.x,
        in.matrix.y * local.x + in.matrix.w * local.y + in.moveKindLayer.y, 0.0, 1.0);
    out.local = local;
    out.uv = mix(in.q0.xy, in.q0.zw, corner);
    // A sprite's part of its mask (anything, for what has none).
    out.maskUv = mix(in.c1.xy, in.c1.zw, corner);
    out.kind = u32(in.moveKindLayer.z + 0.5);
    out.layer = u32(in.moveKindLayer.w + 0.5);
    out.q0 = in.q0;
    out.q1 = in.q1;
    out.c0 = in.c0;
    out.c1 = in.c1;
    out.c2 = in.c2;
    return out;
}

/** How much of a pixel is inside, \`d\` its distance outside the edge and \`px\` a pixel, both in the shape's units. */
fn coverage(d : f32, px : f32) -> f32 {
    return clamp(0.5 - d / px, 0.0, 1.0);
}

fn premultiplied(colour : vec4f) -> vec4f {
    return vec4f(colour.rgb * colour.a, colour.a);
}

/** \`top\` over \`under\`, both premultiplied, as source-over. */
fn over(top : vec4f, under : vec4f) -> vec4f {
    return top + under * (1.0 - top.a);
}

/** A filled shape with its outline (\`width\` wide, centred on its edge at distance \`d\`) stroked over it, if it has one. */
fn outlined(fill : vec4f, d : f32, width : f32, colour : vec4f, px : f32) -> vec4f {
    if (width <= 0.0) {
        return fill;
    }
    return over(premultiplied(colour) * coverage(abs(d) - width * 0.5, px), fill);
}

/** The signed distance from a box \`size\` from the origin, its corners rounded \`radius\` (no more than half its shorter side, as a canvas has it). */
fn roundBox(p : vec2f, size : vec2f, radius : f32) -> f32 {
    let r = max(min(radius, min(size.x, size.y) * 0.5), 0.0);
    let q = abs(p - size * 0.5) - (size * 0.5 - vec2f(r));
    return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

/** An angle measured round from \`zero\`, clockwise on the screen, 0 up to a whole turn. */
fn turnFrom(p : vec2f, zero : f32) -> f32 {
    let angle = atan2(p.y, p.x) - zero;
    return angle - floor(angle / FULL_TURN) * FULL_TURN;
}

fn sprite(in : Fragment, sampled : vec4f) -> vec4f {
    // A picture's texels are premultiplied, but a data picture's (written straight on the CPU).
    var texel = sampled;
    if (in.c2.x > 0.5) {
        texel = vec4f(sampled.rgb * sampled.a, sampled.a);
    }
    let grey = in.q1.x;
    let alpha = in.q1.z;
    let masked = in.q1.w > 0.5;
    let a = texel.a;
    var straight = vec3f(0.0);
    if (a > 0.0) {
        straight = texel.rgb / a;
    }
    // Mixed toward the tint by its alpha, keeping its own.
    straight = mix(straight, in.c0.rgb, in.c0.a);
    let own = vec4f(straight * a, a) * alpha;
    if (grey <= 0.0 && !masked) {
        return own;
    }
    // Its grey copy, as sleepyCopy paints it: the grey backing showing where it's see-through, its luminance, shaded, lifted.
    let luminance = dot(straight, look.weights.rgb);
    let drained = (1.0 - a) * look.shade.y + a * luminance;
    let greyed = clamp(vec3f(drained * look.shade.x) + look.lift.rgb, vec3f(0.0), vec3f(1.0));
    let copy = vec4f(greyed * a, a) * alpha;
    if (masked) {
        // Its own colours over its grey copy as strongly as the mask says there, smoothed between the mask's pixels.
        let shown = textureSampleLevel(mask, filtering, in.maskUv, 0.0).a;
        return over(own * shown, copy);
    }
    if (grey >= 1.0) {
        return copy;
    }
    // The copy over its own colours as strongly as it's grey, as the canvas draws the one over the other (added, for a sprite that adds).
    let part = copy * grey;
    if (in.q1.y > 0.5) {
        return own + part;
    }
    return over(part, own);
}

/** A disc's or wedge's colour at a distance from its middle: its own, or fading to its rim's. */
fn faded(in : Fragment, fades : f32, along : f32) -> vec4f {
    if (fades > 0.5) {
        return mix(in.c0, in.c1, clamp(along, 0.0, 1.0));
    }
    return in.c0;
}

fn ellipseDistance(p : vec2f, radii : vec2f) -> f32 {
    let k0 = length(p / radii);
    let k1 = length(p / (radii * radii));
    if (k1 <= 0.0) {
        return -min(radii.x, radii.y);
    }
    return k0 * (k0 - 1.0) / k1;
}

/** How far outside a dash a point \`s\` along a dashed line is (below 0 inside one), dashes \`dash\` long with \`gap\` between from 0. */
fn outsideDash(s : f32, dash : f32, gap : f32) -> f32 {
    let period = dash + gap;
    let q = s - floor(s / period) * period;
    if (q <= dash) {
        return max(-q, q - dash);
    }
    return min(q - dash, period - q);
}

/**
 * How far round an ellipse's outline (radii \`radii\`) a point is from its angle 0, clockwise, as a canvas measures a dash
 * along \`ellipse()\`: by its parametric angle, the length of the outline up to it worked out by Simpson's rule.
 */
fn alongEllipse(p : vec2f, radii : vec2f) -> f32 {
    let angle = turnFrom(p / radii, 0.0);
    let steps = 16;
    let h = angle / f32(steps);
    var sum = 0.0;
    for (var k = 0; k <= steps; k++) {
        let t = f32(k) * h;
        let speed = length(vec2f(radii.x * sin(t), radii.y * cos(t)));
        var weight = 2.0;
        if (k == 0 || k == steps) {
            weight = 1.0;
        } else if (k % 2 == 1) {
            weight = 4.0;
        }
        sum += weight * speed;
    }
    return sum * h / 3.0;
}

fn ellipse(in : Fragment, px : f32) -> vec4f {
    let radii = in.q0.xy;
    let width = in.q0.z;
    let d = ellipseDistance(in.local, radii);
    let fill = premultiplied(in.c0) * coverage(d, px);
    if (width <= 0.0) {
        return fill;
    }
    var line = abs(d) - width * 0.5;
    if (in.q1.x > 0.0) {
        line = max(line, outsideDash(alongEllipse(in.local, radii) + in.q1.z, in.q1.x, in.q1.y));
    }
    return over(premultiplied(in.c2) * coverage(line, px), fill);
}

fn ring(in : Fragment, px : f32) -> vec4f {
    let radius = in.q0.x;
    let width = in.q0.y;
    let dash = in.q0.z;
    let gap = in.q0.w;
    var d = abs(length(in.local) - radius) - width * 0.5;
    if (dash > 0.0) {
        // Dashed from the angle 0, clockwise, \`offset\` along, as a canvas dashes a whole circle.
        d = max(d, outsideDash(turnFrom(in.local, 0.0) * radius + in.q1.x, dash, gap));
    }
    return premultiplied(in.c0) * coverage(d, px);
}

fn arc(in : Fragment, px : f32) -> vec4f {
    let radius = in.q0.x;
    let half = in.q0.y * 0.5;
    let start = in.q0.z;
    let sweep = in.q0.w;
    let p = in.local;
    // Round-ended: the distance to either end, or to the circle within the sweep.
    let first = vec2f(cos(start), sin(start)) * radius;
    let last = vec2f(cos(start + sweep), sin(start + sweep)) * radius;
    var d = min(length(p - first), length(p - last)) - half;
    if (sweep >= FULL_TURN - 0.0001 || turnFrom(p, start) <= sweep) {
        d = min(d, abs(length(p) - radius) - half);
    }
    return premultiplied(in.c0) * coverage(d, px);
}

fn wedge(in : Fragment, px : f32) -> vec4f {
    let radius = in.q0.x;
    let halfAngle = min(in.q0.y, PI);
    // Turned to point along x: across it, then along it.
    let p = vec2f(abs(in.local.y), in.local.x);
    let edge = vec2f(sin(halfAngle), cos(halfAngle));
    let l = length(p) - radius;
    let m = length(p - edge * clamp(dot(p, edge), 0.0, radius));
    let d = max(l, m * sign(edge.y * p.x - edge.x * p.y));
    return premultiplied(faded(in, in.q0.z, length(in.local) / radius)) * coverage(d, px);
}

fn bar(in : Fragment, px : f32) -> vec4f {
    let size = in.q0.xy;
    let radius = in.q0.z;
    let share = in.q0.w;
    let d = roundBox(in.local, size, radius);
    var colour = premultiplied(in.c1) * coverage(d, px);
    if (share > 0.0) {
        let filled = roundBox(in.local, vec2f(size.x * min(share, 1.0), size.y), radius);
        colour = over(premultiplied(in.c0) * coverage(filled, px), colour);
    }
    return outlined(colour, d, in.q1.x, in.c2, px);
}

fn capsule(in : Fragment, px : f32) -> vec4f {
    let to = in.q0.xy;
    let along = dot(to, to);
    var h = 0.0;
    if (along > 0.0) {
        h = clamp(dot(in.local, to) / along, 0.0, 1.0);
    }
    let d = length(in.local - to * h) - in.q0.z * 0.5;
    return premultiplied(in.c0) * coverage(d, px);
}

fn glow(in : Fragment, px : f32) -> vec4f {
    let radius = in.q0.x;
    let t = length(in.local) / radius;
    let first = in.q0.y;
    let middle = in.q0.z;
    let last = in.q0.w;
    var colour = in.c0;
    if (middle >= 0.0) {
        if (t >= last) {
            colour = in.c2;
        } else if (t >= middle) {
            colour = mix(in.c1, in.c2, (t - middle) / max(last - middle, 0.00001));
        } else if (t > first) {
            colour = mix(in.c0, in.c1, (t - first) / max(middle - first, 0.00001));
        }
    } else if (t >= last) {
        colour = in.c2;
    } else if (t > first) {
        colour = mix(in.c0, in.c2, (t - first) / max(last - first, 0.00001));
    }
    return premultiplied(colour) * coverage(length(in.local) - radius, px);
}

@fragment fn quadFragment(in : Fragment) -> @location(0) vec4f {
    // Worked out before anything branches on the instance's kind, as a derivative must be.
    let px = max(0.5 * (length(dpdx(in.local)) + length(dpdy(in.local))), 0.000001);
    let texel = textureSampleLevel(picture, filtering, in.uv, in.layer, 0.0);
    switch in.kind {
        case SPRITE: {
            return sprite(in, texel);
        }
        case DISC: {
            let d = length(in.local) - in.q0.x;
            let fill = premultiplied(faded(in, in.q0.y, length(in.local) / in.q0.x)) * coverage(d, px);
            return outlined(fill, d, in.q0.z, in.c2, px);
        }
        case ELLIPSE: {
            return ellipse(in, px);
        }
        case RING: {
            return ring(in, px);
        }
        case ARC: {
            return arc(in, px);
        }
        case WEDGE: {
            return wedge(in, px);
        }
        case BAR: {
            return bar(in, px);
        }
        case CAPSULE: {
            return capsule(in, px);
        }
        case GLOW: {
            return glow(in, px);
        }
        case RECT: {
            let d = roundBox(in.local, in.q0.xy, 0.0);
            return outlined(premultiplied(in.c0) * coverage(d, px), d, in.q0.z, in.c2, px);
        }
        default: {
            return vec4f(0.0);
        }
    }
}

// --- A backdrop: the frame so far, read back through its effect ---------------------------------------

const BACKDROP_TEAR : u32 = 33u;
const BACKDROP_DOUBLE : u32 = 34u;

struct Backdrop {
    @builtin(position) position : vec4f,
    @location(0) @interpolate(flat) q0 : vec4f,
    @location(1) @interpolate(flat) c0 : vec4f,
    // The box it's kept within, in the pass's pixels (left, top, right, bottom).
    @location(2) @interpolate(flat) box : vec4f,
    @location(3) @interpolate(flat) kind : u32,
};

@vertex fn backdropVertex(in : Instance) -> Backdrop {
    // One triangle over the whole screen.
    let corner = vec2f(f32((in.corner << 1u) & 2u), f32(in.corner & 2u));
    var out : Backdrop;
    out.position = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
    out.q0 = in.q0;
    out.c0 = in.c0;
    out.box = in.box;
    out.kind = u32(in.moveKindLayer.z + 0.5);
    return out;
}

@fragment fn backdropFragment(in : Backdrop) -> @location(0) vec4f {
    let at = vec2i(in.position.xy);
    let frame = textureLoad(picture, at, 0, 0);
    // Outside its box, the frame as it was.
    let p = in.position.xy;
    if (p.x < in.box.x || p.y < in.box.y || p.x >= in.box.z || p.y >= in.box.w) {
        return frame;
    }
    if (in.kind == BACKDROP_TEAR) {
        // The gap's colour over it (its halves are drawn back from the frame as it was, kept in the texture read here).
        return over(premultiplied(in.c0), frame);
    }
    if (in.kind == BACKDROP_DOUBLE) {
        // A copy of the frame moved by whole pixels, faded, over it: none where the copy would come from off the frame.
        let copied = at - vec2i(in.q0.xy);
        let size = vec2i(textureDimensions(picture));
        if (copied.x < 0 || copied.y < 0 || copied.x >= size.x || copied.y >= size.y) {
            return frame;
        }
        return over(textureLoad(picture, copied, 0, 0) * clamp(in.q0.z, 0.0, 1.0), frame);
    }
    // Drained toward its luminance, tinted by the tint's alpha, as far as its strength says. The frame is opaque.
    let grey = mix(vec3f(dot(frame.rgb, look.weights.rgb)), in.c0.rgb, in.c0.a);
    return vec4f(mix(frame.rgb, grey, clamp(in.q0.x, 0.0, 1.0)), 1.0);
}
`;
