import { describe, expect, it } from 'vitest';
import { Texture, type TextureSource } from '../Texture';
import { Blend } from '../draw/Blend';
import { replayOnCanvas } from '../../testing/canvasReplay';
import { rgb, rgba } from '../draw/colour';
import { DrawList, type Picture } from '../draw/DrawList';
import { DataPicture } from '../draw/DataPicture';
import { DrawTarget } from '../draw/DrawTarget';
import { HeldPicture } from '../draw/HeldPicture';
import { Effect } from '../draw/Effect';
import { Shape } from '../draw/Shape';
import { Space } from '../draw/Space';
import { Batcher, FrameSource, INSTANCE_FLOATS, InstanceAt, LINE_FLOATS, LineAt, Pipeline, type PictureFinder, type PictureSpot, QuadKind, VERTEX_FLOATS, VertexAt } from './Batcher';
import { trackingContext } from '../../testing/fakeCanvas';

const WIDTH = 200, HEIGHT = 100;
const picture = (width : number, height : number, label = 'picture') => new Texture({ width: width * 2, height: height * 2, label } as unknown as TextureSource, width, height, 4);
const IN_ATLAS = picture(40, 60), ALSO_IN_ATLAS = picture(10, 10), OWN = picture(300, 300);
const ATLAS = { name: 'atlas' }, OWN_TEXTURE = { name: 'own' }, TARGET_TEXTURE = { name: 'target' };
const RED = rgb(0xff0000);
const MASK = new DataPicture(4, 4), OTHER_MASK = new DataPicture(4, 4), HELD = new HeldPicture(1344, 1344);

/** Pictures as a fake atlas has them: two in it (the second at layer 1, a quarter of the page from (0.5, 0.25)), one of its own, targets whole. */
class Finder implements PictureFinder {
    found : Picture[] = [];
    masks : DataPicture[] = [];

    /** A mask's binding: named for which. */
    findMask(mask : DataPicture) : object {
        this.masks.push(mask);
        return { name: mask === MASK ? 'mask' : 'other mask' };
    }

    /** Pictures it says aren't ready, which the batcher leaves out. */
    notReady = new Set<Picture>();

    find(found : Picture, spot : PictureSpot) : boolean {
        this.found.push(found);
        if (this.notReady.has(found)) return false;
        spot.layer = 0;
        spot.u0 = 0;
        spot.v0 = 0;
        spot.u1 = 1;
        spot.v1 = 1;
        if (found === IN_ATLAS || found === ALSO_IN_ATLAS) {
            spot.binding = ATLAS;
            if (found === ALSO_IN_ATLAS) {
                spot.layer = 1;
                spot.u0 = 0.5;
                spot.v0 = 0.25;
                spot.u1 = 0.75;
                spot.v1 = 0.5;
            }
        } else if (found instanceof DrawTarget) {
            spot.binding = TARGET_TEXTURE;
        } else {
            spot.binding = OWN_TEXTURE;
        }
        return true;
    }
}

function built(make : (list : DrawList) => void) : Batcher {
    const list = new DrawList();
    make(list);
    const batcher = new Batcher();
    batcher.build(list, WIDTH, HEIGHT, new Finder());
    return batcher;
}

/** The batches as [pipeline, blend, binding's name, first, count]. */
function batches(batcher : Batcher) : [Pipeline, Blend, string, number, number][] {
    return batcher.batches.slice(0, batcher.batchCount).map((batch) => [batch.pipeline, batch.blend, nameOf(batch.binding), batch.first, batch.count]);
}

function nameOf(binding : object | null) : string {
    if (binding === null) return 'any';
    if (binding instanceof FrameSource) return `frame ${binding.index}`;
    return (binding as { name : string }).name;
}

function field(batcher : Batcher, instance : number, at : number, count = 1) : number[] {
    return [...batcher.instances.subarray(instance * INSTANCE_FLOATS + at, instance * INSTANCE_FLOATS + at + count)];
}

/** Where an instance's box corners land in the canvas's pixels (top left, top right, bottom left, bottom right). */
function corners(batcher : Batcher, instance : number, width = WIDTH, height = HEIGHT) : number[][] {
    const [a, b, c, d] = field(batcher, instance, InstanceAt.MATRIX, 4);
    const [e, f] = field(batcher, instance, InstanceAt.MOVE, 2);
    const [left, top, right, bottom] = field(batcher, instance, InstanceAt.BOX, 4);
    return [[left, top], [right, top], [left, bottom], [right, bottom]].map(([x, y]) => {
        const clipX = a * x + c * y + e, clipY = b * x + d * y + f;
        return [round((clipX + 1) / 2 * width), round((1 - clipY) / 2 * height)];
    });
}

