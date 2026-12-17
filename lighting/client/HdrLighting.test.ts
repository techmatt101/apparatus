import { describe, expect, it } from 'vitest';
import { fakeGpuDevice } from '../../client/testing/fakeGpu';
import { drawLog } from '../../client/testing/drawLog';
import { Blend } from '../../client/render/draw/Blend';
import { DataFormat, DataPicture } from '../../client/render/draw/DataPicture';
import { DrawList } from '../../client/render/draw/DrawList';
import { Space } from '../../client/render/draw/Space';
import type { PlaneSource } from '../../client/render/Texture';
import { GpuExecutor } from '../../client/render/gpu/GpuExecutor';
import type { GreyLook } from '../../client/render/gpu/GreyLook';
import { HdrLighting, type HdrLightingOptions } from './HdrLighting';
import { LIGHT_FLOATS, LightAt } from '../contract/lightLayout';
import type { LightFrame } from './LightFrame';

const WIDTH = 200, HEIGHT = 100;
const GREY : GreyLook = { weights: [0.3, 0.6, 0.1], shade: 1, backing: 0, tint: [0, 0, 0] };
const IDS = { lightStep: 11, compositeStep: 12, litLook: 13, inSightLook: 14 };
const OPTIONS : HdrLightingOptions = {
    memoryQuadSize: 672, rememberedBrightness: 0.12, outOfViewLighting: 0.25, exposure: 1.5, contrast: 1.6, brightestLighting: 1.6,
    nearShadowSoftness: 0.1, farShadowSoftness: 10, softestShadowDistance: 500, normalMapStrength: 0.7, lightHeight: 60, mostLights: 96,
};
const FALLOFF = { width: 100, height: 100 } as unknown as PlaneSource;
const WHITE = new DataPicture(1, 1);

/** A frame of three lights (the second glows; the first casts shadows), their fans and a remembered chunk, in one buffer. */
function threeLights(fanVersion = 1) : LightFrame {
    const f32 = new Float32Array(256), u32 = new Uint32Array(f32.buffer);
    const lights = 0;
    for (let i = 0; i < 3; i++) {
        f32[lights + i * LIGHT_FLOATS + LightAt.RADIUS] = 100;
        f32[lights + i * LIGHT_FLOATS + LightAt.INTENSITY] = 1;
    }
    f32[lights + LIGHT_FLOATS + LightAt.GLOW] = 0.5;
    const fanOffset = 60, shadowOffset = 90, firsts = 120, counts = 124, shadowFirsts = 128, shadowCounts = 132, memoryOrigin = 140;
    // Fans of 6, 3 and 0 vertices; the first light's 3 shadow vertices.
    u32.set([0, 6, 9], firsts);
    u32.set([6, 3, 0], counts);
    u32[shadowCounts] = 3;
    const mask = new DataPicture(4, 4, { format: DataFormat.R8, pixels: () => new Uint8Array(16), version: () => 1 });
    return {
        f32, u32, lightOffset: lights, lightCount: 3, hasGlow: true,
        fanOffset, fanFloats: 18, fanVersion, fanFirstOffset: firsts, fanCountOffset: counts,
        shadowOffset, shadowFloats: 6, shadowFirstOffset: shadowFirsts, shadowCountOffset: shadowCounts,
        memoryCount: 1, memoryOriginOffset: memoryOrigin, memoryMask: () => mask,
        viewLeft: 10.5, viewTop: -3.25, zoom: 1, focusX: 50, focusY: 40,
    };
}

function lit() {
    const fake = fakeGpuDevice(WIDTH, HEIGHT);
    const executor = new GpuExecutor(fake.device, GREY);
    const lighting = new HdrLighting(OPTIONS, FALLOFF, IDS);
    lighting.install(executor);
    return { fake, executor, lighting };
}

/** A frame as a top-down game draws it lit: the light first, the lit sprites, the composite, then what's added over it. */
function litFrame(lighting : HdrLighting, frame : LightFrame, isLit : boolean) : DrawList {
    const list = new DrawList();
    list.space(Space.WORLD, 1, 0, 0, 1, -10, 3);
    lighting.light(list, frame, isLit);
    list.sprite(WHITE, 0, 0, 10, 10).look(IDS.litLook);
    list.sprite(WHITE, 20, 0, 10, 10).look(isLit ? IDS.inSightLook : IDS.litLook);
    if (isLit) lighting.composite(list, frame);
    list.sprite(WHITE, 40, 0, 10, 10).look(isLit ? IDS.inSightLook : IDS.litLook).blend(Blend.ADD);
    return list;
}

