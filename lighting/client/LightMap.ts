import { Blend } from '../../client/render/draw/Blend';
import { type Colour, channels } from '../../client/render/draw/colour';
import type { DrawList, Picture } from '../../client/render/draw/DrawList';
import { DrawTarget } from '../../client/render/draw/DrawTarget';
import type { GpuExecutor } from '../../client/render/gpu/GpuExecutor';
import { LIGHT_FLOATS, LightAt, VERTEX_FLOATS } from '../contract/lightLayout';
import type { LightFrame } from './LightFrame';
import type { Lighting, LightingLooks } from './Lighting';

/*
 * Lighting with nothing but the draw list's own commands (tier 1: cheap enough for a phone), from the same `LightFrame`
 * `HdrLighting` reads:
 *
 * 1. `light(list, frame, isLit)`, said first: into a light map (a `DrawTarget` a pixel per `texel` of the world, its pixels
 *    kept to the same places in the world as the view moves, cleared to the darkness), each light's fan (its visibility
 *    polygon, from the frame's fan triangles) laid in its colour, faded from its middle to nothing at its radius (or the
 *    game's picture of its pool, `pools`), clipped to its polygon, added (or laid over: `lightBlend`). A game's own
 *    drawing goes under and over the lights there (`layers`).
 * 2. The sprites, drawn as they are (its looks are the executor's own).
 * 3. `composite(list, frame)`: the light map over the frame, multiplied in; then each glowing light's glow added over it,
 *    its fan in its glow colour fading to nothing at its radius.
 *
 * No GPU step of its own, no stencil and no blur: shadows cast by bodies, the remembered chunks, a cone's soft edge and the
 * dimming of what's out of sight are tier 2's alone (`HdrLighting`). With lighting off nothing is drawn.
 */

/** How the light map looks: the game's taste. */
export interface LightMapOptions {
    /** What no light reaches: the map's clear colour (opaque, as anything multiplied in must be). White leaves the frame as it is. */
    readonly darkness : Colour;
    /** How many world pixels a pixel of the map covers: bigger is cheaper and softer. */
    readonly texel : number;
    /** How a light lands on the map: `Blend.ADD` (lights add up), or `Blend.NORMAL` (each laid over those before it). */
    readonly lightBlend : Blend;
    /** The most lights drawn: those past it are left out. */
    readonly mostLights : number;
    /** Whether a light with no fan (nothing worked out for it) is drawn whole, its pool unclipped, or left out as `HdrLighting` leaves it. */
    readonly drawsUnfannedWhole : boolean;
}

/** The frame's size, read at each `light`: in the units its world space maps the world into (the canvas's pixels the camera's matrix aims at). */
export interface LightMapView {
    readonly width : number;
    readonly height : number;
}

/** The pictures a game lays lights' pools with, in place of a fade drawn from the light's colour. */
export interface LightPools {
    /**
     * The picture the light whose floats start at `at` in `f32` (`LightAt`) is laid with over the box its radius spans about
     * its middle (its own colour, fading to nothing at its edge), or null for the fade drawn from its colour.
     */
    poolOf(f32 : Float32Array, at : number) : Picture | null;
}

/** A game's own drawing in the light map, in world units, said while the map is drawn into. */
export interface LightMapLayers {
    /** Said after the map is cleared to the darkness, before the first light: a game's own shading of the dark. */
    underLights(list : DrawList, frame : LightFrame) : void;
    /** Said after the last light: lights of a game's own (halos, beams). */
    overLights(list : DrawList, frame : LightFrame) : void;
}

/** The executor's own look: sprites drawn as they are, the light map shading them afterwards. */
const OWN_LOOK = 0;
const OWN_LOOKS : LightingLooks = { litLook: OWN_LOOK, inSightLook: OWN_LOOK };
/** The map grows this many of its pixels at a time, so it isn't made again for every small change in the frame's size. */
const GROW_STEP = 32;
/** A pixel more than the view needs, so the map's smoothing never reaches past its edge. */
const EDGE_PIXELS = 1;
const VERTICES_PER_TRIANGLE = 3;
/** The fewest fan vertices an outline can be read from: three triangles, three points. */
const FEWEST_FAN_VERTICES = 9;
const BRIGHTEST = 255;
const FADED = 0;

