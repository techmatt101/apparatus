import { describe, expect, it } from 'vitest';
import { Entity } from './Entity';
import { Box } from '../geometry/Box';
import { Point } from '../geometry/Point';
import { distanceToFootprint, nearestTo } from './footprint';
import { thingTestByClosure } from '../testing/closures';

function thingAt(x : number, y : number) {
    return new Entity('Thing', new Point(x, y, 0), new Box(10, 10));
}

describe('nearestTo', () => {
    const here = { x: 0, y: 0 };

    it('finds the nearest thing within reach', () => {
        const far = thingAt(30, 0), near = thingAt(0, 10), middling = thingAt(-20, 0);
        expect(nearestTo([far, near, middling], here, 40)).toBe(near);
    });

    it('counts a thing right at the edge of its reach, and nothing past it', () => {
        const edge = thingAt(25, 0);
        expect(nearestTo([edge], here, 25)).toBe(edge);
        expect(nearestTo([edge], here, 24.9)).toBeNull();
        expect(nearestTo([], here, 100)).toBeNull();
    });

    it('gives a tie to the later of two things just as near', () => {
        const first = thingAt(10, 0), second = thingAt(-10, 0), third = thingAt(0, 10);
        expect(nearestTo([first, second], here, 20)).toBe(second);
        expect(nearestTo([second, first], here, 20)).toBe(first);
        expect(nearestTo([first, second, third], here, 20)).toBe(third);
    });

    it('skips things that are inactive, or that it is told not to accept', () => {
        const near = thingAt(5, 0), next = thingAt(8, 0), far = thingAt(15, 0);
        near.active = false;
        expect(nearestTo([near, next, far], here, 20)).toBe(next);
        expect(nearestTo([near, next, far], here, 20, thingTestByClosure((thing) => thing !== next))).toBe(far);
        expect(nearestTo([near, next, far], here, 20, thingTestByClosure(() => false))).toBeNull();
    });

    it('measures to the footprint by default, or however it is told', () => {
        const thing = thingAt(30, 0);
        expect(distanceToFootprint(thing, here)).toBe(30);
        expect(nearestTo([thing], here, 10)).toBeNull();
        expect(nearestTo([thing], here, 10, undefined, () => 10)).toBe(thing);
        expect(nearestTo([thing], here, 10, undefined, () => Number.NaN)).toBeNull();
    });
});
