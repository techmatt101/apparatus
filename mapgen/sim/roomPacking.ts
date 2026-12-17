import { CHUNK_TILES, LAST_TILE, tileIndex } from '../../contract/world/constants';
import { randomInt, Random } from '../../contract/math/random';
import { ChunkOpenings, EdgeOpening, TilePoint } from '../../contract/world/chunk';
import { Room } from '../../contract/world/rooms';
import { FloorPlan, INNER_MAX, INNER_MIN, SIDES } from './FloorPlan';

export function placeRoom(random : Random, minSize : number, maxSize : number) : Room {
    const width = randomInt(random, minSize, maxSize);
    const height = randomInt(random, minSize, maxSize);
    return {
        x: randomInt(random, INNER_MIN, INNER_MAX - width + 1),
        y: randomInt(random, INNER_MIN, INNER_MAX - height + 1),
        width,
        height,
    };
}

export function roomCentre(room : Room, corridorWidth : number) : TilePoint {
    return {
        x: room.x + Math.floor((room.width - corridorWidth) / 2),
        y: room.y + Math.floor((room.height - corridorWidth) / 2),
    };
}

function distanceTo(room : Room, point : TilePoint) : number {
    return Math.hypot(room.x + room.width / 2 - point.x, room.y + room.height / 2 - point.y);
}

export function nearestRoom(rooms : Room[], point : TilePoint) : Room {
    let nearest = rooms[0];
    for (let i = 1; i < rooms.length; i++) {
        if (distanceTo(rooms[i], point) < distanceTo(nearest, point)) {
            nearest = rooms[i];
        }
    }
    return nearest;
}

/** Takes a tile off a room's longer side (never below `smallest`), or returns false if it's as small as it goes. */
export function shrink(room : Room, smallest : number) : boolean {
    if (room.width > smallest && (room.width >= room.height || room.height <= smallest)) {
        room.width--;
    } else if (room.height > smallest) {
        room.height--;
    } else {
        return false;
    }
    return true;
}

export function carveRoom(plan : FloorPlan, room : Room) : void {
    plan.carveInterior(room.x, room.y, room.x + room.width - 1, room.y + room.height - 1);
}

/** Says where a corridor in from a chunk's opening runs to: a small named class beside its layout. */
export interface CorridorEnd {
    /** Where the corridor from `start` (its first tile inside the border), `width` wide, runs to. */
    endFor(start : TilePoint, width : number) : TilePoint;
}

/**
 * Carves each of the chunk's openings, and a corridor in from it to the spot `to` gives: as wide
 * as the opening, or as `corridorWidth` if that's wider.
 */
export function connectOpenings(plan : FloorPlan, openings : ChunkOpenings, corridorWidth : number, to : CorridorEnd) : void {
    connect(plan, openings.top, corridorWidth, to, true, 0, INNER_MIN);
    connect(plan, openings.bottom, corridorWidth, to, true, LAST_TILE, INNER_MAX);
    connect(plan, openings.left, corridorWidth, to, false, 0, INNER_MIN);
    connect(plan, openings.right, corridorWidth, to, false, LAST_TILE, INNER_MAX);
}

function connect(plan : FloorPlan, opening : EdgeOpening | null, corridorWidth : number, to : CorridorEnd,
    isHorizontalEdge : boolean, borderIndex : number, firstInnerIndex : number) : void {
    if (opening === null) return;
    plan.carveBorderOpening(opening, isHorizontalEdge, borderIndex);
    const width = Math.max(opening.width, corridorWidth);
    const start = new TilePoint();
    start.x = isHorizontalEdge ? opening.start : firstInnerIndex;
    start.y = isHorizontalEdge ? firstInnerIndex : opening.start;
    plan.carveCorridor(start, to.endFor(start, width), width, isHorizontalEdge);
}

/** Running totals of a chunk's floor, so how much floor any rectangle of it holds takes four lookups. */
export function floorSums(floor : Uint8Array) : Int16Array {
    const stride : i32 = CHUNK_TILES + 1;
    const sums = new Int16Array(stride * stride);
    for (let y = 0; y < CHUNK_TILES; y++) {
        let row : i32 = 0;
        for (let x = 0; x < CHUNK_TILES; x++) {
            row += floor[tileIndex(x, y)];
            sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
        }
    }
    return sums;
}

/** How many floor tiles lie between (x0, y0) and (x1, y1), corners included, leaving out anything past the chunk's edge. */
export function floorBetween(sums : Int16Array, x0 : number, y0 : number, x1 : number, y1 : number) : number {
    const left = Math.max(x0, 0), top = Math.max(y0, 0), right = Math.min(x1, LAST_TILE), bottom = Math.min(y1, LAST_TILE);
    if (left > right || top > bottom) return 0;
    const stride : number = CHUNK_TILES + 1;
    return sums[i32((bottom + 1) * stride + right + 1)] - sums[i32(top * stride + right + 1)] - sums[i32((bottom + 1) * stride + left)] + sums[i32(top * stride + left)];
}

