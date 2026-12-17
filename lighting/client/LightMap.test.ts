import { describe, expect, it } from 'vitest';
import { fakeGpuDevice } from '../../client/testing/fakeGpu';
import { drawLog } from '../../client/testing/drawLog';
import { Blend } from '../../client/render/draw/Blend';
import { rgb } from '../../client/render/draw/colour';
import { DataPicture } from '../../client/render/draw/DataPicture';
import { DrawList, type Picture } from '../../client/render/draw/DrawList';
import { Space } from '../../client/render/draw/Space';
import type { PlaneSource } from '../../client/render/Texture';
import { GpuExecutor } from '../../client/render/gpu/GpuExecutor';
import type { GreyLook } from '../../client/render/gpu/GreyLook';
import { HdrLighting } from './HdrLighting';
import type { Lighting } from './Lighting';
import { LightMap, type LightMapOptions } from './LightMap';
import { LIGHT_FLOATS, LightAt } from '../contract/lightLayout';
import type { LightFrame } from './LightFrame';

const WIDTH = 200, HEIGHT = 100;
const GREY : GreyLook = { weights: [0.3, 0.6, 0.1], shade: 1, backing: 0, tint: [0, 0, 0] };
const OPTIONS : LightMapOptions = { darkness: rgb(0x101020), texel: 4, lightBlend: Blend.ADD, mostLights: 96, drawsUnfannedWhole: false };
const VIEW = { width: WIDTH, height: HEIGHT };
const WHITE = new DataPicture(1, 1);
const POOL = new DataPicture(2, 2);

/** Writes a fan of triangles from (x, y) round `points` (x, y pairs) into `f32` from `at`, as the sim's `fanTriangles` does; returns its vertex count. */
function fan(f32 : Float32Array, at : number, x : number, y : number, points : readonly number[]) : number {
    let next = at;
    for (let k = 0; k < points.length; k += 2) {
        const following = (k + 2) % points.length;
        f32.set([x, y, points[k], points[k + 1], points[following], points[following + 1]], next);
        next += 6;
    }
    return (next - at) / 2;
}

/**
 * A frame of three lights: a white one with a square fan round (50, 40); a red one that glows green, a triangle's fan round
 * (120, 40); and a blue one with no fan. The view's top left is (10.5, -3.25) at zoom 2.
 */
function threeLights(intensity = 1) : LightFrame {
    const f32 = new Float32Array(512), u32 = new Uint32Array(f32.buffer);
    const light = (i : number, x : number, y : number, radius : number, red : number, green : number, blue : number) => {
        const at = i * LIGHT_FLOATS;
        f32[at + LightAt.CENTRE_X] = x;
        f32[at + LightAt.CENTRE_Y] = y;
        f32[at + LightAt.RADIUS] = radius;
        f32[at + LightAt.INTENSITY] = intensity;
        f32.set([red, green, blue], at + LightAt.RED);
    };
    light(0, 50, 40, 30, 1, 1, 1);
    light(1, 120, 40, 20, 1, 0, 0);
    light(2, 80, 10, 10, 0, 0, 1);
    f32[LIGHT_FLOATS + LightAt.GLOW] = 0.5;
    f32.set([0, 1, 0], LIGHT_FLOATS + LightAt.GLOW_RED);
    const fanOffset = 100, firsts = 300, counts = 304;
    const square = fan(f32, fanOffset, 50, 40, [20, 10, 80, 10, 80, 70, 20, 70]);
    const triangle = fan(f32, fanOffset + square * 2, 120, 40, [120, 20, 140, 60, 100, 60]);
    u32.set([0, square, square + triangle], firsts);
    u32.set([square, triangle, 0], counts);
    return {
        f32, u32, lightOffset: 0, lightCount: 3, hasGlow: true,
        fanOffset, fanFloats: (square + triangle) * 2, fanVersion: 1, fanFirstOffset: firsts, fanCountOffset: counts,
        shadowOffset: 0, shadowFloats: 0, shadowFirstOffset: 308, shadowCountOffset: 312,
        memoryCount: 0, memoryOriginOffset: 0, memoryMask: () => WHITE,
        viewLeft: 10.5, viewTop: -3.25, zoom: 2, focusX: 50, focusY: 40,
    };
}

