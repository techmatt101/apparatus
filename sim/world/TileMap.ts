import { chunkIndexOf, ChunkSource } from './ChunkStreamer';
import { ChunkData } from '../../contract/world/chunk';
import { CHUNK_SHIFT, LAST_TILE, TILE_SIZE } from '../../contract/world/constants';
import { Random } from '../../contract/math/random';
import { castRay, hasClearLine } from './raycast';
import { SolidTiles, TileWriter } from './solidTiles';
import { TileType } from '../../contract/world/TileType';
import { ROOM_STRIDE } from '../../contract/world/rooms';
import { IVector } from '../../contract/world/IVector';
import { Vector } from '../geometry/Vector';
import { RoomIds, tileKey } from './pathfinding';
import { Listener } from '../util/Signal';

const ROOMS_PER_CHUNK : number = 64;

/** What a room or zone lookup gives where there is none: a corridor, or an unloaded part of the world. */
export const NOWHERE : number = -1;

export class TileMap<D extends ChunkData = ChunkData> implements SolidTiles, TileWriter, RoomIds {
    private chunks : ChunkSource<D>;
    private cachedChunk : D | null = null;
    private edits : number = 0;
    /** What `chunksNear` gives, filled afresh each time it's asked. */
    private nearby : D[] = [];

    constructor(chunks : ChunkSource<D>) {
        this.chunks = chunks;
        chunks.unloaded.on(new ForgetsUnloadedChunk<D>(this));
    }

    /** Stops remembering a chunk that's been unloaded as the last one looked at. */
    forget(chunk : D) : void {
        if (this.cachedChunk === chunk) {
            this.cachedChunk = null;
        }
    }

    get version() : number {
        return this.chunks.version + this.edits;
    }

    tileAt(tileX : number, tileY : number) : TileType {
        const chunk = this.chunkAtTile(tileX, tileY);
        if (chunk === null) {
            return TileType.ROCK;
        }
        return chunk.tiles[(i32(tileX) & LAST_TILE) + ((i32(tileY) & LAST_TILE) << CHUNK_SHIFT)];
    }

    setTile(tileX : number, tileY : number, type : TileType) : void {
        const chunk = this.chunkAtTile(tileX, tileY);
        if (chunk === null) return;
        chunk.tiles[(i32(tileX) & LAST_TILE) + ((i32(tileY) & LAST_TILE) << CHUNK_SHIFT)] = type;
        this.edits++;
    }

    /** The type of room a world point is in (as the chunk records it), or NOWHERE in corridors and unloaded parts of the world. */
    roomTypeAt(point : IVector) : number {
        const tileX = Math.floor(point.x / TILE_SIZE), tileY = Math.floor(point.y / TILE_SIZE);
        const chunk = this.chunkAtTile(tileX, tileY);
        if (chunk === null) return NOWHERE;
        const x = i32(tileX) & LAST_TILE, y = i32(tileY) & LAST_TILE;
        const rooms = chunk.rooms;
        for (let i = 0; i < rooms.length; i += ROOM_STRIDE) {
            // First room wins where rooms overlap, matching how the floor is drawn.
            if (isInRoomAt(rooms, i, x, y)) {
                return rooms[i + 4];
            }
        }
        return NOWHERE;
    }

    /** Which zone a world point is in (as its chunk records it), or NOWHERE in unloaded parts of the world. */
    zoneAt(point : IVector) : number {
        const chunk = this.chunkAtTile(Math.floor(point.x / TILE_SIZE), Math.floor(point.y / TILE_SIZE));
        return chunk === null ? NOWHERE : chunk.zone;
    }

    /** An id for the room a tile is in, unique among loaded chunks, or -1 in corridors and unloaded parts of the world. */
    roomIdAt(tileX : number, tileY : number) : number {
        const chunk = this.chunkAtTile(tileX, tileY);
        if (chunk === null) return -1;
        const x = i32(tileX) & LAST_TILE, y = i32(tileY) & LAST_TILE;
        const rooms = chunk.rooms;
        for (let i = 0; i < rooms.length; i += ROOM_STRIDE) {
            if (isInRoomAt(rooms, i, x, y)) {
                return tileKey(chunk.cx, chunk.cy) * ROOMS_PER_CHUNK + i32(i / ROOM_STRIDE);
            }
        }
        return -1;
    }

