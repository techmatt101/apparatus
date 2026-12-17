import { CHUNK_TILES, LAST_TILE, tileIndex } from '../../contract/world/constants';
import { ChunkOpenings, openingOn, TilePoint } from '../../contract/world/chunk';
import { Room } from '../../contract/world/rooms';
import { TileType } from '../../contract/world/TileType';
import { MAX_DOOR_WIDTH } from './doorways';
import { SIDES, FloorPlan } from './FloorPlan';
import { isSurroundedByFloor } from './rasterise';

/** The widest a cul-de-sac's way in can be: a doorway. A room open to the floor beside it along more than that is part of that floor. */
const TUCKED_WAY_IN : number = MAX_DOOR_WIDTH;

/** Whether a chunk has only the one way in or out. */
export function isDeadEndChunk(openings : ChunkOpenings) : boolean {
    let open : number = 0;
    for (let i = 0; i < SIDES.length; i++) {
        if (openingOn(openings, SIDES[i]) !== null) open++;
    }
    return open === 1;
}

export function isPassableTile(tile : number) : boolean {
    return tile === TileType.FLOOR || tile === TileType.DOOR;
}

function isOwn(room : Room, x : number, y : number) : boolean {
    return x >= room.x && x < room.x + room.width && y >= room.y && y < room.y + room.height;
}

/** Floor or a door, in the chunk, outside the room. */
function isRest(tiles : Uint8Array, room : Room, x : number, y : number) : boolean {
    return x >= 0 && x <= LAST_TILE && y >= 0 && y <= LAST_TILE && !isOwn(room, x, y) && isPassableTile(tiles[tileIndex(x, y)]);
}

function isOwnFloor(tiles : Uint8Array, room : Room, x : number, y : number) : boolean {
    return isOwn(room, x, y) && isPassableTile(tiles[tileIndex(x, y)]);
}

/**
 * Whether a room is a cul-de-sac: it has one way in, no wider than a doorway (the floor and doors
 * just outside its rectangle that open into it, all side by side), and with every tile of its
 * rectangle taken out, the rest of the chunk's floor (and every way out of the chunk with it) is
 * still all joined up, so nobody needs to go through it to get anywhere.
 */
export function isCulDeSac(tiles : Uint8Array, room : Room) : boolean {
    const wayIn = wayInto(tiles, room);
    if (wayIn === null || wayIn.length === 0) return false;
    // Side by side: each tile touches another (corners count), so with three or fewer, there are at least one fewer touching pairs than tiles.
    let touching : number = 0;
    for (let i = 0; i < wayIn.length; i++) {
        for (let j = i + 1; j < wayIn.length; j++) {
            if (Math.abs(wayIn[i].x - wayIn[j].x) <= 1 && Math.abs(wayIn[i].y - wayIn[j].y) <= 1) touching++;
        }
    }
    if (touching < wayIn.length - 1) return false;
    // The rest of the floor, walked from the way in.
    let rest : number = 0;
    for (let y = 0; y <= LAST_TILE; y++) {
        for (let x = 0; x <= LAST_TILE; x++) {
            if (isRest(tiles, room, x, y)) rest++;
        }
    }
    const reached = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    const queue : i32[] = [tileIndex(wayIn[0].x, wayIn[0].y)];
    reached[queue[0]] = 1;
    for (let head = 0; head < queue.length; head++) {
        const x = queue[head] % CHUNK_TILES, y = Math.floor(f64(queue[head]) / CHUNK_TILES);
        const entries = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
        for (let k = 0; k < entries.length; k++) {
            const entry = entries[k];
            const nx = entry[0];
            const ny = entry[1];
            if (!isRest(tiles, room, nx, ny) || reached[tileIndex(nx, ny)] === 1) continue;
            reached[tileIndex(nx, ny)] = 1;
            queue.push(tileIndex(nx, ny));
        }
    }
    return queue.length === rest;
}

/**
 * The floor and doors just outside a room's rectangle that open into it, or null if there are more
 * of them than a doorway (TUCKED_WAY_IN), as for a room open to the floor beside it.
 */
