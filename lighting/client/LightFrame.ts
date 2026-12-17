import type { DataPicture } from '../../client/render/draw/DataPicture';

/*
 * What `HdrLighting` and `LightMap` read of a frame: its lights, each light's fan (the triangles it lights) and shadows (the triangles its
 * casters hide from it), the remembered chunks in view and the camera. Numbers in typed arrays at offsets, so a game's
 * frame laid out in wasm memory is read where it lies, with nothing copied out and nothing made each frame. How a light's
 * floats are laid out (`LIGHT_FLOATS`, `LightAt`, `NOT_A_CONE`, `VERTEX_FLOATS`, `MEMORY_FLOATS`) is the contract's,
 * `lighting/contract/lightLayout.ts`, shared with the sim that writes them.
 */

/** A frame, as `HdrLighting` and `LightMap` read it (see the top of this file). Read during the frame's paint only. */
export interface LightFrame {
    /** The frame's floats: lights, fan and shadow vertices, remembered chunks' corners. */
    readonly f32 : Float32Array;
    /** The frame's whole numbers: where each light's fan and shadows begin and how many vertices they take. */
    readonly u32 : Uint32Array;
    /** The lights: `lightCount` of `LIGHT_FLOATS` each from `lightOffset` in `f32`; whether any glows. */
    readonly lightOffset : number;
    readonly lightCount : number;
    readonly hasGlow : boolean;
    /**
     * Every light's fan: `fanFloats` floats of vertices from `fanOffset` in `f32`, light i's from vertex `u32[fanFirstOffset + i]`,
     * `u32[fanCountOffset + i]` of them. `fanVersion` moves on whenever any changes (they're copied to the GPU only then).
     */
    readonly fanOffset : number;
    readonly fanFloats : number;
    readonly fanVersion : number;
    readonly fanFirstOffset : number;
    readonly fanCountOffset : number;
    /** Every light's shadows, laid out as the fans are, copied every frame. */
    readonly shadowOffset : number;
    readonly shadowFloats : number;
    readonly shadowFirstOffset : number;
    readonly shadowCountOffset : number;
    /** The remembered chunks in view: `memoryCount` top left corners from `memoryOriginOffset` in `f32`, and each one's mask. */
    readonly memoryCount : number;
    readonly memoryOriginOffset : number;
    /** Remembered chunk i's mask: how much of it has been seen (a one-byte data picture, `DataFormat.R8`). */
    memoryMask(i : number) : DataPicture;
    /** The view's top left in the world (its whole pixels are used), and the zoom. */
    readonly viewLeft : number;
    readonly viewTop : number;
    readonly zoom : number;
    /** The player, whom shadows are sharpest round. */
    readonly focusX : number;
    readonly focusY : number;
}
