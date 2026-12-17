import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawLog } from '../../client/testing/drawLog';
import { DataPicture } from '../../client/render/draw/DataPicture';
import { DrawList } from '../../client/render/draw/DrawList';
import { FrameCore } from '../../contract/frame/FrameCore';
import { BodyFrame } from '../contract/BodyFrame';
import { BodyDrawing } from './BodyDrawing';
import { BodyRamp } from './BodyRamp';

const BUNNY = new DataPicture(26, 37);

function twoBodies() : BodyFrame {
    const bodies = new BodyFrame();
    bodies.numbers[0] = 10;
    bodies.numbers[1] = 20;
    bodies.numbers[2] = 30;
    bodies.numbers[3] = 40;
    bodies.count = 2;
    return bodies;
}

describe('BodyDrawing', () => {
    it('draws each body round the middle of its box, in the world as the camera sees it', () => {
        const frame = new FrameCore();
        frame.camera.left = 5;
        frame.camera.top = 7;
        const list = new DrawList();
        new BodyDrawing(twoBodies(), () => BUNNY, 26, 37).draw(list, null, frame);
        expect(drawLog(list)).toMatchInlineSnapshot(`
          [
            "space world 1,0,0,1,-5,-7",
            "sprite data 26x37 9eb4fd65 -3,1.5,26,37",
            "sprite data 26x37 9eb4fd65 17,21.5,26,37",
          ]
        `);
    });

    it('draws nothing while it has no picture', () => {
        const list = new DrawList();
        new BodyDrawing(twoBodies(), () => null, 26, 37).draw(list, null, new FrameCore());
        expect(drawLog(list)).toEqual([]);
    });
});

describe('BodyRamp', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('adds bodies on its timer until the frame rate falls to what it keeps above', () => {
        vi.useFakeTimers();
        const added : number[] = [];
        const ramp = new BodyRamp((count) => added.push(count), { perAdd: 10, everyMs: 200, keepsAbove: 56 });
        vi.spyOn(console, 'info').mockImplementation(() => {});
        ramp.start();
        vi.advanceTimersByTime(400);
        expect(added).toEqual([10, 10]);
        for (let i = 0; i < 70; i++) ramp.frame(1 / 30);
        expect(ramp.fps).toBe(30);
        vi.advanceTimersByTime(1000);
        expect(ramp.bodyCount).toBe(20);
        ramp.stop();
    });
});