export function wayInto(tiles : Uint8Array, room : Room) : TilePoint[] | null {
    const right = room.x + room.width, bottom = room.y + room.height;
    const wayIn : TilePoint[] = [];
    for (let y = room.y - 1; y <= bottom; y++) {
        for (let x = room.x - 1; x <= right; x++) {
            if (!isRest(tiles, room, x, y) || !(isOwnFloor(tiles, room, x - 1, y) || isOwnFloor(tiles, room, x + 1, y)
                || isOwnFloor(tiles, room, x, y - 1) || isOwnFloor(tiles, room, x, y + 1))) continue;
            if (wayIn.length === TUCKED_WAY_IN) return null;
            wayIn.push({ x, y });
        }
    }
    return wayIn;
}

export function tilesOf(rect : Room) : number[] {
    const tiles : number[] = [];
    for (let y = rect.y; y < rect.y + rect.height; y++) {
        for (let x = rect.x; x < rect.x + rect.width; x++) tiles.push(tileIndex(x, y));
    }
    return tiles;
}

/** Every floor tile of a room. */
export function floorTilesInRoom(plan : FloorPlan, room : Room) : TilePoint[] {
    const tiles : TilePoint[] = [];
    for (let y = room.y; y < room.y + room.height; y++) {
        for (let x = room.x; x < room.x + room.width; x++) {
            if (plan.isFloor(x, y)) tiles.push({ x, y });
        }
    }
    return tiles;
}

/** Floor that was floor before the walls went up, and that the walk hasn't reached. */
function isCutOff(floor : Uint8Array, wasFloor : Uint8Array, reached : Uint8Array, x : number, y : number) : boolean {
    return x >= 0 && x <= LAST_TILE && y >= 0 && y <= LAST_TILE
        && floor[tileIndex(x, y)] === 1 && wasFloor[tileIndex(x, y)] === 1 && reached[tileIndex(x, y)] === 0;
}

function isReached(reached : Uint8Array, x : number, y : number) : boolean {
    return x >= 0 && x <= LAST_TILE && y >= 0 && y <= LAST_TILE && reached[tileIndex(x, y)] === 1;
}

/** Takes away walls (of `walls`, first first) until every tile that was floor before they went up can be walked to from `start` again. */
export function joinCutOffFloor(plan : FloorPlan, wasFloor : Uint8Array, start : number, walls : readonly number[]) : void {
    const floor = plan.floor;
    for (;;) {
        const reached = new Uint8Array(floor.length);
        const queue : i32[] = [i32(start)];
        reached[i32(start)] = 1;
        while (queue.length > 0) {
            const index = queue.pop()!;
            const x = index % CHUNK_TILES, y = Math.floor(f64(index) / CHUNK_TILES);
            const entries = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                const nx = entry[0];
                const ny = entry[1];
                if (nx < 0 || nx > LAST_TILE || ny < 0 || ny > LAST_TILE) continue;
                const next = tileIndex(nx, ny);
                if (floor[next] === 1 && reached[next] === 0) {
                    reached[next] = 1;
                    queue.push(next);
                }
            }
        }
        let bridge : i32 = -1;
        for (let w = 0; w < walls.length; w++) {
            const index = i32(walls[w]);
            if (floor[index] === 1) continue;
            const x = index % CHUNK_TILES, y = Math.floor(f64(index) / CHUNK_TILES);
            const isCutOffBeside = isCutOff(floor, wasFloor, reached, x + 1, y) || isCutOff(floor, wasFloor, reached, x - 1, y)
                || isCutOff(floor, wasFloor, reached, x, y + 1) || isCutOff(floor, wasFloor, reached, x, y - 1);
            if (isCutOffBeside && (isReached(reached, x + 1, y) || isReached(reached, x - 1, y) || isReached(reached, x, y + 1) || isReached(reached, x, y - 1))) {
                bridge = index;
                break;
            }
        }
        if (bridge < 0) return;
        floor[bridge] = 1;
    }
}

export function openTilesInRoom(plan : FloorPlan, room : Room) : TilePoint[] {
    const openTiles : TilePoint[] = [];
    for (let y = room.y; y < room.y + room.height; y++) {
        for (let x = room.x; x < room.x + room.width; x++) {
            if (isSurroundedByFloor(plan, x, y)) {
                openTiles.push({ x, y });
            }
        }
    }
    return openTiles;
}