/**
 * Finds a spot in the rock for another room and carves it: walled off from all the floor already
 * carved, and on one side exactly `gap` tiles from a stretch of it at least `doorway` tiles long,
 * with a doorway that wide through the gap (with no gap, the room is open along that side instead).
 * It never butts up against another room. Tries each gap in turn, then smaller and smaller rooms
 * (never with more floor than `areaBelow`); null if nothing fits.
 */
export function fitRoom(plan : FloorPlan, rooms : readonly Room[], random : Random, size : readonly number[], areaBelow : number,
    gaps : readonly number[], doorway : number) : Room | null {
    const smallest = size[0];
    // Only its size, before it has a place.
    const room = new Room();
    room.width = randomInt(random, smallest, size[1]);
    room.height = randomInt(random, smallest, size[1]);
    while (room.width * room.height > areaBelow && shrink(room, smallest));
    if (room.width * room.height > areaBelow) return null;
    const sums = floorSums(plan.floor);
    do {
        for (let i = 0; i < gaps.length; i++) {
            const fitted = fitRoomOfSize(plan, sums, rooms, random, room.width, room.height, gaps[i], doorway);
            if (fitted !== null) return fitted;
        }
    } while (shrink(room, smallest));
    return null;
}

/** Whether a room this size at (x, y) would touch (or overlap) any of `rooms`. */
function isNextToRoom(rooms : readonly Room[], x : number, y : number, width : number, height : number) : boolean {
    for (let i = 0; i < rooms.length; i++) {
        const other = rooms[i];
        if (x - 1 < other.x + other.width && other.x < x + width + 1 && y - 1 < other.y + other.height && other.y < y + height + 1) return true;
    }
    return false;
}

function fitRoomOfSize(plan : FloorPlan, sums : Int16Array, rooms : readonly Room[], random : Random, width : number, height : number,
    gap : number, doorway : number) : Room | null {
    // Each way it could go, five numbers apiece: where the room is, which side the doorway's on, and the stretch of floor it can meet.
    const options : number[] = [];
    for (let y = INNER_MIN; y + height - 1 <= INNER_MAX; y++) {
        for (let x = INNER_MIN; x + width - 1 <= INNER_MAX; x++) {
            // A wall all round (or with no gap, at least nothing in the way), so it never runs into anything.
            const wall = Math.min(gap, 1);
            if (floorBetween(sums, x - wall, y - wall, x + width - 1 + wall, y + height - 1 + wall) > 0 || isNextToRoom(rooms, x, y, width, height)) continue;
            for (let side = 0; side < SIDES.length; side++) {
                const isHorizontal = side < 2;
                const line = side === 0 ? y - gap - 1 : side === 1 ? y + height + gap : side === 2 ? x - gap - 1 : x + width + gap;
                if (line < INNER_MIN || line > INNER_MAX) continue;
                const from = isHorizontal ? x : y, to = from + (isHorizontal ? width : height) - 1;
                // And nothing between it and the floor on the doorway's side, so the passage to it is walled both sides.
                const nearest = side === 0 || side === 2 ? line + 1 : line - gap;
                const isClear = isHorizontal
                    ? floorBetween(sums, from - 1, nearest, to + 1, nearest + gap - 1) === 0
                    : floorBetween(sums, nearest, from - 1, nearest + gap - 1, to + 1) === 0;
                if (!isClear) continue;
                let runStart : number = -1;
                for (let along = from; along <= to + 1; along++) {
                    const isFloor = along <= to && plan.floor[isHorizontal ? tileIndex(along, line) : tileIndex(line, along)] === 1;
                    if (isFloor && runStart < 0) runStart = along;
                    if (!isFloor && runStart >= 0) {
                        if (along - runStart >= doorway) {
                            options.push(x);
                            options.push(y);
                            options.push(side);
                            options.push(runStart);
                            options.push(along - 1);
                        }
                        runStart = -1;
                    }
                }
            }
        }
    }
    if (options.length === 0) return null;
    const pick = i32(randomInt(random, 0, f64(options.length) / 5 - 1) * 5);
    const sliceResult = options.slice(pick, pick + 5);
    const x = sliceResult[0];
    const y = sliceResult[1];
    const side = sliceResult[2];
    const runStart = sliceResult[3];
    const runEnd = sliceResult[4];
    const room : Room = { x, y, width, height };
    carveRoom(plan, room);
    const at = randomInt(random, runStart, runEnd - doorway + 1);
    for (let out = 1; out <= gap; out++) {
        for (let along = at; along < at + doorway; along++) {
            if (side === 0) plan.floor[tileIndex(along, y - out)] = 1;
            else if (side === 1) plan.floor[tileIndex(along, y + height - 1 + out)] = 1;
            else if (side === 2) plan.floor[tileIndex(x - out, along)] = 1;
            else plan.floor[tileIndex(x + width - 1 + out, along)] = 1;
        }
    }
    return room;
}
