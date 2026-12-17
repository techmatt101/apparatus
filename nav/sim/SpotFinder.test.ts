import { Random } from '../../contract/math/random';
import { describe, expect, it } from 'vitest';
import { KeptRoomSpots, offscreenSpot, reachableTiles, ReachableSpotFinder } from './SpotFinder';
import { TILE_SIZE } from '../../contract/world/constants';
import { TileMap } from '../../sim/world/TileMap';
import { chunksFromRows } from '../../mapgen/sim/testing/chunkFixtures';
import { TileType } from '../../contract/world/TileType';
import { CHUNK_TILES, LAST_TILE } from '../../contract/world/constants';
import { ClosureSpotRules, inViewByClosure, tileBlockersByClosure } from '../../sim/testing/closures';

const ROWS = [
    '################',
    '#....#.........#',
    '#....#.........#',
    '#....D.........#',
    '######.........#',
    '#....#.........#',
    '#....#.........#',
    '################',
];

const centreOf = (tileX : number, tileY : number) => ({ x: (tileX + 0.5) * TILE_SIZE, y: (tileY + 0.5) * TILE_SIZE });

const rulesOf = (set : Partial<ClosureSpotRules>) : ClosureSpotRules => Object.assign(new ClosureSpotRules(), set);

describe('reachableTiles', () => {
    it('walks floor and doors but not through walls', () => {
        const tileMap = new TileMap(chunksFromRows(ROWS));
        const reached = reachableTiles(tileMap, 1, 1);
        expect(reached.has(10 * 65536 + 3)).toBe(true);
        expect(reached.has(1 * 65536 + 5)).toBe(false);
    });
});

describe('ReachableSpotFinder', () => {
    it('only offers room spots that can be walked to, within the asked distance', () => {
        const chunks = chunksFromRows(ROWS);
        const chunk = chunks.chunkAt(0, 0)!;
        const reachable = centreOf(10, 3), walledOff = centreOf(2, 5);
        chunk.roomSpots = Float32Array.from([reachable.x, reachable.y, walledOff.x, walledOff.y]);
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0));
        const from = centreOf(1, 1);
        expect(finder.find(from, 100, 1000, [], 160)).toEqual(reachable);
        expect(finder.find(from, 100, 1000, [reachable], 160)).toBeNull();
    });

    it('keeps a new spot at least the asked gap away from earlier ones', () => {
        const chunks = chunksFromRows(ROWS);
        const chunk = chunks.chunkAt(0, 0)!;
        const close = centreOf(8, 3), far = centreOf(14, 3);
        chunk.roomSpots = Float32Array.from([close.x, close.y, far.x, far.y]);
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0));
        const earlierSpot = centreOf(6, 3);
        expect(finder.find(centreOf(1, 1), 0, 1000, [earlierSpot], 200)).toEqual(far);
    });
});

