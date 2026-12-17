import { describe, expect, it } from 'vitest';
import { ANY_HEADING, HEADING_X, HEADING_Y, SweepSearch, turnBit, SweepGoal } from './sweepSearch';
import { endCostByClosure } from '../../sim/testing/closures';

/** An open field `width` by `height` tiles, walled round the outside, with any tiles `walls` lists walled too. */
function field(width : number, height : number, walls : Array<[number, number]> = []) {
    const open = new Uint8Array(width * height);
    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) open[y * width + x] = 1;
    }
    for (const [x, y] of walls) open[y * width + x] = 0;
    return { width, height, open, costs: new Float32Array(width * height) };
}

const at = (grid : { width : number }, x : number, y : number) => y * grid.width + x;
const goalAt = (x : number, y : number) : SweepGoal => new SweepGoal(x, y, x, y);
const EAST = 0, WEST = 4;

/** Each step's turn (in eighths), from the way it came in. */
function turnsOf(path : number[], heading : number) {
    const turns : number[] = [];
    let last = heading;
    for (const state of path) {
        turns.push(((state & 7) - last + 12) % 8 - 4);
        last = state & 7;
    }
    return turns;
}

describe('SweepSearch', () => {
    it('steps tile to tile, never turning more than an eighth at a time', () => {
        const grid = field(20, 20);
        const path = new SweepSearch(grid, 0.35).find(at(grid, 5, 10), EAST, goalAt(14, 4), ANY_HEADING, grid.costs, 100_000)!;
        expect(path).not.toBeNull();
        expect(path[path.length - 1] >> 3).toBe(at(grid, 14, 4));
        for (const turn of turnsOf(path, EAST)) expect(Math.abs(turn)).toBeLessThanOrEqual(1);
        let from = at(grid, 5, 10);
        for (const state of path) {
            const tile = state >> 3, heading = state & 7;
            expect(tile - from).toBe(HEADING_Y[heading] * grid.width + HEADING_X[heading]);
            from = tile;
        }
    });

    it('swings round in a loop to get somewhere behind it, rather than turning straight back', () => {
        const grid = field(20, 20);
        const path = new SweepSearch(grid, 0.35).find(at(grid, 10, 10), EAST, goalAt(8, 10), ANY_HEADING, grid.costs, 100_000)!;
        // Out and round: four eighths of turning at least, one at a time.
        expect(path.length).toBeGreaterThan(6);
        expect(turnsOf(path, EAST).reduce((sum, turn) => sum + Math.abs(turn), 0)).toBeGreaterThanOrEqual(4);
    });

    it('can\'t get out of a dead end too narrow to turn round in', () => {
        // A corridor a tile wide, heading east into its closed end.
        const walls : Array<[number, number]> = [];
        for (let x = 1; x < 19; x++) walls.push([x, 1], [x, 3]);
        const grid = field(20, 5, walls);
        expect(new SweepSearch(grid, 0.35).find(at(grid, 10, 2), EAST, goalAt(2, 2), ANY_HEADING, grid.costs, 100_000)).toBeNull();
        // Heading west, it's straight there.
        expect(new SweepSearch(grid, 0.35).find(at(grid, 10, 2), WEST, goalAt(2, 2), ANY_HEADING, grid.costs, 100_000)).toHaveLength(8);
    });

    it('settling, goes a step straight on after every turn on to a straight heading', () => {
        const grid = field(24, 24);
        const path = new SweepSearch(grid, 0.35, true).find(at(grid, 4, 12), EAST, goalAt(12, 3), ANY_HEADING, grid.costs, 100_000)!;
        const turns = turnsOf(path, EAST);
        for (let i = 0; i + 1 < path.length; i++) {
            if (turns[i] !== 0 && (path[i] & 7) % 2 === 0) expect(turns[i + 1], `step ${i}`).toBe(0);
        }
    });

    it('never makes a turn a tile mustn\'t have', () => {
        const grid = field(20, 20);
        const noTurns = new Uint16Array(grid.width * grid.height).fill(turnBit(EAST, -1) | turnBit(EAST, 1));
        const path = new SweepSearch(grid, 0.35).find(at(grid, 3, 10), EAST, goalAt(15, 4), ANY_HEADING, grid.costs, 100_000, noTurns);
        // Heading east, it can never turn off it.
        expect(path).toBeNull();
    });

    it('runs through somewhere on the way when asked, and ends wherever ending costs least', () => {
        const grid = field(30, 20);
        const via = new SweepGoal(14, 15, 15, 16);
        const path = new SweepSearch(grid, 0.35).find(at(grid, 3, 5), EAST, goalAt(26, 5), ANY_HEADING, grid.costs, 100_000, null, via)!;
        expect(path.some((state) => {
            const tile = state >> 3, x = tile % grid.width, y = Math.floor(tile / grid.width);
            return x >= via.left && x <= via.right && y >= via.top && y <= via.bottom;
        })).toBe(true);
        const room = new SweepGoal(20, 2, 27, 17).endingBy(endCostByClosure((tile : number) => tile === at(grid, 25, 15) ? 0 : 50));
        const ending = new SweepSearch(grid, 0.35).find(at(grid, 3, 5), EAST, room, ANY_HEADING, grid.costs, 100_000)!;
        expect(ending[ending.length - 1] >> 3).toBe(at(grid, 25, 15));
    });
});
