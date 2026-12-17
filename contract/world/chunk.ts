import { Direction } from './Direction';

/** How an opening in a chunk's edge says it is one gap: `along` is null. */
export class EdgeOpening {
    start : number = 0;
    width : number = 0;
    /**
     * Where the opening is broken up rather than one gap: the tiles along the edge that are open, in
     * order, with start and width spanning them all: where a layout spanning several chunks crosses
     * the seam between two of them in many places. Null for one gap.
     */
    along : number[] | null = null;
}

/** A door's `gate` when it is no gate. */
export const NO_GATE : number = -1;
/** A door's `secretRoom` when it shuts in no secret room. */
export const NO_SECRET_ROOM : number = -1;

/**
 * A door hung in a room's doorway, in chunk-local tiles. The engine reads only where it is and how wide
 * (`x`, `y`, `width`, `isHorizontal`). `gate`, `secretRoom` and `switchAt` are Cake Adventure's, kept here as
 * game-owned extras the engine never reads: doors cross the WebAssembly edge as `ChunkDoor[]`, and asc's bindings
 * copy only a class with no base, so a game's own door class would lose them there. The engine makes a door with
 * `new ChunkDoor()` and copies one whole with `copyDoor`, so no engine code names them.
 */
export class ChunkDoor {
    /** The first door tile. */
    x : number = 0;
    y : number = 0;
    /** How many tiles across the doorway is. */
    width : number = 0;
    /** Runs left to right (in a top or bottom wall) rather than top to bottom. */
    isHorizontal : boolean = false;
    /** On the house's locked gate between two zones: the zone it leads into. NO_GATE on every other door. */
    gate : number = NO_GATE;
    /**
     * On the hidden door of a secret room (see secretDoorsIn): which of the chunk's rooms it shuts in,
     * counted from 0, or NO_SECRET_ROOM. Until it's found it looks and acts like plain wall (see Door.isHidden).
     */
    secretRoom : number = NO_SECRET_ROOM;
    /** A secret room's door only: the floor tile (chunk-local) out in the passage where the switch that opens it stands (see switchAt). */
    switchAt : TilePoint | null = null;
}

/** A copy of `door` moved to (`x`, `y`): its width, its run and everything a game says of it (its extras) kept. */
export function copyDoor(door : ChunkDoor, x : number, y : number) : ChunkDoor {
    const copy = new ChunkDoor();
    copy.x = x;
    copy.y = y;
    copy.width = door.width;
    copy.isHorizontal = door.isHorizontal;
    copy.gate = door.gate;
    copy.secretRoom = door.secretRoom;
    copy.switchAt = door.switchAt;
    return copy;
}

/** The four edges of a chunk (see openingOn). */
export enum ChunkEdge {
    TOP,
    BOTTOM,
    LEFT,
    RIGHT,
}

/** Indexed by ChunkEdge: the names its values had (a plan's gate records its side by them in the generation golden). */
export const CHUNK_EDGE_NAMES : string[] = [
    'top',
    'bottom',
    'left',
    'right',
];

export function chunkEdgeName(edge : ChunkEdge) : string {
    return CHUNK_EDGE_NAMES[edge];
}

/** A chunk's openings, one per edge: null where the edge is shut. */
export class ChunkOpenings {
    top! : EdgeOpening | null;
    bottom! : EdgeOpening | null;
    left! : EdgeOpening | null;
    right! : EdgeOpening | null;
}

/** A chunk's opening on this edge. */
export function openingOn(openings : ChunkOpenings, edge : ChunkEdge) : EdgeOpening | null {
    if (edge === ChunkEdge.TOP) return openings.top;
    if (edge === ChunkEdge.BOTTOM) return openings.bottom;
    if (edge === ChunkEdge.LEFT) return openings.left;
    return openings.right;
}

/**
 * One square of the world, as the engine needs it: its tiles, how they're drawn, its rooms and its doors,
 * and, once it's loaded, its key and its place in the list of loaded chunks. A game extends it with what
 * else it grows in a chunk.
 */
export class ChunkData {
    cx : number = 0;
    cy : number = 0;
    /** Which part of the world the chunk is in. The engine only ever compares it. */
    zone : number = 0;
    tiles : Uint8Array = new Uint8Array(0);
    wallDirections : Uint8Array = new Uint8Array(0);
    floorRotations : Uint8Array = new Uint8Array(0);
    corners : Float32Array = new Float32Array(0);
    openFloor : Float32Array = new Float32Array(0);
    /** [x, y, width, height, room type, zone, ...] in chunk-local tiles, see ROOM_STRIDE. */
    rooms : Uint8Array = new Uint8Array(0);
    doors : ChunkDoor[] = [];
    /** Its key (chunkKey) once it's loaded; empty before. */
    key : string = '';
    /** Where it is in its source's list of loaded chunks; -1 before it's loaded. */
    listIndex : i32 = -1;
}

export class TilePoint {
    x : number = 0;
    y : number = 0;
}

/** Says which tiles are floor (a FloorPlan, a chunk being drawn). */
export interface FloorTest {
    isFloor(x : number, y : number) : boolean;
}

/** Which way a wall tile faces, judged by where the floor next to it is. */
export function wallDirection(floor : FloorTest, x : number, y : number) : Direction {
    if (floor.isFloor(x, y + 1)) return Direction.NORTH;
    if (floor.isFloor(x, y - 1)) return Direction.SOUTH;
    if (floor.isFloor(x + 1, y)) return Direction.WEST;
    if (floor.isFloor(x - 1, y)) return Direction.EAST;
    if (floor.isFloor(x + 1, y + 1)) return Direction.NORTH_WEST;
    if (floor.isFloor(x - 1, y + 1)) return Direction.NORTH_EAST;
    if (floor.isFloor(x + 1, y - 1)) return Direction.SOUTH_WEST;
    if (floor.isFloor(x - 1, y - 1)) return Direction.SOUTH_EAST;
    return Direction.NONE;
}

/** Whether the tile corner at (vx, vy) is a corner of the walls, which light and sight lines bend round. */
export function isCornerVertex(letsLightThrough : FloorTest, vx : number, vy : number) : boolean {
    const topLeft = letsLightThrough.isFloor(vx - 1, vy - 1);
    const topRight = letsLightThrough.isFloor(vx, vy - 1);
    const bottomLeft = letsLightThrough.isFloor(vx - 1, vy);
    const bottomRight = letsLightThrough.isFloor(vx, vy);
    const floorCount = (topLeft ? 1 : 0) + (topRight ? 1 : 0) + (bottomLeft ? 1 : 0) + (bottomRight ? 1 : 0);
    const isDiagonalPair = floorCount === 2 && topLeft === bottomRight;
    return floorCount === 1 || floorCount === 3 || isDiagonalPair;
}

export function forEachDoorTile(door : ChunkDoor, visit : (x : number, y : number) => void) : void {
    for (let i = 0; i < door.width; i++) {
        visit(door.x + (door.isHorizontal ? i : 0), door.y + (door.isHorizontal ? 0 : i));
    }
}