describe('ReachableSpotFinder with rules', () => {
    // ROWS: a little room on the left (x 1 to 4) whose door at (5, 3) opens into the big room.
    const doorTile = (x : number, y : number) => x === 5 && y === 3;

    it('treats blocked tiles (a locked door) as walls, so spots behind them are out of reach', () => {
        const tileMap = new TileMap(chunksFromRows(ROWS));
        expect(reachableTiles(tileMap, 1, 1, undefined, tileBlockersByClosure(doorTile)).has(10 * 65536 + 3)).toBe(false);
        expect(reachableTiles(tileMap, 1, 1).has(10 * 65536 + 3)).toBe(true);
    });

    it('never offers a spot behind a blocked tile', () => {
        const chunks = chunksFromRows(ROWS);
        const behindDoor = centreOf(10, 3);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([behindDoor.x, behindDoor.y]);
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0), rulesOf({ blockedBy: doorTile }));
        expect(finder.find(centreOf(1, 1), 0, 1000, [], 160)).toBeNull();
    });

    it('picks a preferred spot over the rest when there is one in range', () => {
        const chunks = chunksFromRows(ROWS);
        const plain = centreOf(8, 3), preferred = centreOf(14, 6);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([plain.x, plain.y, preferred.x, preferred.y]);
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0), rulesOf({ preferBy: (point) => point.x === preferred.x }));
        expect(finder.find(centreOf(1, 1), 100, 1000, [], 160)).toEqual(preferred);
    });

    it('settles for a preferred spot nearer than the minimum walk, so a small area still gets one', () => {
        const chunks = chunksFromRows(ROWS);
        const farPlain = centreOf(14, 6), nearPreferred = centreOf(8, 3);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([farPlain.x, farPlain.y, nearPreferred.x, nearPreferred.y]);
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0), rulesOf({ preferBy: (point) => point.x === nearPreferred.x }));
        // From (1, 1) the near spot is 9 steps (378px), short of the 600px minimum.
        expect(finder.find(centreOf(1, 1), 600, 1500, [], 160)).toEqual(nearPreferred);
    });

    it('goes past the maximum walk for a preferred spot rather than pick an ordinary one', () => {
        const chunks = chunksFromRows(ROWS);
        const plain = centreOf(8, 3), farPreferred = centreOf(14, 6);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([plain.x, plain.y, farPreferred.x, farPreferred.y]);
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0), rulesOf({ preferBy: (point) => point.x === farPreferred.x }));
        expect(finder.find(centreOf(1, 1), 0, 400, [], 160)).toEqual(farPreferred);
    });

    it('picks a preferred spot far rather than near when several are in range', () => {
        const chunks = chunksFromRows(ROWS);
        const near = centreOf(8, 3), middling = centreOf(11, 3), far = centreOf(14, 6);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([near.x, near.y, far.x, far.y, middling.x, middling.y]);
        // Whatever the roll, it's the farthest of the three: a third of them, rounded up, is one.
        for (const roll of [0, 0.5, 0.99]) {
            const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => roll), rulesOf({ preferBy: () => true }));
            expect(finder.find(centreOf(1, 1), 100, 1000, [], 20)).toEqual(far);
        }
    });

    it('takes the farthest preferred spot when they are all nearer than the minimum walk, not the nearest', () => {
        const chunks = chunksFromRows(ROWS);
        const near = centreOf(7, 3), farther = centreOf(12, 3), plain = centreOf(14, 6);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([near.x, near.y, farther.x, farther.y, plain.x, plain.y]);
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0), rulesOf({ preferBy: (point) => point.x !== plain.x }));
        // From (1, 1) they're 8 steps (336px) and 13 steps (546px) off: both short of 600px.
        expect(finder.find(centreOf(1, 1), 600, 1500, [], 20)).toEqual(farther);
    });

    it('never offers a spot that is off limits, preferred or not', () => {
        const chunks = chunksFromRows(ROWS);
        const shop = centreOf(14, 6), plain = centreOf(8, 3);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([shop.x, shop.y, plain.x, plain.y]);
        const isOffLimits = (point : { x : number }) => point.x === shop.x;
        const preferring = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0), rulesOf({ offLimitsBy: isOffLimits, preferBy: (point) => point.x === shop.x }));
        expect(preferring.find(centreOf(1, 1), 100, 1000, [], 20)).toEqual(plain);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([shop.x, shop.y]);
        expect(new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0), rulesOf({ offLimitsBy: isOffLimits })).find(centreOf(1, 1), 100, 1000, [], 20)).toBeNull();
    });

    it('finds nothing at all while told to hold off', () => {
        const chunks = chunksFromRows(ROWS);
        const spot = centreOf(10, 3);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([spot.x, spot.y]);
        let isHoldingOff = true;
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0), rulesOf({ preferBy: () => true, holdOffBy: () => isHoldingOff }));
        expect(finder.find(centreOf(1, 1), 100, 1000, [], 20)).toBeNull();
        isHoldingOff = false;
        expect(finder.find(centreOf(1, 1), 100, 1000, [], 20)).toEqual(spot);
    });

    it('holds out for a preferred spot a proper walk away while one is required, then settles for one right next to the start over an ordinary one', () => {
        const chunks = chunksFromRows(ROWS);
        const nextToHer = centreOf(3, 2), plain = centreOf(14, 6);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([plain.x, plain.y, nextToHer.x, nextToHer.y]);
        let isRequired = true;
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0),
            rulesOf({ preferBy: (point) => point.x === nextToHer.x, requirePreferredBy: () => isRequired }));
        // Three steps (126px) away: nearer than anyone should hide, even in a small area.
        expect(finder.find(centreOf(1, 1), 600, 1500, [], 20)).toBeNull();
        isRequired = false;
        expect(finder.find(centreOf(1, 1), 600, 1500, [], 20)).toEqual(nextToHer);
    });

    it('falls back to ordinary spots when no preferred one can be reached', () => {
        const chunks = chunksFromRows(ROWS);
        const plain = centreOf(8, 3);
        chunks.chunkAt(0, 0)!.roomSpots = Float32Array.from([plain.x, plain.y]);
        const finder = new ReachableSpotFinder(chunks, new TileMap(chunks), new KeptRoomSpots(), Random.ofClosure(() => 0), rulesOf({ preferBy: () => false }));
        expect(finder.find(centreOf(1, 1), 100, 1000, [], 160)).toEqual(plain);
    });
});