/** A frame as a top-down game draws it lit, whichever tier: the light first, the sprites by its looks, the composite, then what's added over it. */
function litFrame(lighting : Lighting, frame : LightFrame, isLit : boolean) : DrawList {
    const list = new DrawList();
    list.space(Space.WORLD, 2, 0, 0, 2, -20, 6);
    lighting.light(list, frame, isLit);
    list.sprite(WHITE, 0, 0, 10, 10).look(lighting.ids.litLook);
    list.sprite(WHITE, 20, 0, 10, 10).look(isLit ? lighting.ids.inSightLook : lighting.ids.litLook);
    if (isLit) lighting.composite(list, frame);
    list.sprite(WHITE, 40, 0, 10, 10).blend(Blend.ADD);
    return list;
}

describe('LightMap', () => {
    it('draws the darkness, every fan added into it, the map multiplied over the frame, then the glows', () => {
        const lighting = new LightMap(OPTIONS, VIEW);
        expect(drawLog(litFrame(lighting, threeLights(), true))).toEqual([
            'space world 2,0,0,2,-20,6',
            // The map from (8, -4), whole texels of the world, over the view's 100 by 50 world pixels and a pixel more.
            'target 32,32',
            'push 0.25,0,0,0.25,-2,1',
            'fan 50,40,30 [20,10,80,10,80,70,20,70,20,10] #ffffff rgba(255, 255, 255, 0) b=add',
            'fan 120,40,20 [120,20,140,60,100,60,120,20] #ff0000 rgba(255, 0, 0, 0) b=add',
            'pop',
            'end target',
            'sprite data 1x1 4b95f515 0,0,10,10',
            'sprite data 1x1 4b95f515 20,0,10,10',
            'sprite target 32x32 8,-4,108,56 crop=0,0,0.8438,0.4375 b=multiply',
            'fan 120,40,20 [120,20,140,60,100,60,120,20] #00ff00 rgba(0, 255, 0, 0) a=0.5 b=add',
            'sprite data 1x1 4b95f515 40,0,10,10 b=add',
        ]);
        expect(lighting.map.clear).toBe(OPTIONS.darkness);
    });

    it('draws nothing with lighting off, and its sprites as they are', () => {
        const lighting = new LightMap(OPTIONS, VIEW);
        const list = litFrame(lighting, threeLights(), false);
        expect(drawLog(list)).toEqual([
            'space world 2,0,0,2,-20,6',
            'sprite data 1x1 4b95f515 0,0,10,10',
            'sprite data 1x1 4b95f515 20,0,10,10',
            'sprite data 1x1 4b95f515 40,0,10,10 b=add',
        ]);
        // A composite said after an unlit light draws nothing either.
        lighting.composite(list, threeLights());
        expect(list.count).toBe(4);
    });

    it('fades a light by its intensity, laid over as the taste says, and draws a light with no fan whole when asked', () => {
        const lighting = new LightMap({ ...OPTIONS, lightBlend: Blend.NORMAL, drawsUnfannedWhole: true, mostLights: 3 }, VIEW);
        const lines = drawLog(litFrame(lighting, threeLights(0.4), true));
        expect(lines.filter((line) => line.startsWith('fan') || line.startsWith('shape'))).toEqual([
            'fan 50,40,30 [20,10,80,10,80,70,20,70,20,10] #ffffff rgba(255, 255, 255, 0) a=0.4',
            'fan 120,40,20 [120,20,140,60,100,60,120,20] #ff0000 rgba(255, 0, 0, 0) a=0.4',
            'shape glow 80,10,10,0,-1,1 #0000ff rgba(0, 0, 0, 0) rgba(0, 0, 255, 0) a=0.4',
            'fan 120,40,20 [120,20,140,60,100,60,120,20] #00ff00 rgba(0, 255, 0, 0) a=0.2 b=add',
        ]);
    });

    it('leaves out lights past the most it draws', () => {
        const lighting = new LightMap({ ...OPTIONS, mostLights: 1 }, VIEW);
        expect(drawLog(litFrame(lighting, threeLights(), true)).filter((line) => line.startsWith('fan'))).toEqual([
            'fan 50,40,30 [20,10,80,10,80,70,20,70,20,10] #ffffff rgba(255, 255, 255, 0) b=add',
        ]);
    });

    it("lays a game's pictures of pools clipped to the fans, and its own drawing under and over the lights", () => {
        const lighting = new LightMap({ ...OPTIONS, drawsUnfannedWhole: true }, VIEW);
        lighting.pools = { poolOf: (f32, at) : Picture | null => f32[at + LightAt.RED] > 0 ? POOL : null };
        lighting.layers = {
            underLights: (list) => list.fill(rgb(0x808080)),
            overLights: (list) => list.disc(90, 30, 5, rgb(0xffffff)),
        };
        const lines = drawLog(litFrame(lighting, threeLights(), true));
        expect(lines.slice(lines.indexOf('push 0.25,0,0,0.25,-2,1'), lines.indexOf('end target'))).toEqual([
            'push 0.25,0,0,0.25,-2,1',
            'fill #808080',
            'fan of data 2x2 69691905 50,40 [20,10,80,10,80,70,20,70] box=20,10,60,60 b=add',
            'fan of data 2x2 69691905 120,40 [120,20,140,60,100,60] box=100,20,40,40 b=add',
            'shape glow 80,10,10,0,-1,1 #0000ff rgba(0, 0, 0, 0) rgba(0, 0, 255, 0) b=add',
            'shape disc 90,30,5 #ffffff',
            'pop',
        ]);
    });

    it('keeps its map to whole texels of the world, and only ever grows it', () => {
        const lighting = new LightMap(OPTIONS, { width: 400, height: 300 });
        const frame = { ...threeLights(), viewLeft: 37.9, viewTop: 5, zoom: 1 };
        const lines = drawLog(litFrame(lighting, frame, true));
        expect(lines[1]).toBe('target 128,96');
        expect(lines[2]).toBe('push 0.25,0,0,0.25,-9,-1');
        expect(lines.find((line) => line.includes('b=multiply'))).toBe('sprite target 128x96 36,4,408,308 crop=0,0,0.7969,0.8021 b=multiply');
        expect(drawLog(litFrame(lighting, { ...frame, zoom: 4 }, true))[1]).toBe('target 128,96');
    });

    it('plays on the executor with its own pipelines alone: the map, the frame, and the map multiplied in', () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        const lighting = new LightMap(OPTIONS, VIEW);
        lighting.install(executor);
        fake.gpu.clear();
        executor.play(litFrame(lighting, threeLights(), true), WIDTH, HEIGHT);
        const passes = fake.gpu.passes.map((pass) => pass.colours.map((colour) => colour.load).join(', '));
        expect(passes.length).toBeGreaterThanOrEqual(2);
        expect(fake.gpu.pipelinesDrawn().some((pipeline) => pipeline.startsWith('hdr'))).toBe(false);
    });
});

