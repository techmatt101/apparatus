// HdrLighting's shaders (WGSL), as strings its pipelines compile (HdrLighting.ts). What every light and the camera are is
// shared (`lightsAt`, at the group a shader keeps them in); then one module for the light pass (fans, shadows, glow, the
// remembered chunks), one for the blur, one for the composite, and one for the sprites lit by them (a look: the
// executor's instances, picture and plane at groups 0 to 2, the lights at group 3).

/**
 * The camera (`HdrLighting`'s uniform, sixteen floats: the view's top left and zoom, the softest shadow's distance; the
 * frame's size and the blur's; the player and how soft a shadow is near and far; how many lights, how strongly normals
 * shade and how high the lights are), every light (`LIGHT_FLOATS` each, `lighting/contract/lightLayout.ts`), the falloff
 * picture and the smooth sampler, at bindings 0 to 3 of `group`; with how far a light reaches a point and how much of its
 * cone does.
 */
export function lightsAt(group : number) : string {
    return `
struct Camera {
    view : vec4f,
    viewport : vec4f,
    shadow : vec4f,
    lighting : vec4f,
};

struct Light {
    centre : vec2f,
    radius : f32,
    intensity : f32,
    colour : vec3f,
    glow : f32,
    glowColour : vec3f,
    isSight : f32,
    cone : vec4f,
    fade : f32,
};

struct LightOutput {
    @location(0) light : vec4f,
    @location(1) glow : vec4f,
};

const NOT_A_CONE = -1.0;
const AT_THE_LIGHT = 0.001;

@group(${group}) @binding(0) var<uniform> camera : Camera;
@group(${group}) @binding(1) var<storage, read> lights : array<Light>;
@group(${group}) @binding(2) var falloffTexture : texture_2d<f32>;
@group(${group}) @binding(3) var smoothSampler : sampler;

fn coneOf(light : Light, world : vec2f) -> f32 {
    if (light.cone.z < NOT_A_CONE) {
        return 1.0;
    }
    let offset = world - light.centre;
    let distanceAway = length(offset);
    if (distanceAway < AT_THE_LIGHT) {
        return 1.0;
    }
    return smoothstep(light.cone.z, light.cone.w, dot(light.cone.xy, offset / distanceAway));
}

fn reachOf(light : Light, world : vec2f) -> f32 {
    let falloffUv = (world - light.centre) / (2.0 * light.radius) + 0.5;
    let falloff = pow(textureSampleLevel(falloffTexture, smoothSampler, falloffUv, 0.0).a, light.fade);
    return falloff * light.intensity * coneOf(light, world);
}

fn worldToClip(world : vec2f) -> vec4f {
    let screen = (world - camera.view.xy) * camera.view.z;
    let normalised = screen / camera.viewport.xy;
    return vec4f(normalised.x * 2.0 - 1.0, 1.0 - normalised.y * 2.0, 0.0, 1.0);
}

fn quadCorner(vertexIndex : u32) -> vec2f {
    var corners = array<vec2f, 6>(
        vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0),
        vec2f(0.0, 1.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0),
    );
    return corners[vertexIndex];
}

fn fullscreenTriangle(vertexIndex : u32) -> vec4f {
    var corners = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
    return vec4f(corners[vertexIndex], 0.0, 1.0);
}
`;
}

/** Each light's fan (its lit area as triangles) and shadows, and its glow, into the light and glow targets. */
export const FAN_SHADER = `
struct FanVertex {
    @builtin(position) position : vec4f,
    @location(0) world : vec2f,
    @location(1) @interpolate(flat) light : u32,
};

@vertex
fn vertexMain(@location(0) world : vec2f, @builtin(instance_index) light : u32) -> FanVertex {
    var out : FanVertex;
    out.position = worldToClip(world);
    out.world = world;
    out.light = light;
    return out;
}

@fragment
fn brightnessMain(in : FanVertex) -> LightOutput {
    let light = lights[in.light];
    var out : LightOutput;
    out.light = vec4f(light.colour * reachOf(light, in.world), light.isSight * coneOf(light, in.world));
    out.glow = vec4f(0.0);
    return out;
}

@fragment
fn shadowMain(in : FanVertex) -> LightOutput {
    var out : LightOutput;
    out.light = vec4f(0.0);
    out.glow = vec4f(0.0);
    return out;
}

@fragment
fn glowMain(in : FanVertex) -> LightOutput {
    let light = lights[in.light];
    let fromCentre = clamp(distance(in.world, light.centre) / light.radius, 0.0, 1.0);
    let amount = (1.0 - fromCentre) * light.intensity * light.glow;
    var out : LightOutput;
    out.light = vec4f(0.0);
    out.glow = vec4f(light.glowColour * amount, 0.0);
    return out;
}
`;

