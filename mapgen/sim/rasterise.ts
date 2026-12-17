import { CHUNK_TILES, LAST_TILE, TILE_SIZE, tileIndex } from '../../contract/world/constants';
import { wallDirection, FloorTest } from '../../contract/world/chunk';
import { TileType } from '../../contract/world/TileType';

/** Anything that knows which tiles of a chunk (chunk-local, and past its edges where its ways out are) are floor, as a FloorPlan does. */
export function isNextToFloor(plan : FloorTest, x : number, y : number) : boolean {
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            if ((dx !== 0 || dy !== 0) && plan.isFloor(x + dx, y + dy)) {
                return true;
            }
        }
    }
    return false;
}

export function isSurroundedByFloor(plan : FloorTest, x : number, y : number) : boolean {
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (!plan.isFloor(x + dx, y + dy)) {
                return false;
            }
        }
    }
    return true;
}

/** What rasteriseChunk turns into a chunk's tiles. All in chunk-local tiles. */
export interface ChunkFloor extends FloorTest {
    /** Whether a door hangs on this tile (a door tile is floor too). */
    isDoorTile(x : number, y : number) : boolean;
    /** Whether the tile corner at (x, y) is one light and sight lines bend round (see isCornerVertex). */
    isCorner(x : number, y : number) : boolean;
    /**
     * How a floor tile's picture is turned, 0 to 3. Asked once for every floor tile without a door,
     * row by row from the top left, so a roll of a random number stays in its place among the chunk's others.
     */
    floorRotation(x : number, y : number) : number;
}

/** A chunk's tiles as rasteriseChunk lays them down, with its open floor and wall corners as world points. */
export class RasterisedChunk {
    tiles! : Uint8Array;
    wallDirections! : Uint8Array;
    floorRotations! : Uint8Array;
    /** Each wall corner (see ChunkFloor.isCorner), as world x, y pairs. */
    corners! : Float32Array;
    /** The middle of each floor tile with floor all round it, as world x, y pairs. */
    openFloor! : Float32Array;
}

/**
 * Lays chunk (cx, cy)'s tiles down from its floor: a door wherever one hangs, floor, wall wherever
 * rock touches floor (facing it), and rock everywhere else.
 */
export function rasteriseChunk(cx : number, cy : number, floor : ChunkFloor) : RasterisedChunk {
    const tiles = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    const wallDirections = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    const floorRotations = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
    const corners : number[] = [];
    const openFloor : number[] = [];
    const originX = cx * CHUNK_TILES;
    const originY = cy * CHUNK_TILES;
    const tileCentre = (tile : number) : number => (tile + 0.5) * TILE_SIZE;

    for (let y = 0; y <= LAST_TILE; y++) {
        for (let x = 0; x <= LAST_TILE; x++) {
            const index = tileIndex(x, y);
            if (floor.isDoorTile(x, y)) {
                tiles[index] = TileType.DOOR;
            } else if (floor.isFloor(x, y)) {
                tiles[index] = TileType.FLOOR;
                floorRotations[index] = u32(floor.floorRotation(x, y));
                if (isSurroundedByFloor(floor, x, y)) {
                    openFloor.push(tileCentre(originX + x));
                    openFloor.push(tileCentre(originY + y));
                }
            } else if (isNextToFloor(floor, x, y)) {
                tiles[index] = TileType.WALL;
                wallDirections[index] = wallDirection(floor, x, y);
            } else {
                tiles[index] = TileType.ROCK;
            }
            if (floor.isCorner(x, y)) {
                corners.push((originX + x) * TILE_SIZE);
                corners.push((originY + y) * TILE_SIZE);
            }
        }
    }
    return { tiles, wallDirections, floorRotations, corners: float32s(corners), openFloor: float32s(openFloor) };
}

/** The numbers as a Float32Array, each rounded as storing it does. */
function float32s(numbers : number[]) : Float32Array {
    const out = new Float32Array(numbers.length);
    for (let i = 0; i < numbers.length; i++) out[i] = numbers[i] as f32;
    return out;
}
