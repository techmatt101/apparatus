import { describe, expect, it } from 'vitest';
import { Tunable } from './Tunable';
import { scaledBy } from '../testing/roles';

describe('Tunable', () => {
    it('is its base until someone scales it', () => {
        const tunable = new Tunable(0.3);
        expect(tunable.base).toBe(0.3);
        expect(tunable.value).toBe(0.3);
    });

    it('multiplies in every scale', () => {
        const tunable = new Tunable(10);
        scaledBy(tunable, () => 2);
        scaledBy(tunable, () => 0.5);
        scaledBy(tunable, () => 3);
        expect(tunable.value).toBe(30);
    });

    it('asks each scale afresh every time it is read', () => {
        const tunable = new Tunable(4);
        let isAround = false;
        scaledBy(tunable, () => isAround ? 0.25 : 1);
        expect(tunable.value).toBe(4);
        isAround = true;
        expect(tunable.value).toBe(1);
        isAround = false;
        expect(tunable.value).toBe(4);
    });

    it('multiplies in the order the scales were added, one at a time from the base', () => {
        // Floating-point multiplication isn't associative: this checks which way round it's done.
        const base = 0.1, a = 0.7, b = 0.3;
        expect((base * a) * b).not.toBe(base * (a * b));
        const tunable = new Tunable(base);
        scaledBy(tunable, () => a);
        scaledBy(tunable, () => b);
        expect(tunable.value).toBe((base * a) * b);
    });

    it('stops scaling by what unscale is given, leaving the rest', () => {
        const tunable = new Tunable(5);
        const doubled = scaledBy(tunable, () => 2);
        scaledBy(tunable, () => 3);
        expect(tunable.value).toBe(30);
        tunable.unscale(doubled);
        expect(tunable.value).toBe(15);
        tunable.unscale(doubled);
        expect(tunable.value).toBe(15);
        expect(tunable.base).toBe(5);
    });
});
