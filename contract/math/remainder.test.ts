import { describe, expect, it } from 'vitest';
import { remainderOf } from './remainder';
import { createRandom } from './random';

describe('remainderOf', () => {
    it('gives what % gives, to the bit, across sizes and signs', () => {
        const random = createRandom(5);
        for (let i = 0; i < 20000; i++) {
            const x = (random.next() - 0.3) * 10 ** Math.floor(random.next() * 12 - 4);
            const y = (random.next() - 0.5) * 10 ** Math.floor(random.next() * 8 - 4);
            expect(Object.is(remainderOf(x, y), x % y)).toBe(true);
        }
        expect(remainderOf(5.5, 2)).toBe(1.5);
        expect(remainderOf(-5.5, 2)).toBe(-1.5);
        expect(remainderOf(1, 0)).toBeNaN();
        expect(remainderOf(3, Infinity)).toBe(3);
        expect(Object.is(remainderOf(-0, 2), -0)).toBe(true);
        expect(Object.is(remainderOf(-4, 2), -0)).toBe(true);
    });
});
