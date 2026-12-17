import { LIGHT_FLOATS, MEMORY_FLOATS, MOST_LIGHTS, MOST_REMEMBERED } from './lightLayout';

const MEMORY_ORIGIN_OFFSET : i32 = MOST_LIGHTS * LIGHT_FLOATS;
const FAN_OFFSET : i32 = MEMORY_ORIGIN_OFFSET + MOST_REMEMBERED * MEMORY_FLOATS;
const FIRST_VERTEX_FLOATS : i32 = 16384;
const FIRST_FLOATS : i32 = FAN_OFFSET + 2 * FIRST_VERTEX_FLOATS;
const U32_COUNT : i32 = 4 * MOST_LIGHTS + 2 * MOST_REMEMBERED;

/**
 * A frame's lighting as numbers, written by `LightFrameBuilder` and read by `HdrLighting` (through `RecordLightFrame`, its
 * `LightFrame`): typed arrays at offsets, kept and grown (doubling) as needed, so the steady frame allocates nothing. In the
 * TypeScript build the client reads it as it is; in a wasm build the game's host reads its arrays and numbers from memory.
 *
 * `f32`, from 0: `MOST_LIGHTS` lights of `LIGHT_FLOATS` (`LightAt`) from `lightOffset`, `lightCount` in use; then
 * `MOST_REMEMBERED` remembered chunks' top left corners from `memoryOriginOffset`; then the fans' vertices from `fanOffset`
 * (`fanFloats` of them, written again only when `fanVersion` moves on), and the shadows' after them from `shadowOffset`
 * (`shadowFloats`, written every frame). `u32`: light i's fan's first vertex and vertex count, then its shadows', at
 * `fanFirstOffset + i`, `fanCountOffset + i`, `shadowFirstOffset + i` and `shadowCountOffset + i` (vertices counted from
 * the fans' or shadows' first); remembered chunk i's mask id and version at `memoryIdOffset + i` and
 * `memoryVersionOffset + i`, its mask's bytes in `memoryMasks[i]`, `memorySize` a side.
 */
export class LightFrameRecord {
    /** The frame's floats (see above). Made again, bigger, when the fans and shadows outgrow it: read it afresh each frame. */
    f32 : Float32Array = new Float32Array(FIRST_FLOATS);
    /** The frame's whole numbers (see above). */
    u32 : Uint32Array = new Uint32Array(U32_COUNT);

    /** Where the lights start in `f32`, how many there are, and whether any glows. */
    readonly lightOffset : i32 = 0;
    lightCount : i32 = 0;
    hasGlow : boolean = false;

    /** Where the fans start in `f32`, their floats, and their version, which moves on whenever any is written again. */
    readonly fanOffset : i32 = FAN_OFFSET;
    fanFloats : i32 = 0;
    fanVersion : i32 = 0;
    /** Where each light's fan's first vertex and vertex count are in `u32`. */
    readonly fanFirstOffset : i32 = 0;
    readonly fanCountOffset : i32 = MOST_LIGHTS;

    /** Where the shadows start in `f32` (just after the fans) and their floats. */
    shadowOffset : i32 = FAN_OFFSET;
    shadowFloats : i32 = 0;
    /** Where each light's shadows' first vertex and vertex count are in `u32`. */
    readonly shadowFirstOffset : i32 = 2 * MOST_LIGHTS;
    readonly shadowCountOffset : i32 = 3 * MOST_LIGHTS;

    /** How many remembered chunks are in view; where their top left corners are in `f32`, and their ids and versions in `u32`. */
    memoryCount : i32 = 0;
    readonly memoryOriginOffset : i32 = MEMORY_ORIGIN_OFFSET;
    readonly memoryIdOffset : i32 = 4 * MOST_LIGHTS;
    readonly memoryVersionOffset : i32 = 4 * MOST_LIGHTS + MOST_REMEMBERED;
    /** Each remembered chunk's mask, one byte a pixel, row by row: the first `memoryCount` are this frame's. */
    memoryMasks : Uint8Array[] = [];
    /** How many pixels a remembered chunk's mask is a side. */
    memorySize : i32 = 0;

    /** The view's top left in the world and its zoom, and the player, whom shadows are sharpest round. */
    viewLeft : number = 0;
    viewTop : number = 0;
    zoom : number = 1;
    focusX : number = 0;
    focusY : number = 0;

    /** Room for at least `floats` floats in `f32`, keeping those it has: a new array (twice as big, at least) if it's short. */
    reserve(floats : i32) : void {
        const f32 = this.f32;
        if (f32.length >= floats) return;
        const grown = new Float32Array(i32(Math.max(floats, f32.length * 2)));
        for (let i = 0; i < f32.length; i++) grown[i] = f32[i];
        this.f32 = grown;
    }
}
