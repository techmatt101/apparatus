import { describe, expect, it } from 'vitest';
import { findEscape, findPath, tileKey, PathOptions, EscapeOptions, RoomIds } from './pathfinding';
import { walkableByClosure } from '../testing/closures';

function gridFrom(rows : string[]) {
    return (x : number, y : number) => y >= 0 && y < rows.length && x >= 0 && x < rows[y].length && rows[y][x] !== '#';
}

function stepsOf(path : number[]) {
    const steps : string[] = [];
    for (let i = 0; i < path.length; i += 2) {
        steps.push(`${path[i]},${path[i + 1]}`);
    }
    return steps;
}

function isConnected(path : number[], fromX : number, fromY : number) {
    let x = fromX, y = fromY;
    for (let i = 0; i < path.length; i += 2) {
        if (Math.abs(path[i] - x) > 1 || Math.abs(path[i + 1] - y) > 1) return false;
        x = path[i];
        y = path[i + 1];
    }
    return true;
}

describe('findPath', () => {
    it('walks straight down an open corridor', () => {
        const walkable = gridFrom(['.....']);
        expect(stepsOf(findPath(walkableByClosure(walkable), 0, 0, 4, 0)!)).toEqual(['1,0', '2,0', '3,0', '4,0']);
    });

    it('has nothing to do when already there', () => {
        expect(findPath(walkableByClosure(gridFrom(['.'])), 0, 0, 0, 0)).toEqual([]);
    });

    it('finds the way round a wall', () => {
        const walkable = gridFrom([
            '.....',
            '.###.',
            '.#...',
            '.#.#.',
            '...#.',
        ]);
        const path = findPath(walkableByClosure(walkable), 2, 2, 0, 0)!;
        expect(path).not.toBeNull();
        expect(path.slice(-2)).toEqual([0, 0]);
        expect(isConnected(path, 2, 2)).toBe(true);
        for (let i = 0; i < path.length; i += 2) {
            expect(walkable(path[i], path[i + 1])).toBe(true);
        }
    });

    it('takes diagonal shortcuts across open rooms', () => {
        const walkable = gridFrom(['....', '....', '....', '....']);
        expect(findPath(walkableByClosure(walkable), 0, 0, 3, 3)!.length / 2).toBe(3);
    });

    it('never squeezes diagonally between two wall corners', () => {
        const walkable = gridFrom([
            '.#',
            '#.',
        ]);
        expect(findPath(walkableByClosure(walkable), 0, 0, 1, 1)).toBeNull();
    });

    it('gives up on a goal sealed off by walls', () => {
        const walkable = gridFrom([
            '..#..',
            '..#..',
            '..#..',
        ]);
        expect(findPath(walkableByClosure(walkable), 0, 1, 4, 1)).toBeNull();
    });

    it('can settle for getting as close as possible', () => {
        const walkable = gridFrom([
            '...#..',
            '...#..',
        ]);
        const path = findPath(walkableByClosure(walkable), 0, 0, 5, 0, new PathOptions().orClosest())!;
        expect(path.slice(-2)).toEqual([2, 0]);
    });

    it('treats the goal as enterable even when it is blocked, like a hiding spot', () => {
        const walkable = gridFrom(['..#']);
        expect(stepsOf(findPath(walkableByClosure(walkable), 0, 0, 2, 0)!)).toEqual(['1,0', '2,0']);
    });

    it('stops searching after its limit', () => {
        const walkable = () => true;
        expect(findPath(walkableByClosure(walkable), 0, 0, 500, 500, new PathOptions().upTo(50))).toBeNull();
    });

    it('handles negative tile coordinates', () => {
        const walkable = (x : number, y : number) => x >= -5 && x <= 0 && y === -3;
        expect(stepsOf(findPath(walkableByClosure(walkable), 0, -3, -3, -3)!)).toEqual(['-1,-3', '-2,-3', '-3,-3']);
        expect(tileKey(-1, 5)).not.toBe(tileKey(0, 5));
        expect(tileKey(-1, 5)).not.toBe(tileKey(-1, -5));
    });
});

describe('findEscape', () => {
    const endOf = (path : number[]) => `${path[path.length - 2]},${path[path.length - 1]}`;

    it('runs down a corridor away from the threat', () => {
        const walkable = gridFrom(['..........']);
        const path = findEscape(walkableByClosure(walkable), 3, 0, 1, 0, new EscapeOptions(20))!;
        expect(endOf(path)).toBe('9,0');
        expect(isConnected(path, 3, 0)).toBe(true);
    });

    it('never dashes past the threat to get further away', () => {
        const walkable = gridFrom(['..........']);
        const path = findEscape(walkableByClosure(walkable), 3, 0, 4, 0, new EscapeOptions(20).keepingClear(1.5))!;
        expect(endOf(path)).toBe('0,0');
    });

    it('only plans as far as its range', () => {
        const walkable = gridFrom(['..........']);
        const path = findEscape(walkableByClosure(walkable), 1, 0, 0, 0, new EscapeOptions(3))!;
        expect(endOf(path)).toBe('4,0');
    });

    it('stays put when cornered', () => {
        const walkable = gridFrom(['..#']);
        expect(findEscape(walkableByClosure(walkable), 1, 0, 0, 0, new EscapeOptions(5).keepingClear(0.5))).toBeNull();
    });

    it('prefers slipping through a doorway into another room', () => {
        const walkable = gridFrom([
            '##...######',
            '##...######',
            '###.#######',
            '...........',
        ]);
        const rooms : RoomIds = { roomIdAt: (_x : number, y : number) => y <= 1 ? 2 : y === 3 ? 1 : -1 };
        const stay = findEscape(walkableByClosure(walkable), 5, 3, 9, 3, new EscapeOptions(8))!;
        expect(endOf(stay)).toBe('0,3');
        const leave = findEscape(walkableByClosure(walkable), 5, 3, 9, 3, new EscapeOptions(8).preferringOtherRooms(rooms, 4))!;
        expect(endOf(leave)).toBe('2,0');
        expect(isConnected(leave, 5, 3)).toBe(true);
    });

    it('treats closed doors like walls', () => {
        const rows = ['...D...'];
        const walkable = (x : number, y : number) => y === 0 && x >= 0 && x < 7 && rows[0][x] === '.';
        const path = findEscape(walkableByClosure(walkable), 1, 0, 0, 0, new EscapeOptions(10))!;
        expect(endOf(path)).toBe('2,0');
    });
});
