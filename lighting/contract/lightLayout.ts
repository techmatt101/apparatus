/*
 * How a frame's lights are laid out as numbers: what the sim writes (`lighting/sim/LightFrameBuilder.ts`) and the client
 * reads (`lighting/client/LightFrame.ts`, `HdrLighting`), one copy for both sides.
 */

/** Floats a light takes in a frame's floats, and what each is: see `LightAt`. */
export const LIGHT_FLOATS : i32 = 20;

/**
 * Where a light keeps what, from its first float: its centre, radius and intensity; its colour (red, green, blue) and how
 * strongly it glows; its glow's colour and whether it's a sight light (1, what's in view; 0 any other light's); its cone (the
 * cosine and sine of where it points, the cosines its edge fades between, or `NOT_A_CONE` in the first of them for none); and
 * how its falloff is shaped (the falloff picture's alpha to this power). The rest is padding.
 */
export enum LightAt {
    CENTRE_X, CENTRE_Y, RADIUS, INTENSITY,
    RED, GREEN, BLUE, GLOW,
    GLOW_RED, GLOW_GREEN, GLOW_BLUE, IS_SIGHT,
    CONE_X, CONE_Y, CONE_INNER, CONE_OUTER,
    FADE,
}

/** A cone's inner cosine for a light that has none: below -1, which no cosine is. */
export const NOT_A_CONE : number = -2;

/** Floats a fan's or a shadow's vertex takes: its x and y in the world. */
export const VERTEX_FLOATS : i32 = 2;

/** Floats a remembered chunk's quad takes: its top left in the world. */
export const MEMORY_FLOATS : i32 = 2;

/** The most lights a frame holds: a light past it is left out. */
export const MOST_LIGHTS : i32 = 96;

/** The most remembered chunks a frame holds. */
export const MOST_REMEMBERED : i32 = 192;
