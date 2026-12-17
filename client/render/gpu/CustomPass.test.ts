import { describe, expect, it } from 'vitest';
import { fakeGpuDevice } from '../../testing/fakeGpu';
import { drawLog } from '../../testing/drawLog';
import { rgb } from '../draw/colour';
import type { CustomPayload } from '../draw/CustomPayload';
import { DrawList } from '../draw/DrawList';
import { Space } from '../draw/Space';
import { Batcher, type PictureFinder } from './Batcher';
import type { CustomContext, CustomPass } from './CustomPass';
import { GpuExecutor } from './GpuExecutor';
import type { GreyLook } from './GreyLook';

const WIDTH = 200, HEIGHT = 100;
const LIGHTS = 7;
const GREY : GreyLook = { weights: [0.3, 0.6, 0.1], shade: 1, backing: 0, tint: [0, 0, 0] };

class Lights implements CustomPayload {
    constructor(public count : number) {}

    logLine() : string {
        return `lights ${this.count}`;
    }
}

/** A module's step that draws one pass of its own (a target of its own when said first, the frame so far after). */
class Recording implements CustomPass {
    readonly setups : GPUDevice[] = [];
    readonly seen : { payload : CustomPayload; frame : string; space : number[]; width : number }[] = [];

    setup(device : GPUDevice) {
        this.setups.push(device);
    }

    encode(encoder : GPUCommandEncoder, context : CustomContext) {
        const view = context.frameView as unknown as { label : string };
        this.seen.push({ payload: context.payload, frame: view.label, space: [...context.space], width: context.width });
        const pass = encoder.beginRenderPass({ label: 'custom', colorAttachments: [{ view: context.frameView, loadOp: 'load', storeOp: 'store' }] });
        pass.draw(3);
        pass.end();
        context.counts.passes++;
        context.counts.drawCalls++;
    }
}

const NONE : PictureFinder = { find: () => true, findMask: () => ({}) };

describe('a custom step', () => {
    it('is kept in the list with its kind and payload, and logged by its payload\'s line', () => {
        const list = new DrawList();
        const payload = new Lights(3);
        list.custom(LIGHTS, payload);
        expect(list.payload(0)).toBe(payload);
        expect(drawLog(list)).toEqual(['custom 7 lights 3']);
    });

    it('logs the line its payload said when the step was recorded, though the payload is filled again for a later frame', () => {
        const payload = new Lights(3);
        const earlier = new DrawList();
        earlier.custom(LIGHTS, payload);
        payload.count = 5;
        const later = new DrawList();
        later.custom(LIGHTS, payload);
        expect(drawLog(earlier)).toEqual(['custom 7 lights 3']);
        expect(drawLog(later)).toEqual(['custom 7 lights 5']);
        earlier.reset();
        earlier.custom(LIGHTS, payload);
        expect(drawLog(earlier)).toEqual(['custom 7 lights 5']);
    });

    it('is said outside any target or push', () => {
        const list = new DrawList();
        list.push(1, 0, 0, 1, 0, 0);
        expect(() => list.custom(LIGHTS, new Lights(1))).toThrow();
    });

    it('said first comes before the frame is cleared, which the next pass does instead', () => {
        const list = new DrawList();
        list.custom(LIGHTS, new Lights(1));
        list.space(Space.WORLD, 1, 0, 0, 1, 0, 0);
        list.fill(rgb(0xff0000));
        const batcher = new Batcher();
        batcher.build(list, WIDTH, HEIGHT, NONE);
        expect(batcher.passCount).toBe(2);
        expect(batcher.passes[0].custom).not.toBe(null);
        expect(batcher.passes[1].custom).toBe(null);
        expect(batcher.passes[1].clears).toBe(true);
        expect(batcher.passes[1].batchCount).toBe(1);
    });

    it('said between draws ends the frame\'s pass, which goes on after it as it was, with the space it was said in', () => {
        const list = new DrawList();
        list.space(Space.WORLD, 2, 0, 0, 2, -10, -20);
        list.fill(rgb(0xff0000));
        list.custom(LIGHTS, new Lights(1));
        list.fill(rgb(0x00ff00));
        const batcher = new Batcher();
        batcher.build(list, WIDTH, HEIGHT, NONE);
        expect(batcher.passCount).toBe(3);
        expect([...batcher.passes].slice(0, 3).map((pass) => [pass.custom === null ? 'batches' : 'custom', pass.clears, pass.batchCount]))
            .toEqual([['batches', true, 1], ['custom', false, 0], ['batches', false, 1]]);
        expect([...batcher.passes[1].space]).toEqual([2, 0, 0, 2, -10, -20]);
    });

    it('is played by the module the executor was extended with, in its place on the frame\'s encoder, and set up again on a new device', () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        const module = new Recording();
        executor.extend(LIGHTS, module);
        expect(module.setups).toEqual([fake.gpu.device]);
        const list = new DrawList();
        list.space(Space.WORLD, 1, 0, 0, 1, 0, 0);
        list.custom(LIGHTS, new Lights(2));
        list.fill(rgb(0x00ff00));
        list.custom(LIGHTS, new Lights(3));
        fake.gpu.clear();
        executor.play(list, WIDTH, HEIGHT);
        expect(fake.gpu.passes.map((pass) => `${pass.label || 'frame'} ${pass.colours.map((colour) => `${colour.texture} ${colour.load}`).join(', ')}`))
            .toEqual(['custom canvas 0 load', 'frame canvas 0 clear', 'custom canvas 0 load']);
        expect(module.seen.map((each) => each.payload.logLine())).toEqual(['lights 2', 'lights 3']);
        expect(module.seen[0].width).toBe(WIDTH);
        expect(executor.counts.passes).toBe(3);
        expect(executor.counts.drawCalls).toBe(3);

        let rebuilt : GPUDevice | null = null;
        executor.onDeviceRebuilt = (device) => {
            rebuilt = device;
        };
        fake.loseDevice();
        expect(module.setups).toEqual([module.setups[0], fake.gpu.device]);
        expect(rebuilt).toBe(fake.gpu.device);
    });

    it('of a kind nobody plays throws as it\'s played', () => {
        const fake = fakeGpuDevice(WIDTH, HEIGHT);
        const executor = new GpuExecutor(fake.device, GREY);
        const list = new DrawList();
        list.custom(LIGHTS, new Lights(1));
        expect(() => executor.play(list, WIDTH, HEIGHT)).toThrow(/kind 7/);
    });
});