const round = (n : number) => Math.round(n * 1000) / 1000 + 0;

/** Where the canvas puts each drawImage's corners, as `corners` gives them, playing the same list as the canvas drew it (`replayOnCanvas`). */
function canvasCorners(make : (list : DrawList) => void) : number[][][] {
    const { context, painted } = trackingContext();
    const list = new DrawList();
    make(list);
    replayOnCanvas(context, list, WIDTH, HEIGHT);
    return painted.filter((drawn) => drawn.method === 'drawImage').map((drawn) => {
        const [a, b, c, d, e, f] = drawn.matrix;
        const [x, y, width, height] = drawn.dest!;
        return [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([px, py]) => [round(a * px + c * py + e), round(b * px + d * py + f)]);
    });
}

/** Numbers of a line vertex (`LineAt`), rounded. */
function lineVertex(batcher : Batcher, k : number, at : number, count : number) : number[] {
    return Array.from(batcher.lines.subarray(k * LINE_FLOATS + at, k * LINE_FLOATS + at + count), round);
}

/** A line vertex's colour, its four bytes. */
function lineColour(batcher : Batcher, k : number) : number[] {
    const at = (k * LINE_FLOATS + LineAt.COLOUR) * 4;
    return [...new Uint8Array(batcher.lines.buffer, batcher.lines.byteOffset + at, 4)];
}

