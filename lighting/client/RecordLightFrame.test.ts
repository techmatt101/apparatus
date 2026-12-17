import { describe, expect, it } from 'vitest';
import { fakeGpuDevice } from '../../client/testing/fakeGpu';
import { DataFormat, DataPicture } from '../../client/render/draw/DataPicture';
import { DrawList } from '../../client/render/draw/DrawList';
import { Space } from '../../client/render/draw/Space';
import type { PlaneSource } from '../../client/render/Texture';
import { GpuExecutor } from '../../client/render/gpu/GpuExecutor';
import type { GreyLook } from '../../client/render/gpu/GreyLook';
import { HdrLighting, type HdrLightingOptions } from './HdrLighting';
import { type MemoryMaskPictures, RecordLightFrame } from './RecordLightFrame';
import { LIGHT_FLOATS, LightAt } from '../contract/lightLayout';
import { LightFrameRecord } from '../contract/LightFrameRecord';

const WIDTH = 200, HEIGHT = 100;
const GREY : GreyLook = { weights: [0.3, 0.6, 0.1], shade: 1, backing: 0, tint: [0, 0, 0] };
const IDS = { lightStep: 11, compositeStep: 12, litLook: 13, inSightLook: 14 };
const OPTIONS : HdrLightingOptions = {
    memoryQuadSize: 672, rememberedBrightness: 0.12, outOfViewLighting: 0.25, exposure: 1.5, contrast: 1.6, brightestLighting: 1.6,
    nearShadowSoftness: 0.1, farShadowSoftness: 10, softestShadowDistance: 500, normalMapStrength: 0.7, lightHeight: 60, mostLights: 96,
};
const FALLOFF = { width: 100, height: 100 } as unknown as PlaneSource;
const MASK_SIZE = 4;

/** A game's mask pictures: one per mask id, over the record's bytes, its version the record's. */
class GameMasks implements MemoryMaskPictures {
    readonly asked : number[] = [];
    readonly #pictures = new Map<number, DataPicture>();
    #bytes : Uint8Array = new Uint8Array(0);
    #version = 0;

    memoryMask(record : LightFrameRecord, i : number) : DataPicture {
        const id = record.u32[record.memoryIdOffset + i];
        this.asked.push(id);
        this.#bytes = record.memoryMasks[i];
        this.#version = record.u32[record.memoryVersionOffset + i];
        let picture = this.#pictures.get(id);
        if (picture === undefined) {
            picture = new DataPicture(record.memorySize, record.memorySize, { format: DataFormat.R8, pixels: () => this.#bytes, version: () => this.#version });
            this.#pictures.set(id, picture);
        }
        return picture;
    }
}

/** Two lights (the second glows; the first casts a shadow), their fans and one remembered chunk, as the sim's builder lays them out. */
function twoLights() : LightFrameRecord {
    const record = new LightFrameRecord();
    const f32 = record.f32, u32 = record.u32;
    for (let i = 0; i < 2; i++) {
        f32[record.lightOffset + i * LIGHT_FLOATS + LightAt.RADIUS] = 100;
        f32[record.lightOffset + i * LIGHT_FLOATS + LightAt.INTENSITY] = 1;
    }
    f32[record.lightOffset + LIGHT_FLOATS + LightAt.GLOW] = 0.5;
    record.lightCount = 2;
    record.hasGlow = true;
    u32.set([0, 6], record.fanFirstOffset);
    u32.set([6, 3], record.fanCountOffset);
    record.fanFloats = 18;
    record.fanVersion = 1;
    record.shadowOffset = record.fanOffset + record.fanFloats;
    u32.set([0, 3], record.shadowFirstOffset);
    u32.set([3, 0], record.shadowCountOffset);
    record.shadowFloats = 6;
    record.memoryCount = 1;
    record.memorySize = MASK_SIZE;
    record.memoryMasks.push(new Uint8Array(MASK_SIZE * MASK_SIZE));
    u32[record.memoryIdOffset] = 7;
    u32[record.memoryVersionOffset] = 2;
    record.viewLeft = 10.5;
    record.viewTop = -3.25;
    record.focusX = 50;
    record.focusY = 40;
    return record;
}

describe('RecordLightFrame', () => {
    it('reads a record where it lies, the masks\' pictures the game\'s', () => {
        const record = twoLights(), masks = new GameMasks();
        const frame = new RecordLightFrame(record, masks);
        expect([frame.f32, frame.u32]).toEqual([record.f32, record.u32]);
        expect(frame.f32).toBe(record.f32);
        expect([frame.lightCount, frame.hasGlow, frame.fanFloats, frame.fanVersion, frame.shadowOffset, frame.shadowFloats, frame.memoryCount])
            .toEqual([2, true, 18, 1, record.fanOffset + 18, 6, 1]);
        expect([frame.viewLeft, frame.viewTop, frame.zoom, frame.focusX, frame.focusY]).toEqual([10.5, -3.25, 1, 50, 40]);
        const picture = frame.memoryMask(0);
        expect(masks.asked).toEqual([7]);
        expect([picture.width, picture.height]).toEqual([MASK_SIZE, MASK_SIZE]);
        const next = twoLights();
        next.lightCount = 1;
        frame.read(next);
        expect(frame.lightCount).toBe(1);
    });

    it('is drawn by HdrLighting as a frame of its own would be', () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        const lighting = new HdrLighting(OPTIONS, FALLOFF, IDS);
        lighting.install(executor);
        const frame = new RecordLightFrame(twoLights(), new GameMasks());
        const list = new DrawList();
        list.space(Space.WORLD, 1, 0, 0, 1, -10, 3);
        lighting.light(list, frame, true);
        lighting.composite(list, frame);
        fake.gpu.clear();
        executor.play(list, WIDTH, HEIGHT);
        const draws = fake.gpu.draws.map((draw) => `${draw.pass} ${draw.pipeline} ${draw.vertexCount}@${draw.firstVertex}#${draw.firstInstance} s${draw.stencilReference}`);
        expect(draws).toEqual([
            '0 hdr memory 6@0#0 s0',
            '0 hdr shadow 3@0#0 s1',
            '0 hdr brightness 6@0#0 s1',
            '0 hdr brightness 3@6#1 s2',
            '0 hdr glow 3@6#1 s2',
            '1 hdr blur across 3@0#0 s0',
            '2 hdr blur down 3@0#0 s0',
            '3 hdr shade 3@0#0 s0',
            '3 hdr warm glow 3@0#0 s0',
        ]);
        const written = fake.gpu.writes.filter((write) => write.method === 'writeBuffer').map((write) => write.target);
        expect(written).toEqual(expect.arrayContaining(['hdr lights', 'hdr fans', 'hdr shadows', 'hdr memory', 'hdr camera']));
    });
});
