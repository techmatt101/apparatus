// The mesh pipeline's shader (WGSL), as a string the executor compiles (GpuExecutor.ts): a TypeScript module, so
// the engine's files need no bundler loader to be read.
export const MESH_SHADER = `// Triangles from vertices: a fan coloured by the distance from its middle, a fan of a picture (or a
// picture on one side of a line), or a ribbon (or a strip) antialiased by the distance from its line.
// What a vertex's numbers mean is \`VertexAt\` (Batcher.ts); a ribbon's or a strip's come as a smaller
// line vertex (\`LineAt\`, \`lineVertex\`), drawn by the same fragment. Colours come in straight and go out premultiplied; a picture's texels are
// premultiplied already (but a data picture's, which are straight).

@group(0) @binding(1) var filtering : sampler;
@group(1) @binding(0) var picture : texture_2d_array<f32>;

struct Vertex {
    @location(0) clip : vec2f,
    @location(1) point : vec2f,
    @location(2) reach : f32,
    @location(3) inner : vec4f,
    @location(4) outer : vec4f,
    @location(5) uv : vec2f,
    @location(6) layer : f32,
};

struct Fragment {
    @builtin(position) position : vec4f,
    @location(0) point : vec2f,
    // Interpolated: a strip's half width varies along it (a fan's reach and a ribbon's half width are the same at every vertex).
    @location(1) reach : f32,
    @location(2) @interpolate(flat) inner : vec4f,
    @location(3) @interpolate(flat) outer : vec4f,
    @location(4) uv : vec2f,
    @location(5) @interpolate(flat) layer : u32,
};

@vertex fn meshVertex(in : Vertex) -> Fragment {
    var out : Fragment;
    out.position = vec4f(in.clip, 0.0, 1.0);
    out.point = in.point;
    out.reach = in.reach;
    out.inner = in.inner;
    out.outer = in.outer;
    out.uv = in.uv;
    out.layer = u32(in.layer + 0.5);
    return out;
}

// A line vertex (a ribbon's or a strip's): what a mesh vertex of one carries, in fewer bytes (\`LineAt\`), its colour as four bytes.
struct LineVertex {
    @location(0) clip : vec2f,
    @location(1) point : vec2f,
    @location(2) reach : f32,
    @location(3) colour : vec4f,
};

@vertex fn lineVertex(in : LineVertex) -> Fragment {
    var out : Fragment;
    out.position = vec4f(in.clip, 0.0, 1.0);
    out.point = in.point;
    out.reach = in.reach;
    out.inner = in.colour;
    out.outer = in.colour;
    out.uv = vec2f(0.0, 0.0);
    out.layer = 0u;
    return out;
}

@fragment fn meshFragment(in : Fragment) -> @location(0) vec4f {
    let px = max(0.5 * (length(dpdx(in.point)) + length(dpdy(in.point))), 0.000001);
    let distance = length(in.point);
    if (in.reach == 0.0) {
        // A fan of a picture: the picture where the point falls in it, kept within its part of the texture.
        var texel = textureSampleLevel(picture, filtering, clamp(in.uv, in.outer.xy, in.outer.zw), in.layer, 0.0);
        if (in.inner.x > 0.5) {
            texel = vec4f(texel.rgb * texel.a, texel.a);
        }
        // Fading out across the fringe outside its outline.
        return texel * (in.inner.a * clamp(in.point.x, 0.0, 1.0));
    }
    if (in.reach > 0.0) {
        // A fan: its middle's colour out to its reach's.
        let colour = mix(in.inner, in.outer, clamp(distance / in.reach, 0.0, 1.0));
        return vec4f(colour.rgb * colour.a, colour.a);
    }
    // A ribbon or a strip: its half width is the reach, below 0.
    let cover = clamp(0.5 - (distance + in.reach) / px, 0.0, 1.0);
    return vec4f(in.inner.rgb * in.inner.a, in.inner.a) * cover;
}
`;
