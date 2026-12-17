import { describe, expect, it } from 'vitest';
import { TILE_SIZE } from '../../contract/world/constants';
import { slideAgainstWalls, touchesSolid, type SolidTiles, WallBounce } from './solidTiles';
import type { IVector } from '../../contract/world/IVector';

/** Counts the bounces it hears, and where each was. */
class Bounces extends WallBounce<IVector> {
    readonly seen : IVector[] = [];

    get count() : number {
        return this.seen.length;
    }

    bounced(at : IVector) : void {
        this.seen.push({ x: at.x, y: at.y });
    }
}

/** Solid from tile column 3 rightwards, and from tile row 3 downwards. */
const corner : SolidTiles = { isSolidTile: (tileX, tileY) => tileX >= 3 || tileY >= 3 };

describe('touchesSolid', () => {
    it('is true once any corner of the square reaches a solid tile', () => {
        const middle = TILE_SIZE * 1.5;
        expect(touchesSolid(corner, middle, middle, 10)).toBe(false);
        expect(touchesSolid(corner, TILE_SIZE * 3 - 11, middle, 10)).toBe(false);
        expect(touchesSolid(corner, TILE_SIZE * 3 - 9, middle, 10)).toBe(true);
        expect(touchesSolid(corner, middle, TILE_SIZE * 3 - 9, 10)).toBe(true);
    });
});

describe('slideAgainstWalls', () => {
    it('moves freely through open floor', () => {
        const body = { x: TILE_SIZE, y: TILE_SIZE };
        const velocity = { vx: 4, vy: -2 };
        const bounces = new Bounces();
        slideAgainstWalls(body, velocity, 2, 5, corner, 0.5, bounces);
        expect(body).toEqual({ x: TILE_SIZE + 8, y: TILE_SIZE - 4 });
        expect(velocity).toEqual({ vx: 4, vy: -2 });
        expect(bounces.count).toBe(0);
    });

    it('bounces back off a wall on one axis and slides on along the other', () => {
        const body = { x: TILE_SIZE * 3 - 12, y: TILE_SIZE };
        const velocity = { vx: 10, vy: 6 };
        const bounces = new Bounces();
        slideAgainstWalls(body, velocity, 1, 5, corner, 0.5, bounces);
        expect(body).toEqual({ x: TILE_SIZE * 3 - 12, y: TILE_SIZE + 6 });
        expect(velocity).toEqual({ vx: -5, vy: 6 });
        // Told as it bounced: before it had moved down.
        expect(bounces.seen).toEqual([{ x: TILE_SIZE * 3 - 12, y: TILE_SIZE }]);
    });

    it('bounces off both walls in a corner', () => {
        const body = { x: TILE_SIZE * 3 - 6, y: TILE_SIZE * 3 - 6 };
        const velocity = { vx: 4, vy: 4 };
        const bounces = new Bounces();
        slideAgainstWalls(body, velocity, 1, 5, corner, 1, bounces);
        expect(body).toEqual({ x: TILE_SIZE * 3 - 6, y: TILE_SIZE * 3 - 6 });
        expect(velocity).toEqual({ vx: -4, vy: -4 });
        expect(bounces.count).toBe(2);
    });
});
