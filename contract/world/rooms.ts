import { CHUNK_TILES, tileIndex } from './constants';

/** Rooms are stored flat in ChunkData.rooms as [x, y, width, height, type, zone, ...] in chunk-local tiles. */
export const ROOM_STRIDE : i32 = 6;
/** Where in a room's entry its zone (which sets how it's themed) is kept. */
export const ROOM_ZONE : i32 = 5;
export const NO_ROOM : i32 = 255;

/**
 * Which kind of room each tile of a chunk belongs to, or NO_ROOM for corridors. Where two
 * rooms overlap, the first one wins.
 */
export function roomTypeGrid(rooms : Uint8Array) : Uint8Array {
    const grid = new Uint8Array(CHUNK_TILES * CHUNK_TILES).fill(NO_ROOM);
    for (let i = rooms.length - ROOM_STRIDE; i >= 0; i -= ROOM_STRIDE) {
        for (let y = rooms[i + 1]; y < rooms[i + 1] + rooms[i + 3]; y++) {
            for (let x = rooms[i]; x < rooms[i] + rooms[i + 2]; x++) {
                grid[tileIndex(x, y)] = rooms[i + 4];
            }
        }
    }
    return grid;
}

export class Room {
    x : number = 0;
    y : number = 0;
    width : number = 0;
    height : number = 0;
}

/** A room of a chunk's data, by its index. */
export function roomOf(rooms : Uint8Array, index : number) : Room {
    const at = i32(index * ROOM_STRIDE);
    return { x: rooms[at], y: rooms[at + 1], width: rooms[at + 2], height: rooms[at + 3] };
}