const HAIRPIN = [
    '##############',
    '#............#',
    '############.#',
    '#............#',
    '##############',
];

function hairpinFloor() {
    const chunks = chunksFromRows(HAIRPIN);
    for (const chunk of chunks.chunks()) {
        const floor : number[] = [];
        for (let i = 0; i < chunk.tiles.length; i++) {
            if (chunk.tiles[i] !== TileType.FLOOR) continue;
            const x = chunk.cx * CHUNK_TILES + (i & LAST_TILE), y = chunk.cy * CHUNK_TILES + Math.floor(i / CHUNK_TILES);
            floor.push((x + 0.5) * TILE_SIZE, (y + 0.5) * TILE_SIZE);
        }
        chunk.openFloor = Float32Array.from(floor);
    }
    return { chunks, tileMap: new TileMap(chunks) };
}

const tileOf = (spot : { x : number; y : number }) => `${Math.floor(spot.x / TILE_SIZE)},${Math.floor(spot.y / TILE_SIZE)}`;

describe('offscreenSpot', () => {
    const from = centreOf(1, 1);
    const unseen = inViewByClosure(() => false);

    it('measures distance by walking, so a spot just through the wall is not close', () => {
        const { chunks, tileMap } = hairpinFloor();
        for (let i = 0; i < 20; i++) {
            const spot = offscreenSpot(chunks, tileMap, from, unseen, TILE_SIZE * 4, TILE_SIZE * 12, false, Random.ofClosure(() => i / 20))!;
            expect(spot).not.toBeNull();
            expect(Math.floor(spot.y / TILE_SIZE)).toBeLessThanOrEqual(2);
        }
    });

    it('happily uses the far side of the wall once it is a long enough walk', () => {
        const { chunks, tileMap } = hairpinFloor();
        const spot = offscreenSpot(chunks, tileMap, from, unseen, TILE_SIZE * 20, TILE_SIZE * 30, false, Random.ofClosure(() => 0))!;
        expect(Math.floor(spot.y / TILE_SIZE)).toBe(3);
    });

    it('skips spots in sight', () => {
        const { chunks, tileMap } = hairpinFloor();
        const isVisible = inViewByClosure((point : { x : number }) => point.x < (8 * TILE_SIZE));
        for (let i = 0; i < 10; i++) {
            const spot = offscreenSpot(chunks, tileMap, from, isVisible, 0, TILE_SIZE * 12, false, Random.ofClosure(() => i / 10))!;
            expect(spot.x).toBeGreaterThanOrEqual(8 * TILE_SIZE);
        }
    });

    it('falls back to the nearest walk past the minimum when nothing is in range', () => {
        const { chunks, tileMap } = hairpinFloor();
        const isVisible = inViewByClosure((point : { y : number }) => point.y < 3 * TILE_SIZE);
        const spot = offscreenSpot(chunks, tileMap, from, isVisible, TILE_SIZE * 2, TILE_SIZE * 5, false, Random.ofClosure(() => 0.5))!;
        expect(tileOf(spot)).toBe('12,3');
    });
});
