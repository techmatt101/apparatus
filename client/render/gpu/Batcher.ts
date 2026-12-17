import { stoodLeft, stoodTop, standUpright } from '../standing';
import type { Texture } from '../Texture';
import { Blend } from '../draw/Blend';
import { DataPicture } from '../draw/DataPicture';
import type { DrawList, Picture } from '../draw/DrawList';
import { At, BackdropAt, ClipAt, CustomAt, FanAt, FillAt, MatrixAt, Op, RibbonAt, ShapeAt, SideAt, SpriteAt, StoodAt, StripAt } from '../draw/DrawRecord';
import type { CustomPayload } from '../draw/CustomPayload';
import type { DrawTarget } from '../draw/DrawTarget';
import { Effect } from '../draw/Effect';
import { Shape } from '../draw/Shape';
import { colourAlpha, colourBlue, colourGreen, colourRed } from '../draw/colour';
import { Affine } from './Affine';

/*
 * Turns a draw list into what the GPU draws: instance data for the quad pipeline (one instance a
 * sprite, shape, fill or backdrop), vertices for the mesh pipeline (fans and pictures cut by a line or
 * an outline, as triangles), smaller vertices for the line pipeline (ribbons and strips, as triangles),
 * and the passes and batches to draw them in. Plain data, so it's tested with no GPU.
 *
 * - Order is never changed: paint order is the only depth.
 * - A batch breaks only where the pipeline (quad, mesh, backdrop), the blend, the texture bound
 *   (a sprite in an atlas page, one with a texture of its own, a target) or the mask bound (a sprite
 *   greyed by a mask) changes, or the box it's kept within (a picture drawn on one side of a line);
 *   a shape, or a sprite with no mask, draws with whatever is bound in the other, so it never breaks one.
 * - A pass is where the pixels go: the frame (on the canvas, or on an offscreen texture when a
 *   backdrop comes later and must read it back), or a target. A target begun breaks the frame's pass,
 *   and the frame's goes on after it.
 * - Every matrix is worked out here: the list's space (the camera, the pixel ratio), what's pushed,
 *   the command's own moves (a sprite's turn, `standUpright`'s), then the pass's pixels to clip space,
 *   so the shader gets one final 2×3 matrix from the command's own units to clip space. A shape's
 *   units start at its own middle or corner (its first point), so the numbers the shader works with
 *   stay small wherever it is in the house.
 */

/** Which pipeline draws a batch. */
export enum Pipeline {
    /** One quad an instance: sprites, shapes, fills. */
    QUAD,
    /** Triangles from vertices: fans, fans of a picture, torn halves and pictures on one side of a line. */
    MESH,
    /** One full-screen triangle reading the frame so far through an effect. */
    BACKDROP,
    /** Triangles from line vertices (`LineAt`), smaller than a mesh vertex: ribbons and strips. */
    LINE,
}

/** What the quad shader draws for an instance: a shape (its `Shape`, as it is), or these. */
export enum QuadKind {
    SPRITE = 16,
    /** The frame so far, drained to grey (`Effect.GREY`). */
    BACKDROP_GREY = 32,
    /** The frame so far, kept for its halves, and filled with a colour meanwhile (`Effect.TEAR`). */
    BACKDROP_TEAR = 33,
    /** The frame so far with a copy of itself over it, moved and faded (`Effect.DOUBLE`). */
    BACKDROP_DOUBLE = 34,
}

/**
 * Where an instance keeps what (32 floats). The quad's corners are `BOX` in the command's own units,
 * taken to clip space by the matrix; what the rest mean is the instance's kind's:
 *
 * | Kind | Q0 | Q1 | C0 | C1 | C2 |
 * |---|---|---|---|---|---|
 * | SPRITE | its part of the texture (u0, v0, u1, v1) | grey, 1 if added, alpha, 1 if greyed by its mask | tint (straight) | its part of the mask (u0, v0, u1, v1) | 1 if its picture is straight (a data picture); the cosine and sine of its turn on the frame; 1 if it has a companion plane |
 * | DISC | radius, fades, outline width | | fill | fade's rim | outline |
 * | ELLIPSE (turned by the matrix) | radius x, radius y, outline width | its outline's dash, gap, dash offset | fill | | outline |
 * | RING | radius, width, dash, gap | dash offset | line | | |
 * | ARC | radius, width, start angle, sweep (radians) | | line | | |
 * | WEDGE (turned by the matrix to point along x) | radius, half angle, fades | | fill | fade's rim | |
 * | BAR | width, height, corner radius, share | outline width | fill | back | outline |
 * | CAPSULE | to x, to y, width | | line | | |
 * | GLOW | radius, stop 0, stop 1 (-1 none), stop 2 | | each stop's | | |
 * | RECT | width, height, outline width | | fill | | outline |
 * | BACKDROP_GREY | how grey (by its alpha) | | tint | | |
 * | BACKDROP_TEAR | | | the gap's colour | | |
 * | BACKDROP_DOUBLE | the copy's move x, y (whole pixels), its alpha | | | | |
 *
 * A shape's colours are straight, its alpha multiplied in. A backdrop's box is in the pass's pixels: the frame is left as it
 * was outside it.
 */
export enum InstanceAt {
    /** a, b, c, d of the matrix to clip space. */
    MATRIX = 0,
    /** e, f of the matrix, then the kind (`Shape` or `QuadKind`) and the atlas layer. */
    MOVE = 4,
    KIND = 6,
    LAYER = 7,
    /** The quad's corners in the command's units: left, top, right, bottom. */
    BOX = 8,
    Q0 = 12,
    Q1 = 16,
    C0 = 20,
    C1 = 24,
    C2 = 28,
}

/** Floats an instance takes. */
export const INSTANCE_FLOATS = 32;

/**
 * Where a mesh vertex keeps what (16 floats): its place in clip space; a point it carries to the
 * fragment (a fan's: from its middle, in its units; a ribbon's or a strip's: from the line, in its
 * units); the fan's reach (above 0) or the ribbon's half width (below 0: a strip's, between its edges,
 * which varies along it, so it's interpolated); its colours at the middle and at the reach (one colour
 * for a ribbon or strip), straight. A fan of a picture, or a picture on one side of a line, has a reach
 * of 0: for its point, how much of the picture shows (1, fading to 0 across the fringe outside its
 * outline or line); its point in the picture (`UV`) and the picture's atlas layer; for its colours, 1 if
 * its picture is straight (a data picture) and its alpha, then its part of the texture (u0, v0, u1, v1),
 * which `UV` is kept within.
 */
export enum VertexAt { CLIP = 0, POINT = 2, REACH = 4, UV = 5, LAYER = 7, INNER = 8, OUTER = 12 }

/** Floats a mesh vertex takes. */
export const VERTEX_FLOATS = 16;

/**
 * Where a line vertex (a ribbon's or a strip's, 6 words, 24 bytes against a mesh vertex's 64) keeps what: its place in clip space;
 * the point it carries to the fragment, from the line, in its units; its half width, below 0 (a strip's interpolated along it); and
 * its colour, straight with its alpha in, as four bytes (red, green, blue, alpha: `unorm8x4`) in the last word.
 */
export enum LineAt { CLIP = 0, POINT = 2, REACH = 4, COLOUR = 5 }

/** Words (four bytes each) a line vertex takes. */
export const LINE_FLOATS = 6;

/** Where a picture sits in the textures the GPU binds: a texture (the binding: an atlas, a texture of its own, a target), its layer, its part. */
export class PictureSpot {
    binding : object | null = null;
    /** Whether a companion plane (`Texture.plane`) was copied in with it, at the same place in its binding's planes. */
    hasPlane = false;
    layer = 0;
    u0 = 0;
    v0 = 0;
    u1 = 1;
    v1 = 1;
}

/** Finds where a picture is on the GPU, copying it there first if it must. */
export interface PictureFinder {
    /** Where a picture is; false for one not ready to draw (a sprite whose picture hasn't come), which is left out. */
    find(picture : Picture, spot : PictureSpot) : boolean;
    /** The binding for a mask (a texture of its own), copied there first if it's new or has changed. */
    findMask(mask : DataPicture) : object;
}

/** The frame drawn so far, read by a backdrop: the binding for its pass. */
export class FrameSource {
    constructor(readonly index : number) {}
}

/** One draw call: `count` instances (or vertices) from `first`, by one pipeline, blend and texture. */
export class Batch {
    pipeline : Pipeline = Pipeline.QUAD;
    blend : Blend = Blend.NORMAL;
    /** The texture bound (an atlas, a texture of its own, a target, the frame so far), or null for any. */
    binding : object | null = null;
    /** The mask bound (a data picture's texture), or null for any. */
    mask : object | null = null;
    /** Which look draws it (a sprite's `look`): 0 the executor's own pipelines, or one a module added. */
    look = 0;
    /** Kept within a box of the pass's whole pixels (left, top, right, bottom: `scissor`), or not. */
    scissored = false;
    readonly scissor = new Int32Array(4);
    first = 0;
    count = 0;
}

