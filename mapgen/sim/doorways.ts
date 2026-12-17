import { CHUNK_TILES, LAST_TILE, tileIndex } from '../../contract/world/constants';
import { ChunkDoor } from '../../contract/world/chunk';
import { Room } from '../../contract/world/rooms';
import { Random } from '../../contract/math/random';
import { FloorPlan } from './FloorPlan';

export const MAX_DOOR_WIDTH : number = 3;

export function isNextToDoor(a : ChunkDoor, b : ChunkDoor) : boolean {
    for (let i = 0; i < a.width; i++) {
        const ax = a.x + (a.isHorizontal ? i : 0), ay = a.y + (a.isHorizontal ? 0 : i);
        for (let j = 0; j < b.width; j++) {
            const bx = b.x + (b.isHorizontal ? j : 0), by = b.y + (b.isHorizontal ? 0 : j);
            if (Math.abs(ax - bx) <= 1 && Math.abs(ay - by) <= 1) return true;
        }
    }
    return false;
}

class RoomSide {
    /** The line of tiles just outside the wall: fixed coordinate, and the span along it. */
    line! : number;
    from! : number;
    to! : number;
    isHorizontal! : boolean;
    /** Which way is away from the room, along the fixed axis. */
    outward! : number;
}

export function sidesOf(room : Room) : RoomSide[] {
    const right = room.x + room.width - 1, bottom = room.y + room.height - 1;
    return [
        { line: room.y - 1, from: room.x, to: right, isHorizontal: true, outward: -1 },
        { line: bottom + 1, from: room.x, to: right, isHorizontal: true, outward: 1 },
        { line: room.x - 1, from: room.y, to: bottom, isHorizontal: false, outward: -1 },
        { line: right + 1, from: room.y, to: bottom, isHorizontal: false, outward: 1 },
    ];
}

/** The tile `along` the side and `out` from it (away from the room), across... */
function sideX(side : RoomSide, along : number, out : number) : number {
    return side.isHorizontal ? along : side.line + out * side.outward;
}

/** ...and down. */
function sideY(side : RoomSide, along : number, out : number) : number {
    return side.isHorizontal ? side.line + out * side.outward : along;
}

function isFloorAt(plan : FloorPlan, side : RoomSide, along : number, out : number) : boolean {
    return plan.isFloor(sideX(side, along, out), sideY(side, along, out));
}

function isInAnyRoom(rooms : Room[], x : number, y : number) : boolean {
    for (let i = 0; i < rooms.length; i++) {
        const room = rooms[i];
        if (x >= room.x && x < room.x + room.width && y >= room.y && y < room.y + room.height) return true;
    }
    return false;
}

/** Floor on the side's line that's in no room: a gap in the wall. */
function isGap(plan : FloorPlan, rooms : Room[], side : RoomSide, along : number) : boolean {
    return isFloorAt(plan, side, along, 0) && !isInAnyRoom(rooms, sideX(side, along, 0), sideY(side, along, 0));
}

function isTaken(taken : Uint8Array, x : number, y : number) : boolean {
    return x >= 0 && x <= LAST_TILE && y >= 0 && y <= LAST_TILE && taken[tileIndex(x, y)] === 1;
}

/**
 * Hangs doors in rooms' doorways: wherever a corridor meets a room through a narrow gap in its
 * wall (walls either side, and the corridor just as wide where it meets the gap). Wide openings and spots where rooms
 * overlap stay open plan. Each doorway gets a door at `doorChance`.
 */
export function roomDoors(plan : FloorPlan, rooms : Room[], random : Random, doorChance : number) : ChunkDoor[] {
    const doors : ChunkDoor[] = [];
    /** Door tiles and the tiles either side of them, so doors never end up back to back. */
    const taken = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    for (let r = 0; r < rooms.length; r++) {
        const sides = sidesOf(rooms[r]);
        for (let s = 0; s < sides.length; s++) {
            const side = sides[s];
            if (side.line <= 0 || side.line >= LAST_TILE) continue;
            for (let along = side.from; along <= side.to; along++) {
                if (!isGap(plan, rooms, side, along) || (along > side.from && isGap(plan, rooms, side, along - 1))) continue;
                let end = along;
                while (end + 1 <= side.to && isGap(plan, rooms, side, end + 1)) end++;
                const width = end - along + 1;
                const isWalledIn = !isFloorAt(plan, side, along - 1, 0) && !isFloorAt(plan, side, end + 1, 0)
                    && !isFloorAt(plan, side, along - 1, 1) && !isFloorAt(plan, side, end + 1, 1);
                let leadsOn = true;
                let isFree = true;
                for (let i = along; i <= end; i++) {
                    // Both ways: into the room as well as out of it (a maze's wall can stand right inside its doorway).
                    if (!isFloorAt(plan, side, i, 1) || !isFloorAt(plan, side, i, -1)) leadsOn = false;
                    if (isTaken(taken, sideX(side, i, 0), sideY(side, i, 0)) || isTaken(taken, sideX(side, i, 1), sideY(side, i, 1))) isFree = false;
                }
                if (width > MAX_DOOR_WIDTH || !isWalledIn || !leadsOn || !isFree || random.next() >= doorChance) continue;
                const door = new ChunkDoor();
                door.x = sideX(side, along, 0);
                door.y = sideY(side, along, 0);
                door.width = width;
                door.isHorizontal = side.isHorizontal;
                doors.push(door);
                for (let i = along; i <= end; i++) {
                    for (let out = -1; out <= 1; out++) {
                        taken[tileIndex(sideX(side, i, out), sideY(side, i, out))] = 1;
                    }
                }
            }
        }
    }
    return doors;
}