describe('HdrLighting', () => {
    it('lights into its own targets first, the sprites lit by them, the composite onto the frame, then what is added over', () => {
        const { fake, executor, lighting } = lit();
        fake.gpu.clear();
        executor.play(litFrame(lighting, threeLights(), true), WIDTH, HEIGHT);
        const passes = fake.gpu.passes.map((pass) => `${pass.label}: ${pass.colours.map((colour) => `${colour.texture} ${colour.load}`).join(', ')}${pass.stencil === null ? '' : ' + stencil'}`);
        expect(passes).toMatchInlineSnapshot(`
          [
            "hdr light: hdr light clear, hdr light glow clear + stencil",
            "hdr blur across: hdr blurred across clear, hdr blurred across glow clear",
            "hdr blur down: hdr soft light clear, hdr soft light glow clear",
            ": canvas 0 clear",
            "hdr composite: canvas 0 load",
            ": canvas 0 load",
          ]
        `);
        const draws = fake.gpu.draws.map((draw) => `${draw.pass} ${draw.pipeline} ${draw.vertexCount}@${draw.firstVertex}#${draw.firstInstance} s${draw.stencilReference}`);
        expect(draws).toEqual([
            '0 hdr memory 6@0#0 s0',
            '0 hdr shadow 3@0#0 s1',
            '0 hdr brightness 6@0#0 s1',
            '0 hdr brightness 3@6#1 s2',
            '0 hdr glow 3@6#1 s3',
            '1 hdr blur across 3@0#0 s0',
            '2 hdr blur down 3@0#0 s0',
            '3 hdr sprite fragmentMain 4@0#0 s0',
            '3 hdr sprite fragmentInSight 4@0#1 s0',
            '4 hdr shade 3@0#0 s0',
            '4 hdr warm glow 3@0#0 s0',
            '5 hdr sprite fragmentInSight 4@0#2 s0',
        ]);
        expect(lighting.drawCalls).toBe(9);
    });

    it('writes the camera with whole pixels of the view, and copies fans again only when their version moves on', () => {
        const { fake, executor, lighting } = lit();
        // The falloff picture copied as it is, straight.
        expect(fake.gpu.writes.filter((write) => write.target === 'hdr falloff').map((write) => write.isPremultiplied)).toEqual([false]);
        const frame = threeLights(4);
        fake.gpu.clear();
        executor.play(litFrame(lighting, frame, true), WIDTH, HEIGHT);
        const written = () => fake.gpu.writes.filter((write) => write.method === 'writeBuffer').map((write) => write.target);
        expect(written()).toEqual(expect.arrayContaining(['hdr lights', 'hdr fans', 'hdr shadows', 'hdr memory', 'hdr camera']));
        fake.gpu.clear();
        executor.play(litFrame(lighting, frame, true), WIDTH, HEIGHT);
        expect(written()).not.toContain('hdr fans');
        fake.gpu.clear();
        executor.play(litFrame(lighting, threeLights(5), true), WIDTH, HEIGHT);
        expect(written()).toContain('hdr fans');
    });

    it('draws no light with lighting off: the frame alone, every sprite by the lit look with no lights', () => {
        const { fake, executor, lighting } = lit();
        fake.gpu.clear();
        const list = litFrame(lighting, threeLights(), false);
        executor.play(list, WIDTH, HEIGHT);
        expect(fake.gpu.passes).toHaveLength(1);
        expect(fake.gpu.pipelinesDrawn()).toEqual(['hdr sprite fragmentMain', 'hdr sprite fragmentMain']);
        expect(drawLog(list)[1]).toBe('custom 11 hdr light off');
    });

    it('is made again on a new device after a loss, and draws as before', () => {
        const { fake, executor, lighting } = lit();
        fake.loseDevice();
        fake.gpu.clear();
        executor.play(litFrame(lighting, threeLights(), true), WIDTH, HEIGHT);
        expect(fake.gpu.pipelinesDrawn()).toContain('hdr brightness');
        expect(fake.gpu.pipelinesDrawn()).toContain('hdr shade');
    });

    it('pins what it draws in the draw log', () => {
        const { lighting } = lit();
        expect(drawLog(litFrame(lighting, threeLights(), true)).filter((line) => line.startsWith('custom'))).toEqual([
            'custom 11 hdr light 3 lights, 9 fan and 3 shadow vertices, 1 remembered, glow true',
            'custom 12 hdr composite, glow true',
        ]);
    });
});
