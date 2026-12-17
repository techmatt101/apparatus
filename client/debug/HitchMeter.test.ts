import { describe, expect, it } from 'vitest';
import { FramePart, HitchMeter } from './HitchMeter';

/** A meter on a clock the test moves by hand. */
function meterOnClock() {
    let now = 1000;
    const meter = new HitchMeter(() => now);
    return { meter, wait: (ms : number) => { now += ms; } };
}

describe('the hitch meter', () => {
    it('splits a frame into its parts and gives each frame the gap until the next', () => {
        const { meter, wait } = meterOnClock();
        meter.frameStarted();
        wait(2);
        meter.lap(FramePart.STEP);
        wait(1);
        meter.lap(FramePart.ACROSS);
        wait(3);
        meter.lap(FramePart.PAINT);
        meter.collected(1.5);
        wait(10.67);
        meter.frameStarted();
        const [frame] = meter.frames();
        expect(frame.step).toBe(2);
        expect(frame.across).toBe(1);
        expect(frame.paint).toBe(3);
        expect(frame.work).toBe(6);
        expect(frame.collection).toBe(1.5);
        expect(frame.gap).toBeCloseTo(16.67);
        // The frame still going isn't told of until the next begins.
        expect(meter.frames()).toHaveLength(1);
    });

    it('counts the long frames, keeps the last few with what happened in them, and the worst of each second', () => {
        const { meter, wait } = meterOnClock();
        for (let i = 0; i < 120; i++) {
            meter.frameStarted();
            if (i === 30) meter.chunksLoaded(1, 4);
            if (i === 90) meter.picturesSkipped(3);
            wait(i === 30 ? 45 : i === 90 ? 25 : 16);
        }
        meter.frameStarted();
        expect(meter.frameCount).toBe(120);
        expect(meter.longCount).toBe(2);
        expect(meter.longFrames.map((frame) => [frame.gap, frame.chunks, frame.skipped])).toEqual([[45, 1, 0], [25, 0, 3]]);
        expect(meter.seconds.map((second) => second.worstGap)).toEqual([45, 25]);
        const report = meter.report();
        expect(report.long).toBe(2);
        expect(report.longFrames).toHaveLength(2);
    });

    it("doesn't count the loop standing still (paused, the tab hidden) as a long frame", () => {
        const { meter, wait } = meterOnClock();
        meter.frameStarted();
        wait(5000);
        meter.frameStarted();
        wait(16);
        meter.frameStarted();
        expect(meter.longCount).toBe(0);
        expect(meter.frameCount).toBe(1);
    });

    it('keeps the last half minute of frames, oldest first, and forgets them on reset', () => {
        const { meter, wait } = meterOnClock();
        for (let i = 0; i < 3000; i++) {
            meter.frameStarted();
            meter.workedBetween(i);
            wait(16);
        }
        meter.frameStarted();
        const frames = meter.frames();
        expect(frames).toHaveLength(2047);
        expect(frames[0].between).toBe(3000 - 2047);
        expect(frames[frames.length - 1].between).toBe(2999);
        expect(meter.recentMean(10).gap).toBe(16);
        meter.reset();
        expect(meter.frames()).toHaveLength(0);
        expect(meter.frameCount).toBe(0);
    });

    it("reads a game's counters once as each frame finishes, in the order they were added, and reports them", () => {
        const { meter, wait } = meterOnClock();
        let entities = 3, reads = 0;
        const first = meter.addCounter('entities', () => { reads++; return entities; });
        const second = meter.addCounter('lights', () => 7);
        expect([first, second, meter.counterCount, meter.counterName(1), meter.count(first)]).toEqual([0, 1, 2, 'lights', 0]);
        meter.frameStarted();
        entities = 5;
        expect(meter.count(first)).toBe(0);
        wait(16);
        meter.frameStarted();
        expect([meter.count(first), meter.count(second), reads]).toEqual([5, 7, 1]);
        expect(meter.report().counts).toEqual([{ name: 'entities', value: 5 }, { name: 'lights', value: 7 }]);
    });
});
