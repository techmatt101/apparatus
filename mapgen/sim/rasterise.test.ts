import { describe, expect, it } from 'vitest';
import { CHUNK_TILES, TILE_SIZE, tileIndex } from '../../contract/world/constants';
import { Direction } from '../../contract/world/Direction';
import { TileType } from '../../contract/world/TileType';
import { rasteriseChunk, type ChunkFloor } from './rasterise';

/** A chunk with one room of floor from (2, 2) to (5, 4), a door at (3, 5) below it, and every tile corner where the floor turns. */
function oneRoom(rotations : Array<[number, number]>) : ChunkFloor {
    const isRoom = (x : number, y : number) => x >= 2 && x <= 5 && y >= 2 && y <= 4;
    const isDoorTile = (x : number, y : number) => x === 3 && y === 5;
    return {
        isFloor: (x, y) => isRoom(x, y) || isDoorTile(x, y),
        isDoorTile,
        isCorner: (x, y) => (x === 2 || x === 6) && (y === 2 || y === 5),
        floorRotation: (x, y) => {
            rotations.push([x, y]);
            return (x + y) % 4;
        },
    };
}

describe('rasteriseChunk', () => {
    it('lays down doors, floor, walls facing the floor, and rock everywhere else', () => {
        const chunk = rasteriseChunk(0, 0, oneRoom([]));
        expect(chunk.tiles[tileIndex(3, 5)]).toBe(TileType.DOOR);
        expect(chunk.tiles[tileIndex(2, 2)]).toBe(TileType.FLOOR);
        expect(chunk.tiles[tileIndex(3, 1)]).toBe(TileType.WALL);
        expect(chunk.wallDirections[tileIndex(3, 1)]).toBe(Direction.NORTH);
        expect(chunk.tiles[tileIndex(6, 3)]).toBe(TileType.WALL);
        expect(chunk.wallDirections[tileIndex(6, 3)]).toBe(Direction.EAST);
        expect(chunk.tiles[tileIndex(9, 9)]).toBe(TileType.ROCK);
    });

    it('asks how each floor tile but a door is turned, row by row, and turns it so', () => {
        const asked : Array<[number, number]> = [];
        const chunk = rasteriseChunk(0, 0, oneRoom(asked));
        const rows = [2, 3, 4].flatMap((y) => [2, 3, 4, 5].map((x) : [number, number] => [x, y]));
        expect(asked).toEqual(rows);
        expect(chunk.floorRotations[tileIndex(5, 4)]).toBe(1);
        expect(chunk.floorRotations[tileIndex(3, 5)]).toBe(0);
    });

    it('lists open floor and wall corners as world points', () => {
        const chunk = rasteriseChunk(1, 2, oneRoom([]));
        const originX = CHUNK_TILES * TILE_SIZE, originY = 2 * CHUNK_TILES * TILE_SIZE;
        // Only (3, 3) and (4, 3) have floor all round them.
        expect([...chunk.openFloor]).toEqual([originX + 3.5 * TILE_SIZE, originY + 3.5 * TILE_SIZE, originX + 4.5 * TILE_SIZE, originY + 3.5 * TILE_SIZE]);
        expect(chunk.corners.length).toBe(8);
        expect([chunk.corners[0], chunk.corners[1]]).toEqual([originX + 2 * TILE_SIZE, originY + 2 * TILE_SIZE]);
    });
});
