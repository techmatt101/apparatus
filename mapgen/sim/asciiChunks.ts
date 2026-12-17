import { CHUNK_SHIFT, CHUNK_TILES, LAST_TILE, TILE_SIZE, chunkKey } from '../../contract/world/constants';
import { copyDoor, isCornerVertex, wallDirection, ChunkData, ChunkDoor, FloorTest } from '../../contract/world/chunk';
import { ROOM_STRIDE } from '../../contract/world/rooms';
import { TileType } from '../../contract/world/TileType';
import { isSurroundedByFloor } from './rasterise';

/** What each character of a hand-drawn map stands for (ASCII_CHARS has the characters). */
export enum AsciiSymbol {
    ROCK,
    WALL,
    FLOOR,
    DOOR,
}

/** The character each AsciiSymbol is drawn with, by symbol. */
export const ASCII_CHARS : string[] = [' ', '#', '.', 'D'];

/** The character a symbol is drawn with. */
export function asciiChar(symbol : AsciiSymbol) : string {
    return ASCII_CHARS[symbol];
}

/** What a map's character stands for: rock for any it doesn't know. */
export function asciiSymbolOf(char : string) : AsciiSymbol {
    const index = ASCII_CHARS.indexOf(char);
    return index === -1 ? AsciiSymbol.ROCK : index;
}

/** The tile each AsciiSymbol makes, by symbol. */
const TILE_BY_SYMBOL : TileType[] = [TileType.ROCK, TileType.WALL, TileType.FLOOR, TileType.DOOR];

/** A room in a hand-drawn world, in world tiles. */
export class AsciiRoom {
    x : number = 0;
    y : number = 0;
    width : number = 0;
    height : number = 0;
    /** What kind of room it is, as the game numbers them. */
    type : number = 0;
    /** Which zone's look the room has. */
    zone : number = 0;
}

export class AsciiOptions {
    rooms : AsciiRoom[] = [];
    /** The zone every chunk is in. */
    zone : number = 0;
    /** The zone of each chunk, by chunk coordinates, overriding `zone`; null for none. */
    chunkZone : ((cx : number, cy : number) => number) | null = null;
}

/** What's drawn at a tile of the rows: rock off their edges. */
function symbolAt(rows : string[], x : number, y : number) : AsciiSymbol {
    if (y < 0 || y >= rows.length) return AsciiSymbol.ROCK;
    const row = rows[i32(y)];
    if (x < 0 || x >= row.length) return AsciiSymbol.ROCK;
    return asciiSymbolOf(row.charAt(i32(x)));
}

/** The rows' floor: floor and doors (`doorsLetLightThrough`), or floor alone, for what light gets through. */
class AsciiFloor implements FloorTest {
    private readonly rows : string[];
    private readonly withDoors : boolean;

    constructor(rows : string[], withDoors : boolean) {
        this.rows = rows;
        this.withDoors = withDoors;
    }

    isFloor(x : number, y : number) : boolean {
        const symbol = symbolAt(this.rows, x, y);
        return symbol === AsciiSymbol.FLOOR || (this.withDoors && symbol === AsciiSymbol.DOOR);
    }
}

/** The chunks a map is drawn over, in the order the rows first reach them, each with its open floor and corners as they're found. */
class AsciiChunks {
    readonly list : ChunkData[] = [];
    readonly openFloor : number[][] = [];
    readonly corners : number[][] = [];
    private readonly byKey : Map<string, i32> = new Map<string, i32>();
    private readonly options : AsciiOptions;

    constructor(options : AsciiOptions) {
        this.options = options;
    }

    /** The place in `list` of the chunk a tile is in, made (empty) the first time. */
    indexFor(tileX : number, tileY : number) : i32 {
        const cx = i32(tileX) >> CHUNK_SHIFT, cy = i32(tileY) >> CHUNK_SHIFT;
        const key = chunkKey(cx, cy);
        if (this.byKey.has(key)) return this.byKey.get(key)!;
        const chunkZone = this.options.chunkZone;
        const chunk = emptyChunk(cx, cy, chunkZone !== null ? chunkZone(cx, cy) : this.options.zone);
        this.byKey.set(key, this.list.length);
        this.list.push(chunk);
        this.openFloor.push([]);
        this.corners.push([]);
        return this.list.length - 1;
    }
}

function emptyChunk(cx : number, cy : number, zone : number) : ChunkData {
    const chunk = new ChunkData();
    chunk.cx = cx;
    chunk.cy = cy;
    chunk.zone = zone;
    chunk.tiles = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    chunk.wallDirections = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    chunk.floorRotations = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    return chunk;
}

/**
 * Builds chunks from rows of tiles: '#' wall, '.' floor, 'D' closed door, ' ' rock. The top
 * left tile is world tile (0, 0). Runs of 'D' become doors, and walls, open floor and wall
 * corners are worked out the same way the real generator does. The chunks come in the order
 * the rows first reach them.
 */
