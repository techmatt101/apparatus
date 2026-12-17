import { describe, expect, it } from 'vitest';
import { createRandom, hashCoords2, hashCoords3, hashCoords4, randomInt, Random } from './random';

describe('hashCoords', () => {
    it('is deterministic and sensitive to every input and its order', () => {
        expect(hashCoords3(1, 2, 3)).toBe(hashCoords3(1, 2, 3));
        expect(hashCoords3(1, 2, 3)).not.toBe(hashCoords3(1, 2, 4));
        expect(hashCoords3(1, 2, 3)).not.toBe(hashCoords3(3, 2, 1));
        expect(hashCoords2(-1, 0)).not.toBe(hashCoords2(1, 0));
    });

    it('hashes four coordinates to the same numbers as before, including negative and extreme ones', () => {
        expect(hashCoords4(1234, 3, 5, -7)).toBe(2509356761);
        expect(hashCoords4(-1, 0, 2147483647, -2147483648)).toBe(3818763339);
    });

    it('returns an unsigned 32-bit integer', () => {
        const hash = hashCoords2(-123456, 987654);
        expect(Number.isInteger(hash)).toBe(true);
        expect(hash).toBeGreaterThanOrEqual(0);
        expect(hash).toBeLessThan(2 ** 32);
    });
});

describe('createRandom', () => {
    it('repeats the same sequence for the same seed', () => {
        const first = createRandom(42), second = createRandom(42);
        for (let i = 0; i < 100; i++) {
            expect(first.next()).toBe(second.next());
        }
    });

    it('produces values in [0, 1) spread across the range', () => {
        const random = createRandom(7);
        const buckets = new Uint32Array(10);
        for (let i = 0; i < 10000; i++) {
            const value = random.next();
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThan(1);
            buckets[Math.floor(value * 10)]++;
        }
        for (let i = 0; i < buckets.length; i++) {
            expect(buckets[i]).toBeGreaterThan(800);
        }
    });
});

describe('Random', () => {
    it('produces the same stream as it always has', () => {
        const random = new Random(1);
        expect(random.next()).toBe(0.62707394058816135);
        expect(random.next()).toBe(0.0027357211802154779);
        expect(random.next()).toBe(0.52744703995995224);
    });

    it('rolls whole numbers inside an inclusive range', () => {
        const random = new Random(42);
        expect([random.int(4, 9), random.int(4, 9), random.int(4, 9), random.int(4, 9), random.int(4, 9)]).toEqual([7, 6, 9, 8, 5]);
    });
});

describe('randomInt', () => {
    it('stays within the inclusive range and reaches both ends', () => {
        const random = createRandom(3);
        const seen = new Set<number>();
        for (let i = 0; i < 1000; i++) {
            const value = randomInt(random, 2, 5);
            expect(value).toBeGreaterThanOrEqual(2);
            expect(value).toBeLessThanOrEqual(5);
            seen.add(value);
        }
        expect(seen.size).toBe(4);
    });
});