/** A channel (0 to 1) as a byte. */
function byteOf(channel : number) : number {
    return Math.round(Math.min(Math.max(channel, 0), 1) * BRIGHTEST);
}

/** A colour from three floats at `at` in `f32` (red, green and blue, 0 to 1 each), and an alpha. */
function colourAt(f32 : Float32Array, at : number, alpha : number) : Colour {
    return channels(byteOf(f32[at]), byteOf(f32[at + 1]), byteOf(f32[at + 2]), alpha);
}

/** See the top of this file. */
export class LightMap implements Lighting {
    /** Its looks: the executor's own, as the light map shades what's drawn under it. */
    readonly ids : LightingLooks = OWN_LOOKS;
    /** The pictures of the lights' pools, or null for fades drawn from their colours. */
    pools : LightPools | null = null;
    /** A game's own drawing in the map, under and over the lights, or null. */
    layers : LightMapLayers | null = null;

    readonly #options : LightMapOptions;
    readonly #view : LightMapView;
    readonly #map : DrawTarget;
    /** A light's outline, read from its fan (and closed back to its first point for a fan drawn from its colour). */
    readonly #outline : number[] = [];
    #isLit = false;
    /** The part of the world the map covers this frame, and how many of its pixels that takes. */
    #left = 0;
    #top = 0;
    #width = 0;
    #height = 0;

    /** `options` are its taste; `view` the frame's size, read each frame. */
    constructor(options : LightMapOptions, view : LightMapView) {
        this.#options = options;
        this.#view = view;
        this.#map = new DrawTarget(GROW_STEP, GROW_STEP, options.darkness);
    }

    /** The light map itself (for tests and dev pages). */
    get map() : DrawTarget {
        return this.#map;
    }

    /** Draws with the executor's own pipelines: nothing to add. */
    install(_executor : GpuExecutor) {}

