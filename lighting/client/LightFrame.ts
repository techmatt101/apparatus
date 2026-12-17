import type { DataPicture } from '../../client/render/draw/DataPicture';

/*
 * What `HdrLighting` reads of a frame: its lights, each light's fan (the triangles it lights) and shadows (the triangles its
 * casters hide from it), the remembered chunks in view and the camera. Numbers in typed arrays at offsets, so a game's
 * frame laid out in wasm memory is read where it lies, with nothing copied out and nothing made each frame.
 */

/** Floats a light takes in `LightFrame.f32`, and what each is: see `LightAt`. */
export const LIGHT_FLOATS = 20;

/**
 * Where a light keeps what, from its first float: its centre, radius and intensity; its colour (red, green, blue) and how
 * strongly it glows; its glow's colour and whether it's a sight light (1, what's in view; 0 a lamp's); its cone (the cosine
 * and sine of where it points, the cosines its edge fades between, or `NOT_A_CONE` in the first of them for none); and how
 * its falloff is shaped (the falloff picture's alpha to this power). The rest is padding.
 */
export enum LightAt {
    CENTRE_X, CENTRE_Y, RADIUS, INTENSITY,
    RED, GREEN, BLUE, GLOW,
    GLOW_RED, GLOW_GREEN, GLOW_BLUE, IS_SIGHT,
    CONE_X, CONE_Y, CONE_INNER, CONE_OUTER,
    FADE,
}

/** A cone's inner cosine for a light that has none: below -1, which no cosine is. */
export const NOT_A_CONE = -2;

/** Floats a fan's or a shadow's vertex takes: its x and y in the world. */
export const VERTEX_FLOATS = 2;

/** Floats a remembered chunk's quad takes: its top left in the world. */
export const MEMORY_FLOATS = 2;

/** A frame, as `HdrLighting` reads it (see the top of this file). Read during the frame's paint only. */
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