/** A remembered chunk's mask (a data picture, the executor's picture group) into the glow target's alpha: what's been seen. */
export const MEMORY_SHADER = `
override chunkSize : f32;

@group(1) @binding(0) var maskTexture : texture_2d_array<f32>;

struct MemoryVertex {
    @builtin(position) position : vec4f,
    @location(0) uv : vec2f,
};

@vertex
fn vertexMain(@builtin(vertex_index) vertexIndex : u32, @location(0) origin : vec2f) -> MemoryVertex {
    let corner = quadCorner(vertexIndex);
    var out : MemoryVertex;
    out.position = worldToClip(origin + corner * chunkSize);
    out.uv = corner;
    return out;
}

@fragment
fn fragmentMain(in : MemoryVertex) -> LightOutput {
    let seen = textureSample(maskTexture, smoothSampler, in.uv, 0).r;
    var out : LightOutput;
    out.light = vec4f(0.0);
    out.glow = vec4f(0.0, 0.0, 0.0, seen);
    return out;
}
`;

/** Half the light and glow targets, blurred along one axis, the more the further from the player. */
export const BLUR_SHADER = `
override blurAxisX : f32;
override blurAxisY : f32;

const TAPS_EACH_SIDE = 6;
const TAP_SPACING_IN_SIGMAS = 0.4;

@group(1) @binding(0) var lightSource : texture_2d<f32>;
@group(1) @binding(1) var glowSource : texture_2d<f32>;
@group(1) @binding(2) var sourceSampler : sampler;

@vertex
fn vertexMain(@builtin(vertex_index) vertexIndex : u32) -> @builtin(position) vec4f {
    return fullscreenTriangle(vertexIndex);
}

fn shadowSoftnessAt(blurPixel : vec2f) -> f32 {
    let screenPixel = blurPixel * camera.viewport.xy / camera.viewport.zw;
    let world = camera.view.xy + screenPixel / camera.view.z;
    let awayFromPlayer = clamp(distance(world, camera.shadow.xy) / camera.view.w, 0.0, 1.0);
    return mix(camera.shadow.z, camera.shadow.w, awayFromPlayer);
}

@fragment
fn fragmentMain(@builtin(position) position : vec4f) -> LightOutput {
    let uv = position.xy / camera.viewport.zw;
    let softness = shadowSoftnessAt(position.xy);
    let tapStep = vec2f(blurAxisX, blurAxisY) * softness * TAP_SPACING_IN_SIGMAS / camera.viewport.xy;
    var light = vec4f(0.0);
    var glow = vec4f(0.0);
    var weights = 0.0;
    for (var tap = -TAPS_EACH_SIDE; tap <= TAPS_EACH_SIDE; tap++) {
        let spread = f32(tap) * TAP_SPACING_IN_SIGMAS;
        let weight = exp(-0.5 * spread * spread);
        let at = uv + tapStep * f32(tap);
        light += textureSampleLevel(lightSource, sourceSampler, at, 0.0) * weight;
        glow += textureSampleLevel(glowSource, sourceSampler, at, 0.0) * weight;
        weights += weight;
    }
    var out : LightOutput;
    out.light = light / weights;
    out.glow = glow / weights;
    return out;
}
`;

/**
 * The frame shaded by the soft light (tone-mapped, then halved for the blend that doubles it: dst × src + src × dst), and
 * the warm glow added over it.
 */
export const COMPOSITE_SHADER = `
override rememberedBrightness : f32;
override outOfViewLighting : f32;
override exposure : f32;
override contrast : f32;
override brightestLighting : f32;

const DOUBLED_BY_BLEND = 0.5;

@group(1) @binding(0) var softLightTexture : texture_2d<f32>;
@group(1) @binding(1) var softGlowTexture : texture_2d<f32>;
@group(1) @binding(2) var softSampler : sampler;

@vertex
fn vertexMain(@builtin(vertex_index) vertexIndex : u32) -> @builtin(position) vec4f {
    return fullscreenTriangle(vertexIndex);
}

fn lightingVisibility(inView : f32) -> f32 {
    return mix(outOfViewLighting, 1.0, saturate(inView));
}

fn toneMapped(lighting : vec3f) -> vec3f {
    let exposed = vec3f(1.0) - exp(-lighting * exposure);
    return pow(exposed, vec3f(contrast)) * brightestLighting;
}

@fragment
fn shadeMain(@builtin(position) position : vec4f) -> @location(0) vec4f {
    let uv = position.xy / camera.viewport.xy;
    let light = textureSample(softLightTexture, softSampler, uv);
    let explored = saturate(textureSample(softGlowTexture, softSampler, uv).a);
    let lighting = light.rgb * lightingVisibility(light.a);
    return vec4f(toneMapped(explored * (rememberedBrightness + lighting)) * DOUBLED_BY_BLEND, 1.0);
}

@fragment
fn warmGlowMain(@builtin(position) position : vec4f) -> @location(0) vec4f {
    let uv = position.xy / camera.viewport.xy;
    let light = textureSample(softLightTexture, softSampler, uv);
    let glow = textureSample(softGlowTexture, softSampler, uv);
    let seen = glow.rgb * saturate(glow.a) * lightingVisibility(light.a);
    return vec4f(pow(seen, vec3f(contrast)), 0.0);
}
`;