    isSolidTile(tileX : number, tileY : number) : boolean {
        return this.tileAt(tileX, tileY) !== TileType.FLOOR;
    }

    /** Whether the tile under a world point is solid. */
    isSolidAt(x : number, y : number) : boolean {
        return this.isSolidTile(Math.floor(x / TILE_SIZE), Math.floor(y / TILE_SIZE));
    }

    raycast(originX : number, originY : number, directionX : number, directionY : number, maxDistance : number) : number {
        return castRay(this, originX, originY, directionX, directionY, maxDistance);
    }

    hasLineOfSight(from : IVector, to : IVector) : boolean {
        return hasClearLine(this, from.x, from.y, to.x, to.y);
    }

    forEachCornerNear(x : number, y : number, radius : number, visit : (cornerX : number, cornerY : number) => void) : void {
        const radiusSquared = radius * radius;
        for (let cy = chunkIndexOf(y - radius); cy <= chunkIndexOf(y + radius); cy++) {
            for (let cx = chunkIndexOf(x - radius); cx <= chunkIndexOf(x + radius); cx++) {
                const chunk = this.chunks.chunkAt(cx, cy);
                if (chunk === null) continue;
                const corners = chunk.corners;
                for (let i = 0; i < corners.length; i += 2) {
                    const dx = corners[i] - x, dy = corners[i + 1] - y;
                    if (dx * dx + dy * dy <= radiusSquared) {
                        visit(corners[i], corners[i + 1]);
                    }
                }
            }
        }
    }

    openFloorNear(point : IVector, radius : number) : Vector[] {
        const positions : Vector[] = [];
        const near = this.openFloorChunksNear(point, radius);
        for (let c = 0; c < near.length; c++) {
            const openFloor = near[c].openFloor;
            for (let i = 0; i < openFloor.length; i += 2) {
                if (isWithin(openFloor[i], openFloor[i + 1], point, radius)) positions.push(new Vector(openFloor[i], openFloor[i + 1]));
            }
        }
        return positions;
    }

    /** An open floor spot within `radius` of a point, picked at random, from those `wanted` allows if it's given. */
    randomOpenFloorNear(point : IVector, radius : number, random : Random, wanted : FloorSpots | null = null) : Vector | null {
        let chosen : Vector | null = null;
        let seen : number = 0;
        const near = this.openFloorChunksNear(point, radius);
        for (let c = 0; c < near.length; c++) {
            const openFloor = near[c].openFloor;
            for (let i = 0; i < openFloor.length; i += 2) {
                const x = openFloor[i], y = openFloor[i + 1];
                if (!isWithin(x, y, point, radius)) continue;
                if (wanted !== null && !wanted.isWanted(x, y)) continue;
                seen++;
                if (random.next() * seen < 1) {
                    chosen = new Vector(x, y);
                }
            }
        }
        return chosen;
    }

    /**
     * The loaded chunks that might hold something within `radius` of (x, y), row by row: one list kept by the map and
     * filled afresh on each call, so it allocates nothing once grown. Read it before asking again.
     */
    chunksNear(x : number, y : number, radius : number) : readonly D[] {
        const nearby = this.nearby;
        nearby.length = 0;
        const lastCy = chunkIndexOf(y + radius), lastCx = chunkIndexOf(x + radius);
        for (let cy = chunkIndexOf(y - radius); cy <= lastCy; cy++) {
            for (let cx = chunkIndexOf(x - radius); cx <= lastCx; cx++) {
                const chunk = this.chunks.chunkAt(cx, cy);
                if (chunk !== null) nearby.push(chunk);
            }
        }
        return nearby;
    }