/**
 * One render pass: where its pixels go, whether it's cleared first, and its batches. Or a custom step (`custom` not null): no
 * batches, played by the module the executor was extended with for its kind, with the frame so far as `frame` says.
 */
export class Pass {
    /** A target drawn into, or null for the frame. */
    target : DrawTarget | null = null;
    /** A custom step's payload, or null for a pass of batches. */
    custom : CustomPayload | null = null;
    /** A custom step's kind. */
    customKind = 0;
    /** A custom step's space where it was said: the matrix from its units to the canvas's pixels (a, b, c, d, e, f). */
    readonly space = new Float64Array(6);
    /** Which of the frame's colour textures (with no target): 0 up to the number of backdrops, the last the canvas. */
    frame = 0;
    /** Cleared to this colour (straight) first, or kept as it was. */
    clears = false;
    readonly clear = new Float64Array(4);
    width = 0;
    height = 0;
    firstBatch = 0;
    batchCount = 0;
}

/** A fan of a picture's box, and how its picture is drawn (see Batcher.#fanOf). */
class FanLook {
    left = 0;
    top = 0;
    width = 1;
    height = 1;
    straight = 0;
    alpha = 1;
}

/** Beyond any frame, in pixels: a backdrop's box with none given. */
const WHOLE_FRAME = 1e7;
/** A shape's padding beyond its edge, in pixels, room for its edge's antialiasing. */
const EDGE_PIXELS = 1.5;
const FULL_TURN = Math.PI * 2;
/** A ribbon's round joins and ends: at least and at most this many triangles a circle. */
const MIN_ROUND = 8;
const MAX_ROUND = 32;

/** An array grown to at least `size`, doubling, keeping what's in it. */
function grown<T extends Float32Array | Float64Array | Int32Array>(array : T, size : number, make : (length : number) => T) : T {
    if (size <= array.length) return array;
    let length = array.length;
    while (length < size) length *= 2;
    const bigger = make(length);
    bigger.set(array);
    return bigger;
}

/** See the top of this file. Reused from frame to frame: `build` empties it first. */
export class Batcher {
    instances = new Float32Array(INSTANCE_FLOATS * 256);
    instanceCount = 0;
    vertices = new Float32Array(VERTEX_FLOATS * 256);
    vertexCount = 0;
    /** The line vertices (`LineAt`): floats, but for each one's colour, four bytes written through `#lineBytes`. */
    lines = new Float32Array(LINE_FLOATS * 1024);
    lineCount = 0;
    #lineBytes = new Uint8Array(this.lines.buffer);
    /** The colour of the line being made, as its vertices carry it (`#lineColour`). */
    readonly #lineColour = new Uint8Array(4);
    readonly passes : Pass[] = [];
    passCount = 0;
    readonly batches : Batch[] = [];
    batchCount = 0;
    /** How many colour textures the frame takes: one more than its backdrops; the last is the canvas. */
    frameTextures = 1;

    readonly #spot = new PictureSpot();
    /** A ribbon's joins' mitres on their inner sides, and which side each is on (see #mitres). */
    #mitre = new Float64Array(64);
    #mitreSide = new Int32Array(32);
    /** The fan of a picture being made: the box its picture is laid over, whether the picture is straight, its alpha. */
    readonly #fanLook = new FanLook();
    /** The box the next item's batch is kept within (whole pixels of the pass: left, top, right, bottom), if `#scissored`. */
    readonly #scissor = new Int32Array(4);
    #scissored = false;
    /** The clip (`DrawList.clipTo`), in the frame's pixels, while there is one. */
    #clipped = false;
    readonly #clipBox = new Float64Array(4);
    /** A picture on one side of a line's own box, in the pass's pixels, for the moment it asks for its batch. */
    #ownBoxed = false;
    readonly #ownBox = new Float64Array(4);
    /** The frame the last tear kept (null once another backdrop has come after it, or none has), and its box in the pass's pixels. */
    #kept : FrameSource | null = null;
    readonly #keptBox = new Float64Array(4);
    /** A strip's two edges' middles, half widths and the ways out to its first edge, at the two ends of a stretch. */
    readonly #stripEnds = new Float64Array(12);
    readonly #frameSources : FrameSource[] = [];
    /** The space's matrix (its units to the canvas's pixels) and the pass's pixels to clip space. */
    readonly #space = new Affine();
    readonly #clip = new Affine();
    /** Space and pushes, to pixels; then that and the command's own moves; then all of it to clip space. */
    readonly #pixels = new Affine();
    readonly #own = new Affine();
    readonly #final = new Affine();
    #width = 0;
    #height = 0;
    #frame = 0;
    #inTarget = false;
    /** Pictures left out of the last frame built because they weren't ready to draw. */
    skipped = 0;

    /** Builds the frame's instances, vertices, passes and batches from the list, for a canvas `width` by `height` pixels. */
    build(list : DrawList, width : number, height : number, finder : PictureFinder) {
        this.instanceCount = 0;
        this.skipped = 0;
        this.vertexCount = 0;
        this.lineCount = 0;
        this.passCount = 0;
        this.batchCount = 0;
        this.#width = width;
        this.#height = height;
        this.#space.set(1, 0, 0, 1, 0, 0);
        this.#inTarget = false;
        this.#kept = null;
        this.#scissored = false;
        this.#clipped = false;
        this.#ownBoxed = false;
        let backdrops = 0;
        for (let i = 0; i < list.count; i++) if (list.op(i) === Op.BACKDROP) backdrops++;
        this.frameTextures = backdrops + 1;
        this.#frame = 0;
        this.#beginPass(null, 0, true, 0, 0, 0, 1);
        for (let i = 0; i < list.count; i++) this.#command(list, i, finder);
    }

