import { describe, expect, it } from 'vitest';
import { BetweenFrames } from './BetweenFrames';

/** Until the tasks posted so far have run. */
const tasksRun = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('work between frames', () => {
    it('runs once the frame is done, told the time left before the next frame by the rate the frames come at', async () => {
        let now = 0;
        const told : number[] = [];
        const between = new BetweenFrames((msLeft) => told.push(msLeft), () => now);
        for (let frame = 0; frame < 100; frame++) {
            between.frameBegan();
            now += 10;
        }
        // This frame began at 1000, and took 4 ms: frames come every 10 ms, and a little is kept back for the browser.
        between.frameBegan();
        now += 4;
        between.afterPaint();
        between.afterPaint();
        await tasksRun();
        expect(told).toHaveLength(1);
        expect(told[0]).toBeGreaterThan(4);
        expect(told[0]).toBeLessThan(6);
        between.stop();
    });

    it('does nothing once stopped, even what was already posted', async () => {
        const told : number[] = [];
        const between = new BetweenFrames((msLeft) => told.push(msLeft));
        between.frameBegan();
        between.afterPaint();
        between.stop();
        between.afterPaint();
        await tasksRun();
        expect(told).toHaveLength(0);
    });
});
