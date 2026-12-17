import { describe, expect, it } from 'vitest';
import { Movement } from './Movement';
import { Point } from '../../geometry/Point';

describe('Movement', () => {
    it('moves slower for a push shorter than 1, and leaves the step in its direction', () => {
        const pos = new Point(0, 0, 0);
        const movement = new Movement(pos, 4, 1);
        movement.direction.set(0.5, 0);
        movement.update(1);
        expect(pos.x).toBe(2);
        expect(movement.direction.x).toBe(2);
    });

    it('moves at full speed for any push when it normalises, leaving its direction as it was set', () => {
        const pos = new Point(0, 0, 0);
        const movement = new Movement(pos, 4, 1);
        movement.normalises = true;
        movement.direction.set(0.5, 0);
        movement.update(1);
        movement.update(0.5);
        expect(pos.x).toBe(6);
        expect(movement.direction.x).toBe(0.5);
        movement.direction.set(0, 0);
        movement.update(1);
        expect(pos.x).toBe(6);
    });
});
