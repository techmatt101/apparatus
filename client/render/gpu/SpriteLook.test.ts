import { describe, expect, it } from 'vitest';
import { fakeGpuDevice } from '../../testing/fakeGpu';
import { Blend } from '../draw/Blend';
import { rgb } from '../draw/colour';
import { DrawList } from '../draw/DrawList';
import { DataPicture } from '../draw/DataPicture';
import { DrawTarget, TargetFormat } from '../draw/DrawTarget';
import { Space } from '../draw/Space';
import { Batcher, InstanceAt, INSTANCE_FLOATS, type PictureFinder } from './Batcher';
import { GpuExecutor } from './GpuExecutor';
import type { GreyLook } from './GreyLook';
import type { LookLayouts, SpriteLook } from './SpriteLook';

const WIDTH = 200, HEIGHT = 100;
const LIT = 1;
const GREY : GreyLook = { weights: [0.3, 0.6, 0.1], shade: 1, backing: 0, tint: [0, 0, 0] };
const PICTURE = new DataPicture(2, 2);
const FINDER : PictureFinder = { find: (_picture, spot) => {
    spot.binding = PICTURE;
    return true;
}, findMask: () => ({}) };

/** A look that writes down what it was asked. */
class Lit implements SpriteLook {
    readonly setups : LookLayouts[] = [];
    readonly asked : string[] = [];
    binds = 0;

    setup(_device : GPUDevice, layouts : LookLayouts) {
        this.setups.push(layouts);
    }

    pipeline(blend : Blend, format : GPUTextureFormat, stencil : boolean) : GPURenderPipeline {
        this.asked.push(`${Blend[blend]} ${format}${stencil ? ' stencil' : ''}`);
        return { label: `lit ${Blend[blend]}` } as GPURenderPipeline;
    }

    bind() {
        this.binds++;
    }
}

describe('a sprite\'s look', () => {
    it('breaks a batch where it changes, and every sprite carries which way it\'s turned on the frame', () => {
        const list = new DrawList();
        list.space(Space.WORLD, 2, 0, 0, 2, 0, 0);
        list.sprite(PICTURE, 0, 0, 10, 10);
        list.sprite(PICTURE, 0, 0, 10, 10).look(LIT).turn(Math.PI / 2);
        list.sprite(PICTURE, 0, 0, 10, 10).look(LIT);
        const batcher = new Batcher();
        batcher.build(list, WIDTH, HEIGHT, FINDER);
        expect(batcher.batches.slice(0, batcher.batchCount).map((batch) => [batch.look, batch.count])).toEqual([[0, 1], [LIT, 2]]);
        const turn = (k : number) => [...batcher.instances.subarray(k * INSTANCE_FLOATS + InstanceAt.C2 + 1, k * INSTANCE_FLOATS + InstanceAt.C2 + 3)];
        expect(turn(0)).toEqual([1, 0]);
        expect(turn(1)[0]).toBeCloseTo(0);
        expect(turn(1)[1]).toBeCloseTo(1);
    });

    it('is drawn by the look a module added, for the format of what it draws onto, set up again on a new device', () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        const lit = new Lit();
        executor.addLook(LIT, lit);
        expect(lit.setups).toHaveLength(1);
        expect(lit.setups[0].instances[0].arrayStride).toBe(INSTANCE_FLOATS * 4);
        const light = new DrawTarget(10, 10, rgb(0), { format: TargetFormat.HALF_FLOAT, stencil: true });
        const list = new DrawList();
        list.target(light);
        list.sprite(PICTURE, 0, 0, 10, 10).look(LIT).blend(Blend.ADD);
        list.endTarget();
        list.space(Space.WORLD, 1, 0, 0, 1, 0, 0);
        list.sprite(PICTURE, 0, 0, 10, 10).look(LIT);
        list.sprite(PICTURE, 0, 0, 10, 10);
        fake.gpu.clear();
        executor.play(list, WIDTH, HEIGHT);
        expect(lit.asked).toEqual(['ADD rgba16float stencil', 'NORMAL bgra8unorm']);
        expect(lit.binds).toBe(2);
        expect(fake.gpu.pipelinesDrawn()).toEqual(['lit ADD', 'lit NORMAL', 'pipeline 0']);
        expect(fake.gpu.passes.filter((pass) => pass.stencil !== null)).toHaveLength(1);
        expect(fake.gpu.textures.find((texture) => texture.format === 'rgba16float')).toBeDefined();
        fake.loseDevice();
        expect(lit.setups).toHaveLength(2);
    });

    it('is the executor\'s own at 0, and can\'t be added twice', () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        expect(() => executor.addLook(0, new Lit())).toThrow();
        executor.addLook(LIT, new Lit());
        expect(() => executor.addLook(LIT, new Lit())).toThrow();
    });
});

describe('the executor\'s own pipelines', () => {
    it('are made for the format a target keeps its pixels in, with its stencil, the first time one is drawn into', () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        const made = fake.gpu.pipelines.length;
        const list = new DrawList();
        const target = new DrawTarget(10, 10, rgb(0), { format: TargetFormat.HALF_FLOAT, stencil: true });
        for (let k = 0; k < 2; k++) {
            list.target(target);
            list.fill(rgb(0xffffff)).blend(Blend.ADD);
            list.endTarget();
        }
        executor.play(list, WIDTH, HEIGHT);
        expect(fake.gpu.pipelines.length).toBe(made + 1);
        const pipeline = fake.gpu.pipelines.at(-1)!;
        expect([...pipeline.fragment!.targets].map((each) => each?.format)).toEqual(['rgba16float']);
        expect(pipeline.depthStencil?.format).toBe('stencil8');
    });
});