    /**
     * The open floor spots within `radius` of a point, as `openFloorNear` finds them, written into the first of `out`
     * (grown with new Vectors only when it's too short): returns how many. Nothing allocated once `out` is long enough.
     */
    openFloorNearInto(point : IVector, radius : number, out : Vector[]) : i32 {
        let found : i32 = 0;
        const nearby = this.chunksNear(point.x, point.y, radius);
        for (let c = 0; c < nearby.length; c++) {
            const openFloor = nearby[c].openFloor;
            for (let i = 0; i < openFloor.length; i += 2) {
                const x = openFloor[i], y = openFloor[i + 1];
                if (!isWithin(x, y, point, radius)) continue;
                if (found === out.length) out.push(new Vector(0, 0));
                out[found++].set(x, y);
            }
        }
        return found;
    }

    /**
     * `randomOpenFloorNear` with the same draws, the spot written into `out`: returns whether there was one (`out`
     * left as it was if not). Allocates nothing.
     */
    randomOpenFloorNearInto(point : IVector, radius : number, random : Random, out : Vector, wanted : FloorSpots | null = null) : boolean {
        let seen : number = 0;
        const nearby = this.chunksNear(point.x, point.y, radius);
        for (let c = 0; c < nearby.length; c++) {
            const openFloor = nearby[c].openFloor;
            for (let i = 0; i < openFloor.length; i += 2) {
                const x = openFloor[i], y = openFloor[i + 1];
                if (!isWithin(x, y, point, radius)) continue;
                if (wanted !== null && !wanted.isWanted(x, y)) continue;
                seen++;
                if (random.next() * seen < 1) out.set(x, y);
            }
        }
        return seen > 0;
    }

    /** The loaded chunk a tile is in, if it's loaded. */
    chunkAtTile(tileX : number, tileY : number) : D | null {
        const cx = i32(tileX) >> CHUNK_SHIFT, cy = i32(tileY) >> CHUNK_SHIFT;
        const cached = this.cachedChunk;
        if (cached !== null && cached.cx === cx && cached.cy === cy) {
            return cached;
        }
        const chunk = this.chunks.chunkAt(cx, cy);
        if (chunk !== null) {
            this.cachedChunk = chunk;
        }
        return chunk;
    }

    /** The loaded chunks whose open floor might be within `radius` of a point, row by row. */
    private openFloorChunksNear(point : IVector, radius : number) : D[] {
        const near : D[] = [];
        for (let cy = chunkIndexOf(point.y - radius); cy <= chunkIndexOf(point.y + radius); cy++) {
            for (let cx = chunkIndexOf(point.x - radius); cx <= chunkIndexOf(point.x + radius); cx++) {
                const chunk = this.chunks.chunkAt(cx, cy);
                if (chunk !== null) near.push(chunk);
            }
        }
        return near;
    }
}

function isWithin(x : number, y : number, point : IVector, radius : number) : boolean {
    const dx = x - point.x, dy = y - point.y;
    return dx * dx + dy * dy <= radius * radius;
}

/** Which open floor spots will do (as world points), for `randomOpenFloorNear`: a small named class beside its user. */
export interface FloorSpots {
    isWanted(x : number, y : number) : boolean;
}

/** Forgets the chunk a TileMap last looked at when it's unloaded. */
class ForgetsUnloadedChunk<D extends ChunkData> extends Listener<D> {
    private readonly map : TileMap<D>;

    constructor(map : TileMap<D>) {
        super();
        this.map = map;
    }

    hear(chunk : D) : void {
        this.map.forget(chunk);
    }
}

/** Whether a chunk's tile (x, y) is in the room whose record starts at `i` in its `rooms`. */
function isInRoomAt(rooms : Uint8Array, i : i32, x : i32, y : i32) : boolean {
    const left = i32(rooms[i]), top = i32(rooms[i + 1]);
    return x >= left && x < left + i32(rooms[i + 2]) && y >= top && y < top + i32(rooms[i + 3]);
}