export function asciiChunks(rows : string[], options : AsciiOptions = new AsciiOptions()) : ChunkData[] {
    const chunks = new AsciiChunks(options);
    const floor = new AsciiFloor(rows, true);
    const lightFloor = new AsciiFloor(rows, false);
    for (let tileY = 0; tileY < rows.length; tileY++) {
        for (let tileX = 0; tileX < rows[tileY].length; tileX++) {
            const at = chunks.indexFor(tileX, tileY);
            const chunk = chunks.list[at];
            const index = (tileX & LAST_TILE) + ((tileY & LAST_TILE) << CHUNK_SHIFT);
            const tile = TILE_BY_SYMBOL[symbolAt(rows, tileX, tileY)];
            chunk.tiles[index] = tile;
            if (tile === TileType.WALL) chunk.wallDirections[index] = wallDirection(floor, tileX, tileY);
            if (isSurroundedByFloor(lightFloor, tileX, tileY)) {
                chunks.openFloor[at].push((tileX + 0.5) * TILE_SIZE);
                chunks.openFloor[at].push((tileY + 0.5) * TILE_SIZE);
            }
            if (isCornerVertex(lightFloor, tileX, tileY)) {
                chunks.corners[at].push(tileX * TILE_SIZE);
                chunks.corners[at].push(tileY * TILE_SIZE);
            }
        }
    }
    const doorList = doorsIn(rows);
    for (let i = 0; i < doorList.length; i++) {
        const door = doorList[i];
        const own = copyDoor(door, i32(door.x) & LAST_TILE, i32(door.y) & LAST_TILE);
        chunks.list[chunks.indexFor(door.x, door.y)].doors.push(own);
    }
    const roomList = options.rooms;
    for (let i = 0; i < roomList.length; i++) {
        addRoom(chunks.list, roomList[i]);
    }
    for (let c = 0; c < chunks.list.length; c++) {
        chunks.list[c].openFloor = floatsOf(chunks.openFloor[c]);
        chunks.list[c].corners = floatsOf(chunks.corners[c]);
    }
    return chunks.list;
}

function floatsOf(values : number[]) : Float32Array {
    const floats = new Float32Array(values.length);
    for (let i = 0; i < values.length; i++) floats[i] = values[i] as f32;
    return floats;
}

/** Rooms are kept per chunk, so a room spanning several chunks is split into one piece per chunk. */
function addRoom(chunks : ChunkData[], room : AsciiRoom) : void {
    for (let c = 0; c < chunks.length; c++) {
        const chunk = chunks[c];
        const originX = chunk.cx * CHUNK_TILES, originY = chunk.cy * CHUNK_TILES;
        const left = Math.max(room.x, originX), top = Math.max(room.y, originY);
        const right = Math.min(room.x + room.width, originX + CHUNK_TILES);
        const bottom = Math.min(room.y + room.height, originY + CHUNK_TILES);
        if (right <= left || bottom <= top) continue;
        const length = chunk.rooms.length;
        const rooms = new Uint8Array(length + ROOM_STRIDE);
        rooms.set(chunk.rooms);
        rooms[length] = i32(left - originX);
        rooms[length + 1] = i32(top - originY);
        rooms[length + 2] = i32(right - left);
        rooms[length + 3] = i32(bottom - top);
        rooms[length + 4] = i32(room.type);
        rooms[length + 5] = i32(room.zone);
        chunk.rooms = rooms;
    }
}

/** One number for a tile of the rows, to remember it by. */
function rowKey(x : number, y : number) : number {
    return y * 65536 + x;
}

/**
 * Each run of 'D' tiles becomes one door. A run going across (or a lone 'D' with wall to its
 * left) hangs in a horizontal wall; otherwise it hangs in a vertical one. Coordinates are world tiles.
 */
function doorsIn(rows : string[]) : ChunkDoor[] {
    const seen = new Set<number>();
    const doors : ChunkDoor[] = [];
    for (let y = 0; y < rows.length; y++) {
        for (let x = 0; x < rows[y].length; x++) {
            if (symbolAt(rows, x, y) !== AsciiSymbol.DOOR || seen.has(rowKey(x, y))) continue;
            const isHorizontal = symbolAt(rows, x + 1, y) === AsciiSymbol.DOOR
                || (symbolAt(rows, x, y + 1) !== AsciiSymbol.DOOR && symbolAt(rows, x - 1, y) === AsciiSymbol.WALL);
            let width : number = 0;
            while (symbolAt(rows, x + (isHorizontal ? width : 0), y + (isHorizontal ? 0 : width)) === AsciiSymbol.DOOR) {
                seen.add(rowKey(x + (isHorizontal ? width : 0), y + (isHorizontal ? 0 : width)));
                width++;
            }
            const door = new ChunkDoor();
            door.x = x;
            door.y = y;
            door.width = width;
            door.isHorizontal = isHorizontal;
            doors.push(door);
        }
    }
    return doors;
}

/** Whether a door covers this tile (in the door's own coordinates). */
export function coversTile(door : ChunkDoor, x : number, y : number) : boolean {
    return door.isHorizontal
        ? y === door.y && x >= door.x && x < door.x + door.width
        : x === door.x && y >= door.y && y < door.y + door.width;
}