    /**
     * Draws the frame's light map: first in the frame, outside any push and target, after the world's space is begun.
     * `isLit` false draws nothing (and the composite after it nothing either). The frame is read now.
     */
    light(list : DrawList, frame : LightFrame, isLit : boolean) {
        this.#isLit = isLit;
        if (!isLit) return;
        const texel = this.#options.texel, zoom = frame.zoom, view = this.#view;
        const viewLeft = Math.trunc(frame.viewLeft), viewTop = Math.trunc(frame.viewTop);
        this.#left = Math.floor(viewLeft / texel) * texel;
        this.#top = Math.floor(viewTop / texel) * texel;
        this.#width = Math.ceil((viewLeft + view.width / zoom - this.#left) / texel) + EDGE_PIXELS;
        this.#height = Math.ceil((viewTop + view.height / zoom - this.#top) / texel) + EDGE_PIXELS;
        const map = this.#fitMap(this.#width, this.#height);
        list.target(map);
        list.push(1 / texel, 0, 0, 1 / texel, -this.#left / texel, -this.#top / texel);
        this.layers?.underLights(list, frame);
        const count = Math.min(frame.lightCount, this.#options.mostLights);
        for (let i = 0; i < count; i++) this.#drawLight(list, frame, i);
        this.layers?.overLights(list, frame);
        list.pop();
        list.endTarget();
    }

    /** Multiplies the light map into what's drawn since `light`, then adds the glows: in the world's space, after the sprites it shades. */
    composite(list : DrawList, frame : LightFrame) {
        if (!this.#isLit) return;
        const map = this.#map, texel = this.#options.texel;
        list.sprite(map, this.#left, this.#top, this.#width * texel, this.#height * texel)
            .crop(0, 0, this.#width / map.width, this.#height / map.height).blend(Blend.MULTIPLY);
        if (!frame.hasGlow) return;
        const count = Math.min(frame.lightCount, this.#options.mostLights);
        for (let i = 0; i < count; i++) this.#drawGlow(list, frame, i);
    }

    /** The map, big enough for this many of its pixels (only ever bigger). */
    #fitMap(width : number, height : number) : DrawTarget {
        const map = this.#map;
        if (width > map.width || height > map.height) {
            map.resize(Math.max(map.width, Math.ceil(width / GROW_STEP) * GROW_STEP), Math.max(map.height, Math.ceil(height / GROW_STEP) * GROW_STEP));
        }
        return map;
    }

    /** Light i's pool, clipped to its fan. */
    #drawLight(list : DrawList, frame : LightFrame, i : number) {
        const f32 = frame.f32, at = frame.lightOffset + i * LIGHT_FLOATS;
        const radius = f32[at + LightAt.RADIUS], intensity = f32[at + LightAt.INTENSITY];
        if (radius <= 0 || intensity <= 0) return;
        const alpha = Math.min(intensity, 1), blend = this.#options.lightBlend;
        const x = f32[at + LightAt.CENTRE_X], y = f32[at + LightAt.CENTRE_Y];
        const pool = this.pools === null ? null : this.pools.poolOf(f32, at);
        if (!this.#readOutline(frame, i)) {
            if (!this.#options.drawsUnfannedWhole) return;
            if (pool !== null) list.sprite(pool, x - radius, y - radius, radius * 2, radius * 2).alpha(alpha).blend(blend);
            else list.glow(x, y, radius, colourAt(f32, at + LightAt.RED, 1), colourAt(f32, at + LightAt.RED, FADED)).alpha(alpha).blend(blend);
            return;
        }
        const outline = this.#outline, middleX = this.#fanMiddle(frame, i, 0), middleY = this.#fanMiddle(frame, i, 1);
        if (pool !== null) {
            list.fanOf(pool, middleX, middleY, outline, x - radius, y - radius, radius * 2, radius * 2).alpha(alpha).blend(blend);
            return;
        }
        this.#closeOutline();
        list.fan(middleX, middleY, radius, outline, colourAt(f32, at + LightAt.RED, 1), colourAt(f32, at + LightAt.RED, FADED)).alpha(alpha).blend(blend);
    }

    /** Light i's glow, added over the frame: its fan in its glow colour, fading to nothing at its radius. */
    #drawGlow(list : DrawList, frame : LightFrame, i : number) {
        const f32 = frame.f32, at = frame.lightOffset + i * LIGHT_FLOATS;
        const amount = f32[at + LightAt.INTENSITY] * f32[at + LightAt.GLOW], radius = f32[at + LightAt.RADIUS];
        if (amount <= 0 || radius <= 0 || !this.#readOutline(frame, i)) return;
        this.#closeOutline();
        const glow = at + LightAt.GLOW_RED;
        list.fan(this.#fanMiddle(frame, i, 0), this.#fanMiddle(frame, i, 1), radius, this.#outline, colourAt(f32, glow, 1), colourAt(f32, glow, FADED))
            .alpha(Math.min(amount, 1)).blend(Blend.ADD);
    }

    /**
     * Reads light i's outline from its fan into `#outline`: each triangle is the fan's middle, a point of the outline and the
     * next, so the outline is every triangle's second vertex. False if it has too few triangles to have one.
     */
    #readOutline(frame : LightFrame, i : number) : boolean {
        const vertices = frame.u32[frame.fanCountOffset + i];
        const outline = this.#outline;
        outline.length = 0;
        if (vertices < FEWEST_FAN_VERTICES) return false;
        const f32 = frame.f32, first = frame.fanOffset + frame.u32[frame.fanFirstOffset + i] * VERTEX_FLOATS;
        for (let t = 0; t < vertices; t += VERTICES_PER_TRIANGLE) {
            const at = first + (t + 1) * VERTEX_FLOATS;
            outline.push(f32[at], f32[at + 1]);
        }
        return true;
    }

    /** Closes `#outline` back to its first point, as a fan drawn from a colour leaves its last point to its middle. */
    #closeOutline() {
        const outline = this.#outline;
        outline.push(outline[0], outline[1]);
    }

    /** Light i's fan's middle (every triangle's first vertex): its x (`axis` 0) or y (1). */
    #fanMiddle(frame : LightFrame, i : number, axis : number) : number {
        return frame.f32[frame.fanOffset + frame.u32[frame.fanFirstOffset + i] * VERTEX_FLOATS + axis];
    }
}
