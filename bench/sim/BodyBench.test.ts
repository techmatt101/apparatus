import { describe, expect, it } from 'vitest';
import { BodyBench } from './BodyBench';
import { BodyFrame, NUMBERS_PER_BODY } from '../contract/BodyFrame';

describe('BodyBench', () => {
    it('adds bodies at its start spot and lets the collision system push them apart', () => {
        const bench = new BodyBench(26, 37, 100, 50);
        bench.addBodies(10);
        const frame = new BodyFrame();
        bench.writeFrame(frame);
        expect(frame.count).toBe(10);
        expect([frame.numbers[0], frame.numbers[1]]).toEqual([100, 50]);
        for (let i = 0; i < 20; i++) bench.update(1);
        bench.writeFrame(frame);
        const spots = new Set<string>();
        for (let i = 0; i < frame.count; i++) spots.add(`${frame.numbers[i * NUMBERS_PER_BODY]},${frame.numbers[i * NUMBERS_PER_BODY + 1]}`);
        expect(spots.size).toBe(10);
    });

    it('makes its frame room for more bodies as they come', () => {
        const bench = new BodyBench(10, 10);
        const frame = new BodyFrame();
        bench.addBodies(1000);
        bench.writeFrame(frame);
        expect(frame.count).toBe(1000);
        expect(frame.numbers.length).toBeGreaterThanOrEqual(1000 * NUMBERS_PER_BODY);
        const numbers = frame.numbers;
        bench.writeFrame(frame);
        expect(frame.numbers).toBe(numbers);
    });
});