    /** A frame's pass, or a target's, cleared to this colour or not. */
    #beginPass(target : DrawTarget | null, frame : number, clears : boolean, red : number, green : number, blue : number, alpha : number) {
        const last = this.passCount > 0 ? this.passes[this.passCount - 1] : null;
        // A pass with nothing drawn in it and not cleared is no pass at all: reuse it.
        const pass = last !== null && last.batchCount === 0 && !last.clears && last.custom === null ? last : this.#nextPass();
        pass.target = target;
        pass.custom = null;
        pass.frame = frame;
        pass.clears = clears;
        pass.clear[0] = red;
        pass.clear[1] = green;
        pass.clear[2] = blue;
        pass.clear[3] = alpha;
        pass.width = target === null ? this.#width : target.width;
        pass.height = target === null ? this.#height : target.height;
        pass.firstBatch = this.batchCount;
        pass.batchCount = 0;
        this.#clip.set(2 / pass.width, 0, 0, -2 / pass.height, -1, 1);
    }

    #nextPass() : Pass {
        if (this.passCount === this.passes.length) this.passes.push(new Pass());
        return this.passes[this.passCount++];
    }

    /** Whether a batch is kept within the box the next item is (`#scissored`, `#scissor`), or neither is kept within any. */
    #sameScissor(batch : Batch) : boolean {
        if (batch.scissored !== this.#scissored) return false;
        if (!batch.scissored) return true;
        for (let k = 0; k < 4; k++) if (batch.scissor[k] !== this.#scissor[k]) return false;
        return true;
    }

    /**
     * The batch an item of this pipeline, blend, texture and mask (null: any) joins: the last one if it can, or a new one, kept
     * within the clip and its own box (a picture on one side of a line's), where it has either. A backdrop writes the whole of its
     * pass (it keeps to a box of its own), and a target's pass is the target's own: neither is kept within anything.
     */
    #batch(pipeline : Pipeline, blend : Blend, binding : object | null, first : number, mask : object | null = null, look = 0) : Batch {
        const pass = this.passes[this.passCount - 1];
        this.#scissorFor(pipeline !== Pipeline.BACKDROP && !this.#inTarget, pass);
        if (pass.batchCount > 0) {
            const last = this.batches[this.batchCount - 1];
            if (last.pipeline === pipeline && last.blend === blend && last.look === look && (binding === null || last.binding === null || last.binding === binding)
                && (mask === null || last.mask === null || last.mask === mask) && this.#sameScissor(last)) {
                if (last.binding === null) last.binding = binding;
                if (last.mask === null) last.mask = mask;
                return last;
            }
        }
        if (this.batchCount === this.batches.length) this.batches.push(new Batch());
        const batch = this.batches[this.batchCount++];
        batch.pipeline = pipeline;
        batch.blend = blend;
        batch.binding = binding;
        batch.mask = mask;
        batch.look = look;
        batch.scissored = this.#scissored;
        batch.scissor.set(this.#scissor);
        batch.first = first;
        batch.count = 0;
        pass.batchCount++;
        return batch;
    }

    #command(list : DrawList, i : number, finder : PictureFinder) {
        const op = list.op(i);
        switch (op) {
            case Op.SPACE:
                this.#space.set(list.number(i, MatrixAt.A), list.number(i, MatrixAt.B), list.number(i, MatrixAt.C),
                    list.number(i, MatrixAt.D), list.number(i, MatrixAt.E), list.number(i, MatrixAt.F));
                return;
            case Op.PUSH:
            case Op.POP:
                // Already composed by the list into each command's matrix.
                return;
            case Op.SPRITE:
                this.#sprite(list, i, finder);
                return;
            case Op.STOOD:
                this.#stood(list, i, finder);
                return;
            case Op.SHAPE:
                this.#shape(list, i);
                return;
            case Op.FAN:
                if (list.number(i, At.SIDE) >= 0) this.#fanOf(list, i, finder);
                else this.#fan(list, i);
                return;
            case Op.RIBBON:
                this.#ribbon(list, i);
                return;
            case Op.FILL:
                this.#fill(list, i);
                return;
            case Op.TARGET: {
                const target = list.side(i) as DrawTarget;
                this.#inTarget = true;
                const clear = target.clear;
                this.#beginPass(target, 0, true, colourRed(clear) / 255, colourGreen(clear) / 255, colourBlue(clear) / 255, colourAlpha(clear));
                return;
            }
            case Op.END_TARGET:
                this.#inTarget = false;
                this.#beginPass(null, this.#frame, false, 0, 0, 0, 0);
                return;
            case Op.BACKDROP:
                this.#backdrop(list, i);
                return;
            case Op.STRIP:
                this.#strip(list, i);
                return;
            case Op.SIDE:
                this.#side(list, i, finder);
                return;
            case Op.CLIP:
                this.#beginClip(list, i);
                return;
            case Op.UNCLIP:
                this.#clipped = false;
                return;
            case Op.CUSTOM:
                this.#custom(list, i);
                return;
        }
    }

    /**
     * A custom step: the frame's pass so far ends, the step is a pass of its own, and the frame's goes on after it. A frame's pass
     * that has drawn nothing yet gives its clearing to the pass after the step, so a step said first (lights drawn into targets of
     * its own before anything is on the frame) comes before the frame is cleared, and costs no pass of its own.
     */
    #custom(list : DrawList, i : number) {
        const last = this.passes[this.passCount - 1];
        const isEmpty = last.batchCount === 0 && last.custom === null && last.target === null;
        const clears = isEmpty && last.clears;
        const red = last.clear[0], green = last.clear[1], blue = last.clear[2], alpha = last.clear[3];
        const pass = isEmpty ? last : this.#nextPass();
        pass.target = null;
        pass.custom = list.payload(i);
        pass.customKind = list.number(i, CustomAt.KIND);
        pass.frame = this.#frame;
        pass.clears = false;
        pass.width = this.#width;
        pass.height = this.#height;
        pass.firstBatch = this.batchCount;
        pass.batchCount = 0;
        const space = this.#space;
        pass.space[0] = space.a;
        pass.space[1] = space.b;
        pass.space[2] = space.c;
        pass.space[3] = space.d;
        pass.space[4] = space.e;
        pass.space[5] = space.f;
        this.#beginPass(null, this.#frame, clears, red, green, blue, alpha);
    }

    /** The space and the command's pushes, to pixels (a target's own pixels inside one), into #pixels. */
    #pixelsFor(list : DrawList, i : number) : Affine {
        const pixels = this.#pixels;
        if (this.#inTarget) pixels.set(1, 0, 0, 1, 0, 0);
        else pixels.copy(this.#space);
        const matrix = list.number(i, At.MATRIX);
        if (matrix > 0) pixels.transformBy(list.matrices, matrix * 6);
        return pixels;
    }

    /** A fresh instance's offset, the array grown for it. */
    #instance() : number {
        this.instances = grown(this.instances, (this.instanceCount + 1) * INSTANCE_FLOATS, (length) => new Float32Array(length));
        const at = this.instanceCount++ * INSTANCE_FLOATS;
        this.instances.fill(0, at, at + INSTANCE_FLOATS);
        return at;
    }

    /** Writes the matrix (the pass's clip space times `own`), the kind and the box. */
    #place(at : number, own : Affine, kind : number, left : number, top : number, right : number, bottom : number) {
        const out = this.instances;
        const final = this.#final.copy(this.#clip).times(own);
        out[at + InstanceAt.MATRIX] = final.a;
        out[at + InstanceAt.MATRIX + 1] = final.b;
        out[at + InstanceAt.MATRIX + 2] = final.c;
        out[at + InstanceAt.MATRIX + 3] = final.d;
        out[at + InstanceAt.MOVE] = final.e;
        out[at + InstanceAt.MOVE + 1] = final.f;
        out[at + InstanceAt.KIND] = kind;
        out[at + InstanceAt.BOX] = left;
        out[at + InstanceAt.BOX + 1] = top;
        out[at + InstanceAt.BOX + 2] = right;
        out[at + InstanceAt.BOX + 3] = bottom;
    }

    /** Copies a colour kept in the list (four floats from `field`) into the instance at `to`, its alpha times `alpha`. */
    #colour(list : DrawList, i : number, field : number, at : number, to : number, alpha : number) {
        const out = this.instances;
        out[at + to] = list.number(i, field);
        out[at + to + 1] = list.number(i, field + 1);
        out[at + to + 2] = list.number(i, field + 2);
        out[at + to + 3] = list.number(i, field + 3) * alpha;
    }

    /** A picture's spot into the instance: its layer and its part (all of it, or the share cropped). */
    #picture(at : number, spot : PictureSpot, cropX : number, cropY : number, cropWidth : number, cropHeight : number) {
        const out = this.instances;
        out[at + InstanceAt.LAYER] = spot.layer;
        const across = spot.u1 - spot.u0, down = spot.v1 - spot.v0;
        out[at + InstanceAt.Q0] = spot.u0 + cropX * across;
        out[at + InstanceAt.Q0 + 1] = spot.v0 + cropY * down;
        out[at + InstanceAt.Q0 + 2] = spot.u0 + (cropX + cropWidth) * across;
        out[at + InstanceAt.Q0 + 3] = spot.v0 + (cropY + cropHeight) * down;
    }

    #spriteLook(list : DrawList, i : number, at : number, tint : number, grey : number) {
        const out = this.instances;
        const blend : Blend = list.number(i, At.BLEND);
        out[at + InstanceAt.Q1] = list.number(i, grey);
        out[at + InstanceAt.Q1 + 1] = blend === Blend.ADD ? 1 : 0;
        out[at + InstanceAt.Q1 + 2] = list.number(i, At.ALPHA);
        this.#colour(list, i, tint, at, InstanceAt.C0, 1);
    }

    #sprite(list : DrawList, i : number, finder : PictureFinder) {
        const spot = this.#spot;
        if (!finder.find(list.side(i) as Picture, spot)) {
            this.skipped++;
            return;
        }
        const width = list.number(i, SpriteAt.WIDTH), height = list.number(i, SpriteAt.HEIGHT);
        const turn = list.number(i, SpriteAt.TURN), scaleX = list.number(i, SpriteAt.SCALE_X), scaleY = list.number(i, SpriteAt.SCALE_Y);
        // As the canvas draws it: where asked, or turned and scaled about its box's middle.
        const own = this.#own.copy(this.#pixelsFor(list, i));
        own.translate(list.number(i, SpriteAt.X) + width / 2, list.number(i, SpriteAt.Y) + height / 2);
        if (turn !== 0) own.rotate(turn);
        if (scaleX !== 1 || scaleY !== 1) own.scale(scaleX, scaleY);
        const blend : Blend = list.number(i, At.BLEND);
        const mask = list.mask(i);
        const batch = this.#batch(Pipeline.QUAD, blend, spot.binding, this.instanceCount, mask === null ? null : finder.findMask(mask), list.number(i, SpriteAt.LOOK));
        const at = this.#instance();
        batch.count++;
        this.#place(at, own, QuadKind.SPRITE, -width / 2, -height / 2, width / 2, height / 2);
        this.instances[at + InstanceAt.C2 + 3] = spot.hasPlane ? 1 : 0;
        // Which way it's turned on the frame, all told (a look that turns what it reads with it: a normal map's normals).
        const across = Math.hypot(own.a, own.b);
        if (across > 0) {
            this.instances[at + InstanceAt.C2 + 1] = own.a / across;
            this.instances[at + InstanceAt.C2 + 2] = own.b / across;
        }
        const cropWidth = list.number(i, SpriteAt.CROP_WIDTH);
        if (cropWidth < 0) this.#picture(at, spot, 0, 0, 1, 1);
        else this.#picture(at, spot, list.number(i, SpriteAt.CROP_X), list.number(i, SpriteAt.CROP_Y), cropWidth, list.number(i, SpriteAt.CROP_HEIGHT));
        this.#spriteLook(list, i, at, SpriteAt.TINT_RED, SpriteAt.GREY);
        if (list.side(i) instanceof DataPicture) this.instances[at + InstanceAt.C2] = 1;
        if (mask !== null) {
            const out = this.instances, maskX = list.number(i, SpriteAt.MASK_X), maskY = list.number(i, SpriteAt.MASK_Y);
            out[at + InstanceAt.Q1 + 3] = 1;
            out[at + InstanceAt.C1] = maskX;
            out[at + InstanceAt.C1 + 1] = maskY;
            out[at + InstanceAt.C1 + 2] = maskX + list.number(i, SpriteAt.MASK_WIDTH);
            out[at + InstanceAt.C1 + 3] = maskY + list.number(i, SpriteAt.MASK_HEIGHT);
        }
    }

    #stood(list : DrawList, i : number, finder : PictureFinder) {
        const texture = list.side(i) as Texture;
        const spot = this.#spot;
        if (!finder.find(texture, spot)) {
            this.skipped++;
            return;
        }
        const own = this.#own.copy(this.#pixelsFor(list, i));
        standUpright(own, list.number(i, StoodAt.X), list.number(i, StoodAt.FOOT_LINE), list.number(i, StoodAt.ANGLE),
            list.number(i, StoodAt.PIVOT), list.number(i, StoodAt.SCALE_X), list.number(i, StoodAt.SCALE_Y));
        const blend : Blend = list.number(i, At.BLEND);
        const batch = this.#batch(Pipeline.QUAD, blend, spot.binding, this.instanceCount);
        const at = this.#instance();
        batch.count++;
        const left = stoodLeft(texture), top = stoodTop(texture);
        this.#place(at, own, QuadKind.SPRITE, left, top, left + texture.width, top + texture.height);
        this.#picture(at, spot, 0, 0, 1, 1);
        this.#spriteLook(list, i, at, StoodAt.TINT_RED, StoodAt.GREY);
    }

    #shape(list : DrawList, i : number) {
        const kind : Shape = list.number(i, ShapeAt.KIND);
        const x = list.number(i, ShapeAt.P0), y = list.number(i, ShapeAt.P1), p2 = list.number(i, ShapeAt.P2);
        const p3 = list.number(i, ShapeAt.P3), p4 = list.number(i, ShapeAt.P4), p5 = list.number(i, ShapeAt.P5);
        const alpha = list.number(i, At.ALPHA);
        const own = this.#own.copy(this.#pixelsFor(list, i));
        own.translate(x, y);
        if (kind === Shape.ELLIPSE && p4 !== 0) own.rotate(p4);
        if (kind === Shape.WEDGE && p3 !== 0) own.rotate(p3);
        if (kind === Shape.RECT && p4 !== 0) {
            // Turned about its middle, as a sprite is.
            own.translate(p2 / 2, p3 / 2);
            own.rotate(p4);
            own.translate(-p2 / 2, -p3 / 2);
        }
        // A pixel in the shape's units, and room round its edge for antialiasing.
        const pixel = 1 / Math.sqrt(Math.abs(own.determinant) || 1);
        const outline = kind === Shape.DISC || kind === Shape.ELLIPSE || kind === Shape.BAR || kind === Shape.RECT ? list.number(i, ShapeAt.OUTLINE_WIDTH) : 0;
        const pad = outline / 2 + EDGE_PIXELS * pixel;
        const batch = this.#batch(Pipeline.QUAD, list.number(i, At.BLEND), null, this.instanceCount);
        const at = this.#instance();
        batch.count++;
        const out = this.instances;
        const q0 = at + InstanceAt.Q0, q1 = at + InstanceAt.Q1;
        this.#colour(list, i, ShapeAt.COLOUR_0, at, InstanceAt.C0, alpha);
        switch (kind) {
            case Shape.DISC:
            case Shape.WEDGE: {
                const fades = list.number(i, ShapeAt.FADES);
                this.#place(at, own, kind, -p2 - pad, -p2 - pad, p2 + pad, p2 + pad);
                out[q0] = p2;
                if (kind === Shape.DISC) {
                    out[q0 + 1] = fades;
                    out[q0 + 2] = outline;
                } else {
                    out[q0 + 1] = p4;
                    out[q0 + 2] = fades;
                }
                this.#colour(list, i, ShapeAt.FADE_COLOUR, at, InstanceAt.C1, alpha);
                this.#colour(list, i, ShapeAt.OUTLINE_COLOUR, at, InstanceAt.C2, alpha);
                return;
            }
            case Shape.ELLIPSE:
                this.#place(at, own, kind, -p2 - pad, -p3 - pad, p2 + pad, p3 + pad);
                out[q0] = p2;
                out[q0 + 1] = p3;
                out[q0 + 2] = outline;
                out[q1] = list.number(i, ShapeAt.OUTLINE_DASH);
                out[q1 + 1] = list.number(i, ShapeAt.OUTLINE_GAP);
                out[q1 + 2] = list.number(i, ShapeAt.OUTLINE_DASH_OFFSET);
                this.#colour(list, i, ShapeAt.OUTLINE_COLOUR, at, InstanceAt.C2, alpha);
                return;
            case Shape.RING:
            case Shape.ARC: {
                const reach = p2 + p3 / 2 + pad;
                this.#place(at, own, kind, -reach, -reach, reach, reach);
                out[q0] = p2;
                out[q0 + 1] = p3;
                if (kind === Shape.RING) {
                    out[q0 + 2] = p4;
                    out[q0 + 3] = p5;
                    out[q1] = list.number(i, ShapeAt.P6);
                } else {
                    out[q0 + 2] = p4;
                    // As a canvas sweeps an arc clockwise from start to end: a whole turn or more is all of it, otherwise what's left of a turn.
                    out[q0 + 3] = p5 >= 1 ? FULL_TURN : (p5 * FULL_TURN % FULL_TURN + FULL_TURN) % FULL_TURN;
                }
                return;
            }
            case Shape.BAR:
            case Shape.RECT: {
                // A box from its corner, however its width and height are signed.
                let width = p2, height = p3, left = 0, top = 0;
                if (width < 0) {
                    left = width;
                    width = -width;
                }
                if (height < 0) {
                    top = height;
                    height = -height;
                }
                own.translate(left, top);
                this.#place(at, own, kind, -pad, -pad, width + pad, height + pad);
                out[q0] = width;
                out[q0 + 1] = height;
                if (kind === Shape.BAR) {
                    out[q0 + 2] = p4;
                    out[q0 + 3] = p5;
                    out[q1] = outline;
                    this.#colour(list, i, ShapeAt.COLOUR_1, at, InstanceAt.C1, alpha);
                } else {
                    out[q0 + 2] = outline;
                }
                this.#colour(list, i, ShapeAt.OUTLINE_COLOUR, at, InstanceAt.C2, alpha);
                return;
            }
            case Shape.CAPSULE: {
                const toX = p2 - x, toY = p3 - y, reach = p4 / 2 + pad;
                this.#place(at, own, kind, Math.min(0, toX) - reach, Math.min(0, toY) - reach, Math.max(0, toX) + reach, Math.max(0, toY) + reach);
                out[q0] = toX;
                out[q0 + 1] = toY;
                out[q0 + 2] = p4;
                return;
            }
            case Shape.GLOW:
                this.#place(at, own, kind, -p2 - pad, -p2 - pad, p2 + pad, p2 + pad);
                out[q0] = p2;
                out[q0 + 1] = p3;
                out[q0 + 2] = p4;
                out[q0 + 3] = p5;
                this.#colour(list, i, ShapeAt.COLOUR_1, at, InstanceAt.C1, alpha);
                this.#colour(list, i, ShapeAt.COLOUR_2, at, InstanceAt.C2, alpha);
                return;
        }
    }

    /** The whole of the pass (the screen, or the target) in one colour, as a rect in its pixels. */
    #fill(list : DrawList, i : number) {
        const batch = this.#batch(Pipeline.QUAD, list.number(i, At.BLEND), null, this.instanceCount);
        const at = this.#instance();
        batch.count++;
        const pass = this.passes[this.passCount - 1];
        this.#place(at, this.#own.set(1, 0, 0, 1, 0, 0), Shape.RECT, 0, 0, pass.width, pass.height);
        this.instances[at + InstanceAt.Q0] = pass.width;
        this.instances[at + InstanceAt.Q0 + 1] = pass.height;
        this.#colour(list, i, FillAt.COLOUR, at, InstanceAt.C0, list.number(i, At.ALPHA));
    }

    /**
     * The frame so far into the next of the frame's textures, through the effect: a pass of its own, then the frame goes on there. A
     * tear's keeps the frame it read for the halves drawn after it (`#side`), until another backdrop comes, whose pass would write over it.
     */
    #backdrop(list : DrawList, i : number) {
        if (this.#inTarget) throw new Error('A backdrop inside a target');
        const effect : Effect = list.number(i, BackdropAt.EFFECT);
        const from = this.#frame++;
        this.#beginPass(null, this.#frame, true, 0, 0, 0, 1);
        while (this.#frameSources.length <= from) this.#frameSources.push(new FrameSource(this.#frameSources.length));
        const batch = this.#batch(Pipeline.BACKDROP, Blend.NORMAL, this.#frameSources[from], this.instanceCount);
        const at = this.#instance();
        batch.count++;
        const out = this.instances, alpha = list.number(i, At.ALPHA);
        this.#backdropBox(list, i, at);
        this.#kept = null;
        switch (effect) {
            case Effect.GREY:
                out[at + InstanceAt.KIND] = QuadKind.BACKDROP_GREY;
                out[at + InstanceAt.Q0] = list.number(i, BackdropAt.P0) * alpha;
                this.#colour(list, i, BackdropAt.COLOUR, at, InstanceAt.C0, 1);
                return;
            case Effect.TEAR:
                out[at + InstanceAt.KIND] = QuadKind.BACKDROP_TEAR;
                this.#colour(list, i, BackdropAt.COLOUR, at, InstanceAt.C0, alpha);
                this.#kept = this.#frameSources[from];
                for (let k = 0; k < 4; k++) this.#keptBox[k] = out[at + InstanceAt.BOX + k];
                return;
            case Effect.DOUBLE: {
                out[at + InstanceAt.KIND] = QuadKind.BACKDROP_DOUBLE;
                // Moved in its units, to whole pixels, as a canvas draws its copy back.
                const pixels = this.#pixelsFor(list, i), x = list.number(i, BackdropAt.P0), y = list.number(i, BackdropAt.P1);
                out[at + InstanceAt.Q0] = Math.round(pixels.a * x + pixels.c * y);
                out[at + InstanceAt.Q0 + 1] = Math.round(pixels.b * x + pixels.d * y);
                out[at + InstanceAt.Q0 + 2] = list.number(i, BackdropAt.P2) * alpha;
                return;
            }
        }
    }

    /** A backdrop's box, in the pass's pixels: the bounds of its box's corners taken there, or the whole frame and more. */
    #backdropBox(list : DrawList, i : number, at : number) {
        const out = this.instances, box = at + InstanceAt.BOX;
        const width = list.number(i, BackdropAt.WIDTH);
        if (width < 0) {
            out[box] = -WHOLE_FRAME;
            out[box + 1] = -WHOLE_FRAME;
            out[box + 2] = WHOLE_FRAME;
            out[box + 3] = WHOLE_FRAME;
            return;
        }
        const pixels = this.#pixelsFor(list, i);
        const left = list.number(i, BackdropAt.LEFT), top = list.number(i, BackdropAt.TOP), right = left + width, bottom = top + list.number(i, BackdropAt.HEIGHT);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let k = 0; k < 4; k++) {
            const x = k % 2 === 0 ? left : right, y = k < 2 ? top : bottom;
            const px = pixels.a * x + pixels.c * y + pixels.e, py = pixels.b * x + pixels.d * y + pixels.f;
            minX = Math.min(minX, px);
            minY = Math.min(minY, py);
            maxX = Math.max(maxX, px);
            maxY = Math.max(maxY, py);
        }
        out[box] = minX;
        out[box + 1] = minY;
        out[box + 2] = maxX;
        out[box + 3] = maxY;
    }

    /** The clip's box, in the frame's pixels: the bounds of its corners taken there. */
    #beginClip(list : DrawList, i : number) {
        const pixels = this.#pixelsFor(list, i), box = this.#clipBox;
        const left = list.number(i, ClipAt.LEFT), top = list.number(i, ClipAt.TOP), right = left + list.number(i, ClipAt.WIDTH), bottom = top + list.number(i, ClipAt.HEIGHT);
        box[0] = Infinity;
        box[1] = Infinity;
        box[2] = -Infinity;
        box[3] = -Infinity;
        for (let k = 0; k < 4; k++) {
            const x = k % 2 === 0 ? left : right, y = k < 2 ? top : bottom;
            const px = pixels.a * x + pixels.c * y + pixels.e, py = pixels.b * x + pixels.d * y + pixels.f;
            box[0] = Math.min(box[0], px);
            box[1] = Math.min(box[1], py);
            box[2] = Math.max(box[2], px);
            box[3] = Math.max(box[3], py);
        }
        this.#clipped = true;
    }

    // --- Meshes --------------------------------------------------------------------------------------------------------------------

    /** Room for `count` more vertices, in the batch for this blend (and texture bound, if they read one); where the first goes. */
    #vertices(blend : Blend, count : number, binding : object | null = null) : number {
        const batch = this.#batch(Pipeline.MESH, blend, binding, this.vertexCount);
        batch.count += count;
        this.vertices = grown(this.vertices, (this.vertexCount + count) * VERTEX_FLOATS, (length) => new Float32Array(length));
        const at = this.vertexCount * VERTEX_FLOATS;
        this.vertexCount += count;
        this.vertices.fill(0, at, at + count * VERTEX_FLOATS);
        return at;
    }

    /** Room for `count` line vertices in a line batch: where the first goes in `lines`. */
    #lineVertices(blend : Blend, count : number) : number {
        const batch = this.#batch(Pipeline.LINE, blend, null, this.lineCount);
        batch.count += count;
        const lines = grown(this.lines, (this.lineCount + count) * LINE_FLOATS, (length) => new Float32Array(length));
        if (lines !== this.lines) {
            this.lines = lines;
            this.#lineBytes = new Uint8Array(lines.buffer);
        }
        const at = this.lineCount * LINE_FLOATS;
        this.lineCount += count;
        return at;
    }

    /** The colour a line's vertices carry: the command's at `colour` (straight), its alpha times `alpha`, as four bytes. */
    #colourOfLine(list : DrawList, i : number, colour : number, alpha : number) {
        const bytes = this.#lineColour;
        for (let k = 0; k < 4; k++) bytes[k] = Math.round(Math.min(Math.max(list.number(i, colour + k) * (k === 3 ? alpha : 1), 0), 1) * 255);
    }

    /** A line vertex at (x, y) in the command's units (taken to clip space by #final), carrying the point (px, py), the half width (below 0) and the line's colour. */
    #lineVertex(at : number, x : number, y : number, px : number, py : number, reach : number) {
        const out = this.lines, m = this.#final;
        out[at + LineAt.CLIP] = m.a * x + m.c * y + m.e;
        out[at + LineAt.CLIP + 1] = m.b * x + m.d * y + m.f;
        out[at + LineAt.POINT] = px;
        out[at + LineAt.POINT + 1] = py;
        out[at + LineAt.REACH] = reach;
        const bytes = this.#lineBytes, colour = this.#lineColour, to = (at + LineAt.COLOUR) * 4;
        bytes[to] = colour[0];
        bytes[to + 1] = colour[1];
        bytes[to + 2] = colour[2];
        bytes[to + 3] = colour[3];
    }

    /** A vertex at (x, y) in the command's units (taken to clip space by #final), carrying the point (px, py) and the reach. */
    #vertex(at : number, x : number, y : number, px : number, py : number, reach : number, list : DrawList, i : number, inner : number, outer : number, alpha : number) {
        const out = this.vertices, m = this.#final;
        out[at + VertexAt.CLIP] = m.a * x + m.c * y + m.e;
        out[at + VertexAt.CLIP + 1] = m.b * x + m.d * y + m.f;
        out[at + VertexAt.POINT] = px;
        out[at + VertexAt.POINT + 1] = py;
        out[at + VertexAt.REACH] = reach;
        for (let k = 0; k < 4; k++) {
            out[at + VertexAt.INNER + k] = list.number(i, inner + k) * (k === 3 ? alpha : 1);
            out[at + VertexAt.OUTER + k] = list.number(i, outer + k) * (k === 3 ? alpha : 1);
        }
    }

    /** A fan: a triangle from its middle to each pair of its points, coloured by the distance from its middle. */
    #fan(list : DrawList, i : number) {
        this.#final.copy(this.#clip).times(this.#pixelsFor(list, i));
        const x = list.number(i, FanAt.X), y = list.number(i, FanAt.Y), range = list.number(i, FanAt.RANGE), alpha = list.number(i, At.ALPHA);
        const points = list.points, from = list.number(i, FanAt.FROM), count = list.number(i, FanAt.COUNT);
        // The canvas closes the path back to the middle: the last point joins the middle, so count - 1 triangles.
        const triangles = count - 1;
        let at = this.#vertices(list.number(i, At.BLEND), triangles * 3);
        for (let k = 0; k < triangles; k++) {
            const ax = points[from + k * 2], ay = points[from + k * 2 + 1], bx = points[from + k * 2 + 2], by = points[from + k * 2 + 3];
            this.#vertex(at, x, y, 0, 0, range, list, i, FanAt.INNER, FanAt.OUTER, alpha);
            this.#vertex(at + VERTEX_FLOATS, ax, ay, ax - x, ay - y, range, list, i, FanAt.INNER, FanAt.OUTER, alpha);
            this.#vertex(at + VERTEX_FLOATS * 2, bx, by, bx - x, by - y, range, list, i, FanAt.INNER, FanAt.OUTER, alpha);
            at += VERTEX_FLOATS * 3;
        }
    }

    /**
     * A fan of a picture: a triangle from its middle to each pair of its outline's points, closing back to the first,
     * each vertex carrying where it falls in the picture laid over the box, so the picture is drawn just inside the
     * outline. Then, as a canvas antialiases a clip's edge, a fringe a pixel wide outside each stretch of the outline
     * (a quad from the stretch outward, away from the outline's inside), the picture in it fading out across it: so the
     * edge of a light's pool where a wall's corner cuts it off (a stretch running out from the middle) is soft too.
     */
    #fanOf(list : DrawList, i : number, finder : PictureFinder) {
        const spot = this.#spot;
        if (!finder.find(list.side(i) as Picture, spot)) {
            this.skipped++;
            return;
        }
        const pixels = this.#pixelsFor(list, i);
        // A pixel, in the fan's units.
        const pixel = 1 / Math.sqrt(Math.abs(pixels.determinant) || 1);
        this.#final.copy(this.#clip).times(pixels);
        const look = this.#fanLook;
        look.left = list.number(i, FanAt.LEFT);
        look.top = list.number(i, FanAt.TOP);
        look.width = list.number(i, FanAt.WIDTH);
        look.height = list.number(i, FanAt.HEIGHT);
        look.straight = list.side(i) instanceof DataPicture ? 1 : 0;
        look.alpha = list.number(i, At.ALPHA);
        const x = list.number(i, FanAt.X), y = list.number(i, FanAt.Y);
        const points = list.points, from = list.number(i, FanAt.FROM), count = list.number(i, FanAt.COUNT);
        // Which way round the outline goes (by its area's sign), so which side of each stretch is outside it.
        let area = 0;
        for (let k = 0; k < count; k++) {
            const next = k + 1 === count ? 0 : k + 1;
            area += points[from + k * 2] * points[from + next * 2 + 1] - points[from + next * 2] * points[from + k * 2 + 1];
        }
        const outward = area >= 0 ? pixel : -pixel;
        let at = this.#vertices(list.number(i, At.BLEND), count * 9, spot.binding);
        for (let k = 0; k < count; k++) {
            const next = k + 1 === count ? 0 : k + 1;
            const ax = points[from + k * 2], ay = points[from + k * 2 + 1], bx = points[from + next * 2], by = points[from + next * 2 + 1];
            this.#pictureVertex(at, x, y, 1);
            this.#pictureVertex(at + VERTEX_FLOATS, ax, ay, 1);
            this.#pictureVertex(at + VERTEX_FLOATS * 2, bx, by, 1);
            at += VERTEX_FLOATS * 3;
            // The fringe: a's and b's, then each a pixel out (where it's faded to nothing).
            const length = Math.hypot(bx - ax, by - ay) || 1;
            const nx = (by - ay) / length * outward, ny = -(bx - ax) / length * outward;
            this.#pictureVertex(at, ax, ay, 1);
            this.#pictureVertex(at + VERTEX_FLOATS, bx, by, 1);
            this.#pictureVertex(at + VERTEX_FLOATS * 2, ax + nx, ay + ny, 0);
            this.#pictureVertex(at + VERTEX_FLOATS * 3, bx, by, 1);
            this.#pictureVertex(at + VERTEX_FLOATS * 4, bx + nx, by + ny, 0);
            this.#pictureVertex(at + VERTEX_FLOATS * 5, ax + nx, ay + ny, 0);
            at += VERTEX_FLOATS * 6;
        }
    }

    /** A picture fan's vertex at (x, y) in the command's units: where it falls in the picture laid over the box (#fanLook's), and how much of the picture shows there. */
    #pictureVertex(at : number, x : number, y : number, cover : number) {
        const out = this.vertices, m = this.#final, look = this.#fanLook, spot = this.#spot;
        out[at + VertexAt.CLIP] = m.a * x + m.c * y + m.e;
        out[at + VertexAt.CLIP + 1] = m.b * x + m.d * y + m.f;
        out[at + VertexAt.POINT] = cover;
        out[at + VertexAt.UV] = spot.u0 + (x - look.left) / look.width * (spot.u1 - spot.u0);
        out[at + VertexAt.UV + 1] = spot.v0 + (y - look.top) / look.height * (spot.v1 - spot.v0);
        out[at + VertexAt.LAYER] = spot.layer;
        out[at + VertexAt.INNER] = look.straight;
        out[at + VertexAt.INNER + 3] = look.alpha;
        out[at + VertexAt.OUTER] = spot.u0;
        out[at + VertexAt.OUTER + 1] = spot.v0;
        out[at + VertexAt.OUTER + 2] = spot.u1;
        out[at + VertexAt.OUTER + 3] = spot.v1;
    }

    /**
     * A ribbon: a quad along each stretch between two points, a half round at each end, and at each join a
     * round on its outer side between the two stretches; every vertex carries its distance from the line,
     * so the shader antialiases the edge. On a join's inner side the two stretches' quads meet at the mitre
     * (where their edges cross), so a see-through ribbon is drawn once there, as a canvas strokes it; where
     * the mitre would reach back past half the shorter stretch (a hairpin, or stretches short against the
     * ribbon's width) they overlap instead, and there a see-through ribbon is drawn twice over.
     */
    #ribbon(list : DrawList, i : number) {
        const pixels = this.#pixelsFor(list, i);
        this.#final.copy(this.#clip).times(pixels);
        const half = list.number(i, RibbonAt.WIDTH) / 2, alpha = list.number(i, At.ALPHA), blend : Blend = list.number(i, At.BLEND);
        const points = list.points, from = list.number(i, RibbonAt.FROM), count = list.number(i, RibbonAt.COUNT);
        const scale = Math.sqrt(Math.abs(pixels.determinant) || 1);
        // Out past the edge by room for its antialiasing.
        const edge = half + EDGE_PIXELS / scale;
        const sides = Math.min(MAX_ROUND, Math.max(MIN_ROUND, Math.ceil(half * scale)));
        this.#mitres(points, from, count, edge);
        const mitres = this.#mitre, mitreSides = this.#mitreSide;
        this.#colourOfLine(list, i, RibbonAt.COLOUR, alpha);
        let at = this.#lineVertices(blend, (count - 1) * 12);
        for (let k = 0; k + 1 < count; k++) {
            const ax = points[from + k * 2], ay = points[from + k * 2 + 1], bx = points[from + k * 2 + 2], by = points[from + k * 2 + 3];
            const length = Math.hypot(bx - ax, by - ay) || 1;
            const nx = -(by - ay) / length * edge, ny = (bx - ax) / length * edge;
            // Its corners, left (+n) and right, at a and at b: at a join's inner side, the mitre.
            const aLeft = mitreSides[k] > 0, aRight = mitreSides[k] < 0, bLeft = mitreSides[k + 1] > 0, bRight = mitreSides[k + 1] < 0;
            const alx = aLeft ? mitres[k * 2] : ax + nx, aly = aLeft ? mitres[k * 2 + 1] : ay + ny;
            const arx = aRight ? mitres[k * 2] : ax - nx, ary = aRight ? mitres[k * 2 + 1] : ay - ny;
            const blx = bLeft ? mitres[k * 2 + 2] : bx + nx, bly = bLeft ? mitres[k * 2 + 3] : by + ny;
            const brx = bRight ? mitres[k * 2 + 2] : bx - nx, bry = bRight ? mitres[k * 2 + 3] : by - ny;
            // Each half, either side of the line, as two triangles: so a join's mitre on one side and its round on the other meet the line at the point. The point is across the line only.
            at = this.#ribbonHalf(at, ax, ay, bx, by, alx, aly, blx, bly, edge, half);
            at = this.#ribbonHalf(at, ax, ay, bx, by, arx, ary, brx, bry, -edge, half);
        }
        for (let k = 0; k < count; k++) {
            const x = points[from + k * 2], y = points[from + k * 2 + 1];
            // The way in to this point and the way out of it (the same at an end).
            const inAngle = k > 0 ? Math.atan2(y - points[from + k * 2 - 1], x - points[from + k * 2 - 2]) : Math.atan2(points[from + 3] - y, points[from + 2] - x);
            const outAngle = k + 1 < count ? Math.atan2(points[from + k * 2 + 3] - y, points[from + k * 2 + 2] - x) : inAngle;
            if (k === 0) {
                // The start: half a round from its left (the way out turned a quarter) back round to its right.
                this.#round(blend, x, y, outAngle + Math.PI / 2, Math.PI, edge, sides, half);
            } else if (k + 1 === count) {
                this.#round(blend, x, y, inAngle - Math.PI / 2, Math.PI, edge, sides, half);
            } else {
                // A join: the turn's round on the side it turns away from, from one stretch's edge to the next's.
                let turn = outAngle - inAngle;
                turn = Math.atan2(Math.sin(turn), Math.cos(turn));
                if (Math.abs(turn) < 1e-6) continue;
                this.#round(blend, x, y, inAngle + (turn > 0 ? -Math.PI / 2 : Math.PI / 2), turn, edge, sides, half);
            }
        }
    }

    /** One half of a ribbon's stretch from a to b, out to its corners (a's, then b's) `across` from the line: two triangles; where the next goes. */
    #ribbonHalf(at : number, ax : number, ay : number, bx : number, by : number, cax : number, cay : number, cbx : number, cby : number, across : number, half : number) : number {
        this.#lineVertex(at, ax, ay, 0, 0, -half);
        this.#lineVertex(at + LINE_FLOATS, cax, cay, 0, across, -half);
        this.#lineVertex(at + LINE_FLOATS * 2, cbx, cby, 0, across, -half);
        this.#lineVertex(at + LINE_FLOATS * 3, ax, ay, 0, 0, -half);
        this.#lineVertex(at + LINE_FLOATS * 4, cbx, cby, 0, across, -half);
        this.#lineVertex(at + LINE_FLOATS * 5, bx, by, 0, 0, -half);
        return at + LINE_FLOATS * 6;
    }

    /**
     * Each of a ribbon's joins' mitres on its inner side, into #mitre (x, y a point) and #mitreSide (+1 on the side its stretches'
     * left normals point, -1 on the other, 0 for none: an end, no turn, or a mitre that would reach back past half the shorter
     * of its two stretches): where its two stretches' edges, `edge` out, cross.
     */
    #mitres(points : Float64Array, from : number, count : number, edge : number) {
        this.#mitre = grown(this.#mitre, count * 2, (length) => new Float64Array(length));
        this.#mitreSide = grown(this.#mitreSide, count, (length) => new Int32Array(length));
        const mitres = this.#mitre, sides = this.#mitreSide;
        sides[0] = 0;
        sides[count - 1] = 0;
        for (let k = 1; k + 1 < count; k++) {
            sides[k] = 0;
            const x = points[from + k * 2], y = points[from + k * 2 + 1];
            const inX = x - points[from + k * 2 - 2], inY = y - points[from + k * 2 - 1];
            const outX = points[from + k * 2 + 2] - x, outY = points[from + k * 2 + 3] - y;
            const inLength = Math.hypot(inX, inY), outLength = Math.hypot(outX, outY);
            if (inLength === 0 || outLength === 0) continue;
            const turn = Math.atan2(inX * outY - inY * outX, inX * outX + inY * outY);
            const bend = Math.abs(turn) / 2;
            if (Math.abs(turn) < 1e-6 || edge * Math.tan(bend) > Math.min(inLength, outLength) / 2) continue;
            // The two left normals' middle, out to where the edges cross; on the left when it turns that way (its outer side is its right).
            const side = turn > 0 ? 1 : -1;
            const mx = -inY / inLength - outY / outLength, my = inX / inLength + outX / outLength;
            const reach = side * edge / Math.cos(bend) / (Math.hypot(mx, my) || 1);
            mitres[k * 2] = x + mx * reach;
            mitres[k * 2 + 1] = y + my * reach;
            sides[k] = side;
        }
    }

    /**
     * A strip: each stretch between two pairs split down its middle (the line through the pairs' middles), each half two triangles out
     * to its edge and a pixel and a half past it, every vertex carrying how far across from the middle it is and the half width there:
     * as a ribbon's, but the half width varying along it, so the shader finds the edge wherever it is. A pair that's one point (a tip)
     * is given the width of nothing, its ways out across the stretch.
     */
    #strip(list : DrawList, i : number) {
        const pixels = this.#pixelsFor(list, i);
        this.#final.copy(this.#clip).times(pixels);
        const alpha = list.number(i, At.ALPHA), blend : Blend = list.number(i, At.BLEND);
        const points = list.points, from = list.number(i, StripAt.FROM), count = list.number(i, StripAt.COUNT);
        const margin = EDGE_PIXELS / Math.sqrt(Math.abs(pixels.determinant) || 1);
        this.#colourOfLine(list, i, StripAt.COLOUR, alpha);
        let at = this.#lineVertices(blend, (count - 1) * 12);
        const ends = this.#stripEnds;
        for (let k = 0; k + 1 < count; k++) {
            const p = from + k * 4, q = p + 4;
            // Along the stretch, between the pairs' middles: the way out across it when a pair gives none.
            const mx0 = (points[p] + points[p + 2]) / 2, my0 = (points[p + 1] + points[p + 3]) / 2;
            const mx1 = (points[q] + points[q + 2]) / 2, my1 = (points[q + 1] + points[q + 3]) / 2;
            const along = Math.hypot(mx1 - mx0, my1 - my0) || 1;
            const acrossX = -(my1 - my0) / along, acrossY = (mx1 - mx0) / along;
            this.#stripEnd(points, p, acrossX, acrossY, points, q, ends, 0);
            this.#stripEnd(points, q, acrossX, acrossY, points, p, ends, 6);
            for (let side = 1; side >= -1; side -= 2) {
                // From each end's middle out to its edge (side 1) or the other (-1), and past it by the margin.
                const h0 = ends[2], h1 = ends[8];
                const ox0 = ends[0] + ends[3] * side * (h0 + margin), oy0 = ends[1] + ends[4] * side * (h0 + margin);
                const ox1 = ends[6] + ends[9] * side * (h1 + margin), oy1 = ends[7] + ends[10] * side * (h1 + margin);
                this.#lineVertex(at, ends[0], ends[1], 0, 0, -h0);
                this.#lineVertex(at + LINE_FLOATS, ox0, oy0, 0, h0 + margin, -h0);
                this.#lineVertex(at + LINE_FLOATS * 2, ox1, oy1, 0, h1 + margin, -h1);
                this.#lineVertex(at + LINE_FLOATS * 3, ends[0], ends[1], 0, 0, -h0);
                this.#lineVertex(at + LINE_FLOATS * 4, ox1, oy1, 0, h1 + margin, -h1);
                this.#lineVertex(at + LINE_FLOATS * 5, ends[6], ends[7], 0, 0, -h1);
                at += LINE_FLOATS * 6;
            }
        }
    }

    /**
     * One end of a strip's stretch, the pair at `p`, into `ends` from `to`: its middle (x, y), its half width, and the unit way from
     * its middle to its first point (x, y); for a pair that's one point, (acrossX, acrossY) turned toward the other pair's first point.
     */
    #stripEnd(points : Float64Array, p : number, acrossX : number, acrossY : number, others : Float64Array, other : number, ends : Float64Array, to : number) {
        const ax = points[p], ay = points[p + 1], bx = points[p + 2], by = points[p + 3];
        const mx = (ax + bx) / 2, my = (ay + by) / 2, half = Math.hypot(ax - bx, ay - by) / 2;
        ends[to] = mx;
        ends[to + 1] = my;
        ends[to + 2] = half;
        if (half > 1e-9) {
            ends[to + 3] = (ax - mx) / half;
            ends[to + 4] = (ay - my) / half;
            return;
        }
        const toward = (others[other] - (others[other] + others[other + 2]) / 2) * acrossX + (others[other + 1] - (others[other + 1] + others[other + 3]) / 2) * acrossY;
        const sign = toward < 0 ? -1 : 1;
        ends[to + 3] = acrossX * sign;
        ends[to + 4] = acrossY * sign;
    }

    /**
     * A picture on one side of a line (`DrawList.sideOf`), or a half of the frame a tear kept (`DrawList.tornHalf`): a quad from each
     * stretch of the line (moved by its shift) out along the way to its side as far as its reach, and, as a canvas antialiases a clip's
     * edge, a fringe a pixel wide on the line's other side, the picture fading out across it. Its batch is kept within the picture's
     * box on the screen; a half within the tear's box and the frame moved as it is, so where the frame moves off it nothing is drawn.
     */
    #side(list : DrawList, i : number, finder : PictureFinder) {
        const pixels = this.#pixelsFor(list, i);
        const spot = this.#spot, look = this.#fanLook;
        const nx = list.number(i, SideAt.NX), ny = list.number(i, SideAt.NY), reach = list.number(i, SideAt.REACH), shift = list.number(i, SideAt.SHIFT);
        const isKept = list.number(i, At.SIDE) < 0;
        // The shift on the screen, to whole pixels for the frame's halves (as a canvas draws its copy back).
        let moveX = 0, moveY = 0;
        if (isKept) {
            const kept = this.#kept;
            if (kept === null) throw new Error('A torn half with no tear before it in its pass');
            moveX = Math.round(pixels.a * nx * shift + pixels.c * ny * shift);
            moveY = Math.round(pixels.b * nx * shift + pixels.d * ny * shift);
            spot.binding = kept;
            spot.layer = 0;
            spot.u0 = 0;
            spot.v0 = 0;
            spot.u1 = 1;
            spot.v1 = 1;
            const box = this.#keptBox;
            this.#setScissor(Math.max(box[0], moveX), Math.max(box[1], moveY), Math.min(box[2], this.#width + moveX), Math.min(box[3], this.#height + moveY));
            look.straight = 0;
        } else {
            const picture = list.side(i) as Picture;
            if (!finder.find(picture, spot)) {
                this.skipped++;
                return;
            }
            look.left = list.number(i, SideAt.LEFT);
            look.top = list.number(i, SideAt.TOP);
            look.width = list.number(i, SideAt.WIDTH);
            look.height = list.number(i, SideAt.HEIGHT);
            look.straight = picture instanceof DataPicture ? 1 : 0;
            const cropWidth = list.number(i, SideAt.CROP_WIDTH);
            if (cropWidth >= 0) {
                const across = spot.u1 - spot.u0, down = spot.v1 - spot.v0, cropX = list.number(i, SideAt.CROP_X), cropY = list.number(i, SideAt.CROP_Y);
                spot.u0 += cropX * across;
                spot.v0 += cropY * down;
                spot.u1 = spot.u0 + cropWidth * across;
                spot.v1 = spot.v0 + list.number(i, SideAt.CROP_HEIGHT) * down;
            }
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (let k = 0; k < 4; k++) {
                const x = look.left + (k % 2) * look.width, y = look.top + (k < 2 ? 0 : look.height);
                const px = pixels.a * x + pixels.c * y + pixels.e, py = pixels.b * x + pixels.d * y + pixels.f;
                minX = Math.min(minX, px);
                minY = Math.min(minY, py);
                maxX = Math.max(maxX, px);
                maxY = Math.max(maxY, py);
            }
            this.#setScissor(minX, minY, maxX, maxY);
        }
        look.alpha = list.number(i, At.ALPHA);
        this.#final.copy(this.#clip).times(pixels);
        const pixel = 1 / Math.sqrt(Math.abs(pixels.determinant) || 1);
        const points = list.points, from = list.number(i, SideAt.FROM), count = list.number(i, SideAt.COUNT);
        const sx = nx * shift, sy = ny * shift, rx = nx * reach, ry = ny * reach;
        let at = this.#vertices(list.number(i, At.BLEND), (count - 1) * 12, spot.binding);
        this.#ownBoxed = false;
        for (let k = 0; k + 1 < count; k++) {
            const ax = points[from + k * 2] + sx, ay = points[from + k * 2 + 1] + sy, bx = points[from + k * 2 + 2] + sx, by = points[from + k * 2 + 3] + sy;
            this.#sideVertex(at, ax, ay, 1, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS, bx, by, 1, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS * 2, bx + rx, by + ry, 1, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS * 3, ax, ay, 1, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS * 4, bx + rx, by + ry, 1, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS * 5, ax + rx, ay + ry, 1, isKept, moveX, moveY, pixels);
            at += VERTEX_FLOATS * 6;
            // The fringe: a pixel out across the stretch, away from the side drawn.
            const length = Math.hypot(bx - ax, by - ay) || 1;
            let fx = -(by - ay) / length * pixel, fy = (bx - ax) / length * pixel;
            if (fx * nx + fy * ny > 0) {
                fx = -fx;
                fy = -fy;
            }
            this.#sideVertex(at, ax, ay, 1, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS, bx, by, 1, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS * 2, ax + fx, ay + fy, 0, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS * 3, bx, by, 1, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS * 4, bx + fx, by + fy, 0, isKept, moveX, moveY, pixels);
            this.#sideVertex(at + VERTEX_FLOATS * 5, ax + fx, ay + fy, 0, isKept, moveX, moveY, pixels);
            at += VERTEX_FLOATS * 6;
        }
    }

    /** Keeps the next item's batch within this box of the pass's pixels too (as well as within the clip). */
    #setScissor(left : number, top : number, right : number, bottom : number) {
        const box = this.#ownBox;
        box[0] = left;
        box[1] = top;
        box[2] = right;
        box[3] = bottom;
        this.#ownBoxed = true;
    }

    /** The box the next item is kept within (`#scissor`, `#scissored`): the clip's and its own, where it may be kept within anything, outward to whole pixels and within the pass. */
    #scissorFor(mayBeKept : boolean, pass : Pass) {
        const clipped = mayBeKept && this.#clipped, boxed = mayBeKept && this.#ownBoxed;
        this.#scissored = clipped || boxed;
        if (!this.#scissored) return;
        let left = 0, top = 0, right = pass.width, bottom = pass.height;
        for (let k = 0; k < 2; k++) {
            const box = k === 0 ? this.#clipBox : this.#ownBox;
            if (k === 0 ? !clipped : !boxed) continue;
            left = Math.max(left, box[0]);
            top = Math.max(top, box[1]);
            right = Math.min(right, box[2]);
            bottom = Math.min(bottom, box[3]);
        }
        const scissor = this.#scissor;
        scissor[0] = Math.max(0, Math.min(pass.width, Math.floor(left)));
        scissor[1] = Math.max(0, Math.min(pass.height, Math.floor(top)));
        scissor[2] = Math.max(scissor[0], Math.min(pass.width, Math.ceil(right)));
        scissor[3] = Math.max(scissor[1], Math.min(pass.height, Math.ceil(bottom)));
    }

    /**
     * A vertex of a picture on one side of a line at (x, y) in the command's units: as a fan of a picture's (`#pictureVertex`), or for
     * the frame a tear kept, where it falls in the frame as it was, from where it's drawn on the screen less the half's move.
     */
    #sideVertex(at : number, x : number, y : number, cover : number, isKept : boolean, moveX : number, moveY : number, pixels : Affine) {
        this.#pictureVertex(at, x, y, cover);
        if (!isKept) return;
        const out = this.vertices;
        out[at + VertexAt.UV] = (pixels.a * x + pixels.c * y + pixels.e - moveX) / this.#width;
        out[at + VertexAt.UV + 1] = (pixels.b * x + pixels.d * y + pixels.f - moveY) / this.#height;
    }

    /** A fan of triangles round (x, y), out to past `edge`, from the angle `start` through `sweep`, as part of a ribbon `half` wide either side. */
    #round(blend : Blend, x : number, y : number, start : number, sweep : number, edge : number, sides : number, half : number) {
        const steps = Math.max(1, Math.ceil(sides * Math.abs(sweep) / FULL_TURN));
        const step = sweep / steps;
        // The polygon reaches past the circle everywhere, its sides' middles at `edge`.
        const rim = edge / Math.cos(Math.abs(step) / 2);
        let at = this.#lineVertices(blend, steps * 3);
        for (let k = 0; k < steps; k++) {
            const a0 = start + k * step, a1 = start + (k + 1) * step;
            const c0 = Math.cos(a0) * rim, s0 = Math.sin(a0) * rim, c1 = Math.cos(a1) * rim, s1 = Math.sin(a1) * rim;
            this.#lineVertex(at, x, y, 0, 0, -half);
            this.#lineVertex(at + LINE_FLOATS, x + c0, y + s0, c0, s0, -half);
            this.#lineVertex(at + LINE_FLOATS * 2, x + c1, y + s1, c1, s1, -half);
            at += LINE_FLOATS * 3;
        }
    }
}
