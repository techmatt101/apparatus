import { describe, expect, it } from 'vitest';
import { Route, stepTowards } from './Route';
import { TILE_SIZE } from '../../contract/world/constants';
import { clearWalksByClosure } from '../../sim/testing/closures';

describe('Route', () => {
    it('heads for each tile centre in turn and finishes at the end', () => {
        const route = new Route();
        route.follow([1, 0, 2, 0]);
        const pos = { x: TILE_SIZE / 2, y: TILE_SIZE / 2 };
        expect(route.next(pos)).toEqual({ x: TILE_SIZE * 1.5, y: TILE_SIZE / 2 });
        pos.x = TILE_SIZE * 1.5;
        expect(route.next(pos)).toEqual({ x: TILE_SIZE * 2.5, y: TILE_SIZE / 2 });
        pos.x = TILE_SIZE * 2.5;
        expect(route.next(pos)).toBeNull();
        expect(route.isDone).toBe(true);
    });

    it('is empty and done when there is no path', () => {
        const route = new Route();
        route.follow(null);
        expect(route.isEmpty).toBe(true);
        expect(route.isDone).toBe(true);
    });
});

/** A point that keeps where it's been put. */
function at(x : number, y : number) {
    return { x, y, set(toX : number, toY : number) { this.x = toX; this.y = toY; } };
}

describe('Route.push, dropLast and current', () => {
    it('adds and takes off waypoints at the end, and says which one it is heading for', () => {
        const route = new Route();
        route.follow([0, 0, 1, 0]);
        route.dropLast();
        route.push(50, 60);
        expect(route.points).toEqual([TILE_SIZE / 2, TILE_SIZE / 2, 50, 60]);
        expect(route.current).toEqual({ x: TILE_SIZE / 2, y: TILE_SIZE / 2 });
        route.index = 2;
        expect(route.current).toBeNull();
    });

    it('leaves an empty route be when dropping', () => {
        const route = new Route();
        route.dropLast();
        expect(route.isEmpty).toBe(true);
    });
});

describe('Route.skipAhead', () => {
    const straightRow = () => {
        const route = new Route();
        route.follow([0, 0, 1, 0, 2, 0, 3, 0, 4, 0, 5, 0]);
        return route;
    };

    it('moves on past waypoints it can see, a few at a time, never past the last', () => {
        const route = straightRow();
        const pos = { x: TILE_SIZE / 2, y: TILE_SIZE / 2 };
        route.skipAhead(pos, clearWalksByClosure(() => true));
        expect(route.index).toBe(3);
        route.skipAhead(pos, clearWalksByClosure(() => true));
        expect(route.index).toBe(5);
        route.skipAhead(pos, clearWalksByClosure(() => true), 10);
        expect(route.index).toBe(5);
    });

    it('stops at the first waypoint it cannot walk straight to', () => {
        const route = straightRow();
        const pos = { x: TILE_SIZE / 2, y: TILE_SIZE / 2 };
        const seen : number[] = [];
        route.skipAhead(pos, clearWalksByClosure((from, x) => {
            expect(from).toBe(pos);
            seen.push(x);
            return x < TILE_SIZE * 2;
        }), 5);
        expect(route.index).toBe(1);
        expect(seen).toEqual([TILE_SIZE * 1.5, TILE_SIZE * 2.5]);
    });
});

describe('Route.walk', () => {
    it('moves along the route by its budget, round corners, and says how far it went', () => {
        const route = new Route();
        route.push(10, 0);
        route.push(10, 10);
        const pos = at(0, 0);
        expect(route.walk(pos, 15)).toBe(15);
        expect(pos).toMatchObject({ x: 10, y: 5 });
        expect(route.index).toBe(1);
        expect(route.walk(pos, 15)).toBe(5);
        expect(pos).toMatchObject({ x: 10, y: 10 });
        expect(route.isDone).toBe(true);
        expect(route.walk(pos, 15)).toBe(0);
    });

    it('lands on a waypoint within its snap even past the budget, and only then', () => {
        const route = new Route();
        route.push(3, 0);
        route.push(20, 0);
        const unsnapped = at(0, 0);
        route.walk(unsnapped, 1);
        expect(unsnapped).toMatchObject({ x: 1, y: 0 });
        route.index = 0;
        const snapped = at(0, 0);
        expect(route.walk(snapped, 1, 4)).toBe(3);
        expect(snapped).toMatchObject({ x: 3, y: 0 });
        expect(route.index).toBe(1);
    });

    it('stays put with no budget', () => {
        const route = new Route();
        route.push(10, 0);
        const pos = at(0, 0);
        expect(route.walk(pos, 0)).toBe(0);
        expect(route.walk(pos, -2)).toBe(0);
        expect(pos).toMatchObject({ x: 0, y: 0 });
    });
});

describe('stepTowards', () => {
    it('steps straight towards a point by up to its budget', () => {
        const pos = at(0, 0);
        expect(stepTowards(pos, 30, 40, 10)).toBe(10);
        expect(pos.x).toBeCloseTo(6);
        expect(pos.y).toBeCloseTo(8);
        expect(stepTowards(pos, 30, 40, 100)).toBeCloseTo(40);
        expect(pos).toMatchObject({ x: 30, y: 40 });
    });

    it('stops short of the point, and goes nowhere once it is that close or there', () => {
        const pos = at(0, 0);
        expect(stepTowards(pos, 50, 0, 100, 20)).toBe(30);
        expect(pos).toMatchObject({ x: 30, y: 0 });
        expect(stepTowards(pos, 50, 0, 100, 20)).toBe(0);
        expect(stepTowards(pos, 30, 0, 100)).toBe(0);
        expect(pos).toMatchObject({ x: 30, y: 0 });
    });
});
