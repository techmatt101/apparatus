import type { DrawList } from '../../client/render/draw/DrawList';
import type { GpuExecutor } from '../../client/render/gpu/GpuExecutor';
import type { LightFrame } from './LightFrame';

/*
 * What a game calls of its lighting, whichever tier it is: `HdrLighting` (tier 2, its own GPU steps and looks) or `LightMap`
 * (tier 1, the draw list's own commands). A game that holds a `Lighting` switches tier by making the other one: it calls
 * the same things in the same places of its frame, and reads the same `LightFrame`.
 */

/** The looks a game draws its sprites with (`SpriteEdit.look`): lit by every light, and faded out of sight as well. */
export interface LightingLooks {
    readonly litLook : number;
    readonly inSightLook : number;
}

/**
 * A tier of lighting, as a game calls it (see the top of this file). Once, when the executor is made (and again on a new
 * one): `install(executor)`. Each frame, in this order: `light(list, frame, isLit)` first, outside any push and target,
 * once the world's space is begun; the sprites the light shades, each `.look(ids.litLook)` (or `ids.inSightLook`); on a
 * lit frame only, `composite(list, frame)`, still in the world's space; then what's added over the lit frame.
 */
export interface Lighting {
    /** The looks its sprites are drawn with. */
    readonly ids : LightingLooks;
    /** Adds what it draws with to the executor, if anything. */
    install(executor : GpuExecutor) : void;
    /** Says the frame's light, before anything it shades is drawn. `isLit` false draws no light. */
    light(list : DrawList, frame : LightFrame, isLit : boolean) : void;
    /** Shades what's drawn since `light` by the frame's light, and adds the lights' glows. Lit frames only. */
    composite(list : DrawList, frame : LightFrame) : void;
}