/**
 * A sprite lit by every light, its companion plane's normals shading it per light (turned with it), sampled to the pixel;
 * and in sight (`fragmentInSight`), faded by the soft light's sight. Reads the executor's instances (`InstanceAt`): its
 * corners and matrix to clip space, its part of the picture and layer, its tint (its colour mixed toward the tint by the
 * tint's alpha, as the executor's own sprites are), its alpha, whether its picture is straight, the cosine and sine of its
 * turn and whether it has a plane.
 */
export const LIT_SPRITE_SHADER = `
@group(1) @binding(0) var picture : texture_2d_array<f32>;
@group(1) @binding(1) var plane : texture_2d_array<f32>;
@group(3) @binding(4) var nearestSampler : sampler;
@group(3) @binding(5) var softLightTexture : texture_2d<f32>;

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

struct SpriteVertex {
    @builtin(position) position : vec4f,
    @location(0) uv : vec2f,
    @location(1) @interpolate(flat) tint : vec4f,
    @location(7) @interpolate(flat) alpha : f32,
    @location(2) world : vec2f,
    @location(3) @interpolate(flat) turn : vec2f,
    @location(4) @interpolate(flat) isNormalMapped : f32,
    @location(5) @interpolate(flat) layer : u32,
    @location(6) @interpolate(flat) isStraight : f32,
};

@vertex
fn vertexMain(in : Instance) -> SpriteVertex {
    let corner = vec2f(f32(in.corner & 1u), f32(in.corner >> 1u));
    let local = mix(in.box.xy, in.box.zw, corner);
    let clip = vec2f(in.matrix.x * local.x + in.matrix.z * local.y + in.moveKindLayer.x,
        in.matrix.y * local.x + in.matrix.w * local.y + in.moveKindLayer.y);
    let pixel = vec2f((clip.x + 1.0) * 0.5, (1.0 - clip.y) * 0.5) * camera.viewport.xy;
    var out : SpriteVertex;
    out.position = vec4f(clip, 0.0, 1.0);
    out.uv = mix(in.q0.xy, in.q0.zw, corner);
    out.tint = in.c0;
    out.alpha = in.q1.z;
    out.world = camera.view.xy + pixel / camera.view.z;
    out.turn = in.c2.yz;
    out.isNormalMapped = in.c2.w;
    out.layer = u32(in.moveKindLayer.w + 0.5);
    out.isStraight = in.c2.x;
    return out;
}

const NO_LIGHT = 0.0001;

fn normalShade(in : SpriteVertex) -> vec3f {
    if (in.isNormalMapped == 0.0) {
        return vec3f(1.0);
    }
    let encoded = textureSampleLevel(plane, nearestSampler, in.uv, in.layer, 0.0).xyz * 2.0 - 1.0;
    let pointingDown = -encoded.y;
    let normal = normalize(vec3f(
        encoded.x * in.turn.x - pointingDown * in.turn.y,
        encoded.x * in.turn.y + pointingDown * in.turn.x,
        encoded.z,
    ));
    let lightCount = u32(camera.lighting.x);
    let normalStrength = camera.lighting.y;
    let lightHeight = camera.lighting.z;
    var shaded = vec3f(0.0);
    var unshaded = vec3f(0.0);
    for (var i = 0u; i < lightCount; i++) {
        let light = lights[i];
        let arriving = light.colour * reachOf(light, in.world);
        let towards = normalize(vec3f(light.centre - in.world, lightHeight));
        let facing = max(0.0, 1.0 + normalStrength * (dot(normal, towards) - towards.z));
        shaded += arriving * facing;
        unshaded += arriving;
    }
    return select(shaded / max(unshaded, vec3f(NO_LIGHT)), vec3f(1.0), unshaded < vec3f(NO_LIGHT));
}

fn shadedSprite(in : SpriteVertex) -> vec4f {
    var texel = textureSample(picture, nearestSampler, in.uv, in.layer);
    if (in.isStraight > 0.5) {
        texel = vec4f(texel.rgb * texel.a, texel.a);
    }
    let tinted = vec4f(mix(texel.rgb, in.tint.rgb * texel.a, in.tint.a), texel.a);
    let colour = tinted * in.alpha;
    return vec4f(colour.rgb * normalShade(in), colour.a);
}

@fragment
fn fragmentMain(in : SpriteVertex) -> @location(0) vec4f {
    return shadedSprite(in);
}

@fragment
fn fragmentInSight(in : SpriteVertex) -> @location(0) vec4f {
    let sight = saturate(textureSample(softLightTexture, smoothSampler, in.position.xy / camera.viewport.xy).a);
    return shadedSprite(in) * sight;
}
`;