describe('the batcher', () => {
    it('keeps the order, breaking a batch only where the pipeline, the blend or the texture bound changes', () => {
        const batcher = built((list) => {
            list.disc(1, 1, 1, RED);
            list.sprite(IN_ATLAS, 0, 0, 1, 1);
            list.disc(1, 1, 1, RED);
            list.sprite(ALSO_IN_ATLAS, 0, 0, 1, 1);
            list.sprite(OWN, 0, 0, 1, 1);
            list.rect(0, 0, 1, 1, RED);
            list.sprite(IN_ATLAS, 0, 0, 1, 1);
            list.sprite(IN_ATLAS, 0, 0, 1, 1).blend(Blend.ADD);
            list.fan(0, 0, 5, [1, 0, 0, 1], RED, RED).blend(Blend.ADD);
            list.ribbon([0, 0, 1, 1], 1, RED).blend(Blend.ADD);
            list.ellipse(0, 0, 1, 1, RED).blend(Blend.ADD);
            list.ellipse(0, 0, 1, 1, RED).blend(Blend.MULTIPLY);
        });
        expect(batches(batcher)).toEqual([
            // A shape takes whatever is bound, and a sprite after it binds its own: no break.
            [Pipeline.QUAD, Blend.NORMAL, 'atlas', 0, 4],
            [Pipeline.QUAD, Blend.NORMAL, 'own', 4, 2],
            [Pipeline.QUAD, Blend.NORMAL, 'atlas', 6, 1],
            [Pipeline.QUAD, Blend.ADD, 'atlas', 7, 1],
            // A fan is a mesh batch (its triangle), and a ribbon a line batch: its stretch (a half either side of its line) and its two ends, half a round each.
            [Pipeline.MESH, Blend.ADD, 'any', 0, 3],
            [Pipeline.LINE, Blend.ADD, 'any', 0, 12 + 2 * 4 * 3],
            [Pipeline.QUAD, Blend.ADD, 'any', 8, 1],
            [Pipeline.QUAD, Blend.MULTIPLY, 'any', 9, 1],
        ]);
        const kinds = Array.from({ length: batcher.instanceCount }, (_, i) => field(batcher, i, InstanceAt.KIND)[0]);
        expect(kinds).toEqual([Shape.DISC, QuadKind.SPRITE, Shape.DISC, QuadKind.SPRITE, QuadKind.SPRITE, Shape.RECT, QuadKind.SPRITE, QuadKind.SPRITE, Shape.ELLIPSE, Shape.ELLIPSE]);
        expect(batcher.passCount).toBe(1);
        expect(batcher.frameTextures).toBe(1);
    });

    it('folds the space, what\'s pushed and a sprite\'s own turn and scale into one matrix to clip space, landing where the canvas draws it', () => {
        const make = (list : DrawList) => {
            list.space(Space.WORLD, 2, 0, 0, 2, 10, 20);
            list.sprite(IN_ATLAS, 1, 2, 4, 6);
            list.pushAt(5, 0, 0.3, 1.5);
            list.sprite(IN_ATLAS, 1, 2, 4, 6).turn(0.5).scale(1.5, 0.5).flip();
            list.pop();
            list.space(Space.SCREEN, 2, 0, 0, 2, 0, 0);
            list.sprite(ALSO_IN_ATLAS, 10, 10, 20, 10);
        };
        const batcher = built(make);
        expect(corners(batcher, 0)).toEqual([[12, 24], [20, 24], [12, 36], [20, 36]]);
        const canvas = canvasCorners(make);
        for (let i = 0; i < 3; i++) {
            const gpu = corners(batcher, i);
            for (let k = 0; k < 4; k++) {
                expect(gpu[k][0]).toBeCloseTo(canvas[i][k][0], 3);
                expect(gpu[k][1]).toBeCloseTo(canvas[i][k][1], 3);
            }
        }
    });

    it('stands a sprite up by standUpright\'s sums, where the canvas stands it', () => {
        const make = (list : DrawList) => {
            list.space(Space.WORLD, 1.5, 0, 0, 1.5, -30, -10);
            list.stood(IN_ATLAS, 52, 41, 0.3, 30, -1.5, 0.8);
            list.stood(IN_ATLAS, 20, 30, 0, 30, 1, 1);
        };
        const batcher = built(make);
        const canvas = canvasCorners(make);
        for (let i = 0; i < 2; i++) {
            const gpu = corners(batcher, i);
            for (let k = 0; k < 4; k++) {
                expect(gpu[k][0]).toBeCloseTo(canvas[i][k][0], 3);
                expect(gpu[k][1]).toBeCloseTo(canvas[i][k][1], 3);
            }
        }
    });

    it('lays a sprite\'s instance out as InstanceAt says: its part of the atlas, cropped; its grey, blend, alpha and tint', () => {
        const batcher = built((list) => {
            list.sprite(ALSO_IN_ATLAS, 0, 0, 1, 1).crop(0.5, 0, 0.5, 1).grey(0.25).alpha(0.5).tint(rgba(0x00ff00, 0.75));
            list.stood(IN_ATLAS, 0, 0, 0, 0, 1, 1).blend(Blend.ADD).grey(1);
        });
        expect(field(batcher, 0, InstanceAt.LAYER)).toEqual([1]);
        expect(field(batcher, 0, InstanceAt.Q0, 4)).toEqual([0.625, 0.25, 0.75, 0.5]);
        expect(field(batcher, 0, InstanceAt.Q1, 3)).toEqual([0.25, 0, 0.5]);
        expect(field(batcher, 0, InstanceAt.C0, 4)).toEqual([0, 1, 0, 0.75]);
        expect(field(batcher, 1, InstanceAt.Q0, 4)).toEqual([0, 0, 1, 1]);
        expect(field(batcher, 1, InstanceAt.Q1, 3)).toEqual([1, 1, 1]);
        expect(field(batcher, 1, InstanceAt.C0 + 3)).toEqual([0]);
    });

    it('breaks a batch where the mask bound changes, as where the texture does; a shape or a sprite with no mask takes whatever is bound', () => {
        const masks = new Map<DataPicture, object>([[MASK, { name: 'mask' }], [OTHER_MASK, { name: 'other mask' }]]);
        const finder = new Finder();
        finder.findMask = (mask) => masks.get(mask)!;
        const list = new DrawList();
        list.sprite(HELD, 0, 0, 1, 1).greyBy(MASK, 0, 0, 1, 1);
        list.sprite(HELD, 0, 0, 1, 1);
        list.disc(1, 1, 1, RED);
        list.sprite(HELD, 0, 0, 1, 1).greyBy(MASK, 0.5, 0, 0.5, 1);
        list.sprite(HELD, 0, 0, 1, 1).greyBy(OTHER_MASK, 0, 0, 1, 1);
        list.sprite(IN_ATLAS, 0, 0, 1, 1).greyBy(OTHER_MASK, 0, 0, 1, 1);
        list.sprite(IN_ATLAS, 0, 0, 1, 1);
        const batcher = new Batcher();
        batcher.build(list, WIDTH, HEIGHT, finder);
        const withMasks = batcher.batches.slice(0, batcher.batchCount).map((batch) => [nameOf(batch.binding), batch.mask === null ? 'any' : nameOf(batch.mask), batch.first, batch.count]);
        expect(withMasks).toEqual([
            ['own', 'mask', 0, 4],
            ['own', 'other mask', 4, 1],
            ['atlas', 'other mask', 5, 2],
        ]);
        // Greyed by a mask: its flag, and its part of the mask from the share's corner to the share's far corner.
        expect(field(batcher, 0, InstanceAt.Q1 + 3)).toEqual([1]);
        expect(field(batcher, 0, InstanceAt.C1, 4)).toEqual([0, 0, 1, 1]);
        expect(field(batcher, 3, InstanceAt.C1, 4)).toEqual([0.5, 0, 1, 1]);
        expect(field(batcher, 1, InstanceAt.Q1 + 3)).toEqual([0]);
        expect(field(batcher, 6, InstanceAt.Q1 + 3)).toEqual([0]);
    });

    it('asks the finder for a held picture as for any picture, and for a mask each time one is drawn', () => {
        const finder = new Finder();
        const list = new DrawList();
        list.sprite(HELD, 10, 20, 30, 40).crop(0.25, 0.5, 0.25, 0.25).greyBy(MASK, 0.1, 0.2, 0.3, 0.4);
        new Batcher().build(list, WIDTH, HEIGHT, finder);
        expect(finder.found).toEqual([HELD]);
        expect(finder.masks).toEqual([MASK]);
    });

    it('starts a shape\'s units at its own middle or corner, turned to its own frame, its box padded for its edge and outline', () => {
        const batcher = built((list) => {
            list.space(Space.WORLD, 2, 0, 0, 2, 0, 0);
            list.disc(5000, 6000, 10, rgba(0xff0000, 0.5)).outline(4, RED).alpha(0.5);
            list.wedge(10, 10, 20, Math.PI / 2, 0.25, RED).fadeTo(rgba(0xff0000, 0));
            list.bar(10, 10, -30, 4, 2, 0.5, RED, rgb(0x0000ff));
            list.capsule(10, 10, 20, 5, 4, RED);
        });
        // A pixel is half a unit: the disc's box reaches 10 + 2 (half its outline) + 0.75 out, about its middle.
        expect(field(batcher, 0, InstanceAt.BOX, 4)).toEqual([-12.75, -12.75, 12.75, 12.75]);
        expect(field(batcher, 0, InstanceAt.Q0, 3)).toEqual([10, 0, 4]);
        expect(field(batcher, 0, InstanceAt.C0, 4)).toEqual([1, 0, 0, 0.25]);
        expect(field(batcher, 0, InstanceAt.C2, 4)).toEqual([1, 0, 0, 0.5]);
        expect(corners(batcher, 0)[0]).toEqual([9974.5, 11974.5]);
        // The wedge is turned to point along its x: its box's right middle is straight down from its middle on the canvas.
        expect(field(batcher, 1, InstanceAt.Q0, 3)).toEqual([20, 0.25, 1]);
        const [a, b] = field(batcher, 1, InstanceAt.MATRIX, 2);
        expect([round(a * WIDTH / 2), round(-b * HEIGHT / 2)]).toEqual([0, 2]);
        // A bar of negative width runs left from its corner.
        expect(field(batcher, 2, InstanceAt.Q0, 4)).toEqual([30, 4, 2, 0.5]);
        expect(corners(batcher, 2)[0]).toEqual([-41.5, 18.5]);
        expect(field(batcher, 3, InstanceAt.Q0, 3)).toEqual([10, -5, 4]);
        expect(field(batcher, 3, InstanceAt.BOX, 4)).toEqual([-2.75, -7.75, 12.75, 2.75]);
    });

    it('fills the whole of its pass, in its pixels, whatever space it\'s in', () => {
        const target = new DrawTarget(16, 8);
        const batcher = built((list) => {
            list.space(Space.WORLD, 3, 0, 0, 3, 7, 7);
            list.fill(rgba(0x000000, 0.5)).alpha(0.5);
            list.target(target);
            list.fill(RED);
            list.endTarget();
        });
        expect(corners(batcher, 0)).toEqual([[0, 0], [WIDTH, 0], [0, HEIGHT], [WIDTH, HEIGHT]]);
        expect(field(batcher, 0, InstanceAt.C0 + 3)).toEqual([0.25]);
        expect(corners(batcher, 1, 16, 8)).toEqual([[0, 0], [16, 0], [0, 8], [16, 8]]);
    });

    it('splits the frame into passes at a target and at a backdrop, which reads the frame so far into the next of its textures', () => {
        const target = new DrawTarget(32, 16, rgba(0x102030, 1));
        const batcher = built((list) => {
            list.fill(rgb(0xd7f0cb));
            list.sprite(IN_ATLAS, 0, 0, 1, 1);
            list.space(Space.WORLD, 1, 0, 0, 1, 0, 0);
            list.target(target);
            list.disc(1, 1, 1, RED);
            list.endTarget();
            list.sprite(target, 0, 0, 64, 32).blend(Blend.MULTIPLY);
            list.backdrop(Effect.GREY, 0.8, 0, 0, 0, rgba(0x404050, 0.5)).alpha(0.5);
            list.disc(1, 1, 1, RED);
        });
        expect(batcher.frameTextures).toBe(2);
        const passes = batcher.passes.slice(0, batcher.passCount).map((pass) => [pass.target === null ? `frame ${pass.frame}` : 'target', pass.clears,
            Array.from(pass.clear, round), pass.width, pass.height, pass.firstBatch, pass.batchCount]);
        expect(passes).toEqual([
            ['frame 0', true, [0, 0, 0, 1], WIDTH, HEIGHT, 0, 1],
            ['target', true, [0.063, 0.125, 0.188, 1], 32, 16, 1, 1],
            ['frame 0', false, [0, 0, 0, 0], WIDTH, HEIGHT, 2, 1],
            ['frame 1', true, [0, 0, 0, 1], WIDTH, HEIGHT, 3, 2],
        ]);
        expect(batches(batcher)).toEqual([
            [Pipeline.QUAD, Blend.NORMAL, 'atlas', 0, 2],
            [Pipeline.QUAD, Blend.NORMAL, 'any', 2, 1],
            [Pipeline.QUAD, Blend.MULTIPLY, 'target', 3, 1],
            [Pipeline.BACKDROP, Blend.NORMAL, 'frame 0', 4, 1],
            [Pipeline.QUAD, Blend.NORMAL, 'any', 5, 1],
        ]);
        // The disc in the target is in the target's own pixels, its clip space the target's.
        expect(corners(batcher, 2, 32, 16)[0]).toEqual([-1.5, -1.5]);
        expect(field(batcher, 4, InstanceAt.KIND)).toEqual([QuadKind.BACKDROP_GREY]);
        expect(field(batcher, 4, InstanceAt.Q0).map(round)).toEqual([0.4]);
        expect(field(batcher, 4, InstanceAt.C0, 4).map(round)).toEqual([0.251, 0.251, 0.314, 0.5]);
    });

    it('tears the frame: fills it with the gap\'s colour, keeping what it read for its halves, each a quad a stretch out from the line and a fringe, kept within the tear\'s box and the frame moved', () => {
        const line = [0, 50, 100, 50, 200, 50];
        const batcher = built((list) => {
            list.space(Space.SCREEN, 1, 0, 0, 1, 0, 0);
            list.backdrop(Effect.TEAR, 0, 0, 0, 0, rgb(0x0b0207)).within(10, 0, 180, 100);
            list.disc(100, 50, 5, RED);
            // The half below the line, moved down 4.6 (to 5 whole pixels, as the canvas draws its copy back), reaching 500 out.
            list.tornHalf(line, 0, 1, 4.6, 500);
            list.tornHalf(line, 0, -1, 4.6, 500);
        });
        expect(field(batcher, 0, InstanceAt.KIND)).toEqual([QuadKind.BACKDROP_TEAR]);
        expect(field(batcher, 0, InstanceAt.C0, 4).map(round)).toEqual([0.043, 0.008, 0.027, 1]);
        expect(batches(batcher)).toEqual([
            [Pipeline.BACKDROP, Blend.NORMAL, 'frame 0', 0, 1],
            [Pipeline.QUAD, Blend.NORMAL, 'any', 1, 1],
            [Pipeline.MESH, Blend.NORMAL, 'frame 0', 0, 24],
            [Pipeline.MESH, Blend.NORMAL, 'frame 0', 24, 24],
        ]);
        // Each within the tear's box and the frame as it's moved: the lower half from 5 pixels down, the upper to 5 pixels short of the bottom.
        const scissors = batcher.batches.slice(0, batcher.batchCount).map((batch) => batch.scissored ? [...batch.scissor] : null);
        expect(scissors).toEqual([null, null, [10, 5, 190, 100], [10, 0, 190, 95]]);
        const vertex = (k : number, at : number, count : number) => Array.from(batcher.vertices.subarray(k * VERTEX_FLOATS + at, k * VERTEX_FLOATS + at + count), round);
        // The first stretch's start, moved down with its half (54.6 on the screen), showing what was 5 pixels up: the frame's (0, 49.6).
        expect(vertex(0, VertexAt.CLIP, 2)).toEqual([-1, -0.092]);
        expect(vertex(0, VertexAt.POINT, 1)).toEqual([1]);
        expect(vertex(0, VertexAt.UV, 2)).toEqual([0, 0.496]);
        // Out 500 along the way to its side, then its fringe: a pixel up from the line, shown not at all.
        expect(vertex(2, VertexAt.CLIP, 2)).toEqual([0, -10.092]);
        expect(vertex(8, VertexAt.CLIP, 2)).toEqual([-1, -0.072]);
        expect(vertex(8, VertexAt.POINT, 1)).toEqual([0]);
        expect(() => built((list) => list.tornHalf(line, 0, 1, 4, 500))).toThrow(/no tear before it/);
        // A backdrop after the tear writes over what it kept.
        expect(() => built((list) => {
            list.backdrop(Effect.TEAR, 0, 0, 0, 0);
            list.backdrop(Effect.GREY, 1, 0, 0, 0);
            list.tornHalf(line, 0, 1, 4, 500);
        })).toThrow(/no tear before it/);
    });

    it('doubles the frame: a copy of it moved by its shift in its units, to whole pixels, faded', () => {
        const batcher = built((list) => {
            list.space(Space.SCREEN, 2, 0, 0, 2, 0, 0);
            list.backdrop(Effect.DOUBLE, 3.3, -1.2, 0.4, 0).alpha(0.5);
        });
        expect(field(batcher, 0, InstanceAt.KIND)).toEqual([QuadKind.BACKDROP_DOUBLE]);
        expect(field(batcher, 0, InstanceAt.Q0, 3).map(round)).toEqual([7, -2, 0.2]);
    });

    it('draws a picture on one side of a line from its box, cropped, kept within the box on the screen', () => {
        const batcher = built((list) => {
            list.sideOf(ALSO_IN_ATLAS, [0, 40, 200, 40], 0, -1, 300, 50, 20, 100, 40).crop(0, 0, 1, 0.5).alpha(0.5);
        });
        expect(batches(batcher)).toEqual([[Pipeline.MESH, Blend.NORMAL, 'atlas', 0, 12]]);
        expect([...batcher.batches[0].scissor]).toEqual([50, 20, 150, 60]);
        const vertex = (k : number, at : number, count : number) => Array.from(batcher.vertices.subarray(k * VERTEX_FLOATS + at, k * VERTEX_FLOATS + at + count), round);
        // The line's start at (0, 40): half way down the box, half a box's width left of it, in the top half of the picture's part of its page.
        expect(vertex(0, VertexAt.UV, 3)).toEqual([0.375, 0.313, 1]);
        expect(vertex(0, VertexAt.INNER, 4)).toEqual([0, 0, 0, 0.5]);
        expect(vertex(0, VertexAt.OUTER, 4)).toEqual([0.5, 0.25, 0.75, 0.375]);
    });

    it('makes a strip of a stretch\'s two halves either side of its middle, each vertex carrying how far across it is and the half width there; a tip is a pair of one point', () => {
        const batcher = built((list) => {
            // Across x from 10 wide (at y 0) to a tip at y 20.
            list.strip([0, 0, 10, 0, 5, 20, 5, 20], RED);
        });
        const vertex = (k : number, at : number, count : number) => lineVertex(batcher, k, at, count);
        expect(batcher.lineCount).toBe(12);
        expect(batcher.vertexCount).toBe(0);
        // The middle at the wide end, then out past its first edge (x 0) by a pixel and a half, then past the tip, across the stretch.
        expect(vertex(0, LineAt.POINT, 3)).toEqual([0, 0, -5]);
        expect(vertex(1, LineAt.POINT, 3)).toEqual([0, 6.5, -5]);
        expect(vertex(1, LineAt.CLIP, 2)).toEqual([-1.015, 1]);
        expect(vertex(2, LineAt.POINT, 3)).toEqual([0, 1.5, 0]);
        expect(vertex(2, LineAt.CLIP, 2).map((n) => Math.round(n * 1000))).toEqual([-965, 600]);
        // The other half goes out past its other edge (x 10).
        expect(vertex(7, LineAt.CLIP, 2)).toEqual([-0.885, 1]);
        // Its colour, straight, as four bytes.
        expect(lineColour(batcher, 0)).toEqual(lineColour(batcher, 11));
    });

    it('keeps every batch but a backdrop\'s and a target\'s within a clip, on the screen and to whole pixels, a picture on one side of a line within both', () => {
        const target = new DrawTarget(32, 16);
        const batcher = built((list) => {
            list.space(Space.SCREEN, 2, 0, 0, 2, 0, 0);
            list.disc(5, 5, 1, RED);
            list.clipTo(10.2, 5, 30, 20);
            list.disc(5, 5, 1, RED);
            list.target(target);
            list.disc(1, 1, 1, RED);
            list.endTarget();
            list.backdrop(Effect.GREY, 1, 0, 0, 0);
            list.sideOf(IN_ATLAS, [0, 10, 100, 10], 0, 1, 100, 30, 0, 40, 40);
            list.unclip();
            list.disc(5, 5, 1, RED);
        });
        const scissors = batcher.batches.slice(0, batcher.batchCount).map((batch) => batch.scissored ? [...batch.scissor] : null);
        expect(scissors).toEqual([null, [20, 10, 81, 50], null, null, [60, 10, 81, 50], null]);
    });

    it('turns a rect about its middle', () => {
        const batcher = built((list) => list.rect(90, 40, 20, 10, RED, Math.PI / 2));
        // 20 across by 10 down, turned a quarter about (100, 45): 10 across by 20 down, its corners padded a pixel and a half.
        const placed = corners(batcher, 0);
        const xs = placed.map((corner) => corner[0]), ys = placed.map((corner) => corner[1]);
        expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([93.5, 106.5, 33.5, 56.5]);
    });

    it('keeps a backdrop to its box in the pass\'s pixels (under its space and pushes), or to more than the whole frame', () => {
        const batcher = built((list) => {
            list.space(Space.SCREEN, 2, 0, 0, 2, 0, 0);
            list.pushAt(10, 5);
            list.backdrop(Effect.GREY, 0.2, 0, 0, 0).within(0, 0, 30, 20);
            list.pop();
            list.backdrop(Effect.GREY, 0.2, 0, 0, 0);
        });
        expect(field(batcher, 0, InstanceAt.BOX, 4)).toEqual([20, 10, 80, 50]);
        expect(field(batcher, 1, InstanceAt.BOX, 4)).toEqual([-1e7, -1e7, 1e7, 1e7]);
        expect(batcher.frameTextures).toBe(3);
    });

    it('lays an ellipse\'s outline out with its dash, gap and offset, solid with none', () => {
        const batcher = built((list) => {
            list.ellipse(5, 5, 30, 14, rgba(0, 0)).outline(3, RED).dash(8, 6, -12);
            list.ellipse(5, 5, 30, 14, RED).outline(3, RED);
        });
        expect(field(batcher, 0, InstanceAt.Q0, 3)).toEqual([30, 14, 3]);
        expect(field(batcher, 0, InstanceAt.Q1, 3)).toEqual([8, 6, -12]);
        expect(field(batcher, 1, InstanceAt.Q1, 3)).toEqual([0, 0, 0]);
    });

    it('makes a fan\'s triangles from its middle, each vertex carrying its distance from the middle, and a ribbon\'s stretches and rounds', () => {
        const batcher = built((list) => {
            list.fan(100, 50, 40, [140, 50, 100, 90, 60, 50], rgba(0xffff00, 0.5), rgba(0xffff00, 0)).alpha(0.5);
            list.ribbon([0, 0, 10, 0], 4, RED);
        });
        const vertex = (k : number, at : number, count : number) => Array.from(batcher.vertices.subarray(k * VERTEX_FLOATS + at, k * VERTEX_FLOATS + at + count), round);
        expect(batcher.vertexCount).toBe(6);
        expect(batcher.lineCount).toBe(12 + 2 * 4 * 3);
        // The middle, then the first point: its clip space place, and its offset from the middle.
        expect(vertex(0, VertexAt.CLIP, 5)).toEqual([0, 0, 0, 0, 40]);
        expect(vertex(1, VertexAt.CLIP, 5)).toEqual([0.4, 0, 40, 0, 40]);
        expect(vertex(5, VertexAt.POINT, 2)).toEqual([-40, 0]);
        expect(vertex(0, VertexAt.INNER, 4)).toEqual([1, 1, 0, 0.25]);
        expect(vertex(0, VertexAt.OUTER, 4)).toEqual([1, 1, 0, 0]);
        // A ribbon's stretch, in two halves from its line: out past its half width by a pixel and a half, carrying how far across it is; its half width as a negative reach.
        const line = (k : number, at : number, count : number) => lineVertex(batcher, k, at, count);
        expect(line(0, LineAt.POINT, 3)).toEqual([0, 0, -2]);
        expect(line(1, LineAt.POINT, 3)).toEqual([0, 3.5, -2]);
        expect(line(1, LineAt.CLIP, 2)).toEqual([-1, 0.93]);
        expect(line(12, LineAt.POINT, 2)).toEqual([0, 0]);
        // Its colour: red, whole, as four bytes, on every vertex.
        expect(lineColour(batcher, 0)).toEqual([255, 0, 0, 255]);
        expect(lineColour(batcher, 35)).toEqual([255, 0, 0, 255]);
    });

    it('meets a ribbon\'s stretches at the mitre on a join\'s inner side, so it is drawn once there, but where the mitre reaches back past half a stretch', () => {
        const batcher = built((list) => {
            // Right, then down: the inner side is the stretches' left (+y on the first, -x on the second), out 2 + 1.5.
            list.ribbon([0, 0, 10, 0, 10, 10], 4, RED);
            // A hairpin of short stretches: no mitre, the quads end square and overlap.
            list.ribbon([0, 0, 4, 0, 0, 1], 4, RED);
        });
        const place = (k : number) => lineVertex(batcher, k, LineAt.CLIP, 2);
        // The first stretch's b-left (its third vertex) and the second's a-left (its first) are the mitre, (6.5, 3.5), in clip space.
        // Each stretch is two halves either side of its line, six vertices each, its left half first: a, a's corner, b's corner; a, b's corner, b.
        expect(place(2)).toEqual([-0.935, 0.93]);
        expect(place(13)).toEqual([-0.935, 0.93]);
        expect(place(5)).toEqual([-0.9, 1]);
        // On the outer side each stretch ends square, the round filling between from the point: (10, -3.5) and (13.5, 0).
        expect(place(8)).toEqual([-0.9, 1.07]);
        expect(place(19)).toEqual([-0.865, 1]);
        // The hairpin starts after the first's 24 stretch vertices and its rounds (two ends of four triangles, a quarter-turn join of two): its b-left square at (4, 3.5).
        const hairpin = 24 + 2 * 4 * 3 + 2 * 3;
        expect(place(hairpin + 2)).toEqual([-0.96, 0.93]);
    });

    it('makes a fan of a picture: a triangle to each stretch of its outline, closing back to the first, and a pixel\'s fringe outside each, fading out', () => {
        const outline = [140, 50, 100, 90, 60, 50, 100, 10];
        const batcher = built((list) => {
            list.fanOf(ALSO_IN_ATLAS, 100, 50, outline, 60, 10, 80, 80).alpha(0.5);
            list.fanOf(IN_ATLAS, 100, 50, outline, 60, 10, 80, 80);
        });
        const vertex = (k : number, at : number, count : number) => Array.from(batcher.vertices.subarray(k * VERTEX_FLOATS + at, k * VERTEX_FLOATS + at + count), round);
        // Four stretches, each a triangle and a fringe of two; batched by the picture's texture.
        expect(batcher.vertexCount).toBe(2 * 4 * 9);
        expect(batches(batcher)).toEqual([[Pipeline.MESH, Blend.NORMAL, 'atlas', 0, 72]]);
        // The middle: in the middle of the picture's part of its page (layer 1, a quarter from (0.5, 0.25)), wholly shown, its reach 0.
        expect(vertex(0, VertexAt.CLIP, 8)).toEqual([0, 0, 1, 0, 0, 0.625, 0.375, 1]);
        expect(vertex(0, VertexAt.INNER, 4)).toEqual([0, 0, 0, 0.5]);
        expect(vertex(0, VertexAt.OUTER, 4)).toEqual([0.5, 0.25, 0.75, 0.5]);
        // The first stretch, from (140, 50) at the box's right edge to (100, 90) at its bottom.
        expect(vertex(1, VertexAt.UV, 2)).toEqual([0.75, 0.375]);
        expect(vertex(2, VertexAt.UV, 2)).toEqual([0.625, 0.5]);
        // The last closes back to the first point.
        expect(vertex(27 + 2, VertexAt.CLIP, 2)).toEqual(vertex(1, VertexAt.CLIP, 2));
        // Its fringe: the stretch's ends wholly shown, then a pixel outward (away from the middle), shown not at all.
        expect(vertex(3, VertexAt.POINT, 1)).toEqual([1]);
        expect(vertex(5, VertexAt.POINT, 1)).toEqual([0]);
        const out = vertex(5, VertexAt.CLIP, 2), on = vertex(3, VertexAt.CLIP, 2);
        expect(Math.hypot((out[0] - on[0]) * WIDTH / 2, (out[1] - on[1]) * HEIGHT / 2)).toBeCloseTo(1, 1);
        expect(out[0] > on[0] && out[1] < on[1]).toBe(true);
    });

    it('marks a data picture drawn as a sprite as straight, for the shader to premultiply', () => {
        const batcher = built((list) => {
            list.sprite(MASK, 0, 0, 10, 10);
            list.sprite(IN_ATLAS, 0, 0, 10, 10);
        });
        expect(field(batcher, 0, InstanceAt.C2)).toEqual([1]);
        expect(field(batcher, 1, InstanceAt.C2)).toEqual([0]);
    });

    it('reuses its arrays from frame to frame, growing them as a frame needs', () => {
        const list = new DrawList();
        for (let i = 0; i < 1000; i++) list.sprite(IN_ATLAS, i, 0, 1, 1);
        const batcher = new Batcher();
        const finder = new Finder();
        batcher.build(list, WIDTH, HEIGHT, finder);
        expect(batcher.instanceCount).toBe(1000);
        expect(batches(batcher)).toEqual([[Pipeline.QUAD, Blend.NORMAL, 'atlas', 0, 1000]]);
        const grown = batcher.instances;
        list.reset();
        list.disc(0, 0, 1, RED);
        batcher.build(list, WIDTH, HEIGHT, finder);
        expect(batcher.instances).toBe(grown);
        expect(batcher.instanceCount).toBe(1);
        expect(batcher.passCount).toBe(1);
    });
});