describe('Lighting', () => {
    it('is either tier, called the same way: a game switches tier by making the other', () => {
        const tiers : Lighting[] = [
            new HdrLighting({
                memoryQuadSize: 672, rememberedBrightness: 0.12, outOfViewLighting: 0.25, exposure: 1.5, contrast: 1.6, brightestLighting: 1.6,
                nearShadowSoftness: 0.1, farShadowSoftness: 10, softestShadowDistance: 500, normalMapStrength: 0.7, lightHeight: 60, mostLights: 96,
            }, { width: 1, height: 1 } as unknown as PlaneSource, { lightStep: 11, compositeStep: 12, litLook: 13, inSightLook: 14 }),
            new LightMap(OPTIONS, VIEW),
        ];
        const looks = tiers.map((tier) => drawLog(litFrame(tier, threeLights(), true)).filter((line) => line.startsWith('sprite data')));
        expect(looks).toEqual([
            ['sprite data 1x1 4b95f515 0,0,10,10 look=13', 'sprite data 1x1 4b95f515 20,0,10,10 look=14', 'sprite data 1x1 4b95f515 40,0,10,10 b=add'],
            ['sprite data 1x1 4b95f515 0,0,10,10', 'sprite data 1x1 4b95f515 20,0,10,10', 'sprite data 1x1 4b95f515 40,0,10,10 b=add'],
        ]);
    });
});
