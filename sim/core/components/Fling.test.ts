import { describe, expect, it } from 'vitest';
import { Fling } from './Fling';
import { type SolidTiles } from '../../world/solidTiles';
import { Material } from './Material';
import { Point } from '../../geometry/Point';
import { TILE_SIZE } from '../../../contract/world/constants';

const openFloor = { isSolidTile: () => false };
const wallToTheRight = { isSolidTile: (tileX : number) => tileX >= 3 };

function flung(tiles : SolidTiles = openFloor) {
    const pos = new Point(TILE_SIZE, TILE_SIZE, 0);
    const material = new Material();
    const fling = new Fling(pos, material, tiles, 10);
    return { pos, material, fling };
}

describe('Fling', () => {
    it('flies away, hops along the floor and slows to a stop', () => {
        const { pos, material, fling } = flung();
        fling.launch(1, 0, 40, 20);
        let highest = 0;
        for (let i = 0; i < 200; i++) {
            fling.update(0.5);
            highest = Math.max(highest, -material.offsetY);
        }
        expect(pos.x).toBeGreaterThan(TILE_SIZE + 60);
        expect(highest).toBeGreaterThan(10);
        expect(fling.isFlying).toBe(false);
        expect(material.offsetY).toBeCloseTo(0);
    });

    it('bounces back off walls instead of passing through them', () => {
        const { pos, fling } = flung(wallToTheRight);
        let bounces = 0;
        fling.bounced.onClosure(() => bounces++);
        fling.launch(1, 0, 60, 0);
        for (let i = 0; i < 40; i++) {
            fling.update(0.5);
            expect(pos.x + 10).toBeLessThan(3 * TILE_SIZE);
        }
        expect(bounces).toBeGreaterThan(0);
        expect(fling.vx).toBeLessThanOrEqual(0);
    });

    it('settles upright when reused from a pool', () => {
        const { material, fling } = flung();
        fling.launch(1, 0, 40, 20);
        fling.update(1);
        fling.reset();
        expect(material.spin).toBe(0);
        expect(material.offsetY).toBe(0);
        expect(fling.isFlying).toBe(false);
    });
});
