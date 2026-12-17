import { describe, expect, it } from 'vitest';
import { Door, DOORWAY_CLEARANCE } from './Door';
import { Material } from '../core/components/Material';
import { Entity } from '../core/Entity';
import { Box } from '../geometry/Box';
import { Point } from '../geometry/Point';
import { TileType } from '../../contract/world/TileType';

/** A door across a doorway 84 wide and 42 high round (100, 100), over two tiles that it writes. */
function doorway() {
    const tiles = new Map<string, TileType>();
    const door = new Door(new Material(), { setTile: (x, y, type) => tiles.set(`${x},${y}`, type) });
    const box = new Box(84, 42);
    box.pos.set(100, 100);
    door.fit([{ x: 1, y: 2 }, { x: 2, y: 2 }], [], true);
    return { door, box, tiles };
}

function standingAt(x : number, y : number) {
    return new Entity('Test', new Point(x, y, 0), new Box(20, 20));
}

describe('Door', () => {
    it('leaves whoever shuts it where they stand unless told to put them out of the way', () => {
        const { door, tiles } = doorway();
        const closer = standingAt(100, 95);
        door.close(closer);
        expect(door.isOpen).toBe(false);
        expect(closer.pos.y).toBe(95);
        expect(tiles.get('1,2')).toBe(TileType.DOOR);
    });

    it('puts whoever shuts it just clear of the doorway on the side they were nearer, when told to', () => {
        const { door, box } = doorway();
        door.pushesOutOf(box);
        const above = standingAt(90, 95);
        door.close(above);
        expect(above.pos.y).toBe(100 - 21 - 10 - DOORWAY_CLEARANCE);
        expect(above.pos.x).toBe(90);
        door.toggle(above);
        expect(door.isOpen).toBe(true);
        const below = standingAt(90, 105);
        door.toggle(below);
        expect(door.isOpen).toBe(false);
        expect(below.pos.y).toBe(100 + 21 + 10 + DOORWAY_CLEARANCE);
    });

    it('puts them out sideways from a doorway taller than it is wide, and leaves one clear of it be', () => {
        const { door } = doorway();
        const box = new Box(42, 84);
        box.pos.set(100, 100);
        door.pushesOutOf(box);
        const left = standingAt(95, 120);
        door.close(left);
        expect(left.pos.x).toBe(100 - 21 - 10 - DOORWAY_CLEARANCE);
        door.open();
        const clear = standingAt(300, 300);
        door.close(clear);
        expect(clear.pos.x).toBe(300);
    });

    it('swings to its new frame over a few steps, or shows it at once when it snaps', () => {
        const SHUT = 7, OPEN = 8;
        const swings = new Door(new Material(), { setTile: () => {} });
        const snaps = new Door(new Material(), { setTile: () => {} });
        snaps.snaps = true;
        const material = new Material();
        const snapping = new Door(material, { setTile: () => {} });
        snapping.snaps = true;
        snapping.fit([{ x: 0, y: 0 }], [SHUT, OPEN], false);
        swings.fit([{ x: 0, y: 0 }], [SHUT, OPEN], false);
        snaps.fit([{ x: 0, y: 0 }], [SHUT, OPEN], false);
        snapping.open();
        expect(material.sprite).toBe(OPEN);
        snapping.update(1);
        expect(material.sprite).toBe(OPEN);
        snapping.close();
        expect(material.sprite).toBe(SHUT);
        swings.open();
        expect(swings.swing).toBe(0);
        swings.update(1);
        expect(swings.swing).toBeGreaterThan(0);
    });
});
