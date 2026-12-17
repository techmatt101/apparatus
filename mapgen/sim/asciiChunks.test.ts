import { NO_GATE, NO_SECRET_ROOM } from '../../contract/world/chunk';
import { describe, expect, it } from 'vitest';
import { asciiChunks } from './asciiChunks';
import { CHUNK_TILES, TILE_SIZE, tileIndex } from '../../contract/world/constants';
import { ROOM_STRIDE } from '../../contract/world/rooms';
import { StaticChunkSource } from '../../sim/world/StaticChunkSource';
import { TileType } from '../../contract/world/TileType';

describe('asciiChunks', () => {
    const rows = [
        '#####',
        '#...#',
        '#...D',
        '#...#',
        '##DD#',
    ];

    it('reads walls, floor, doors and rock, with runs of doors hung across or down', () => {
        const [chunk] = asciiChunks(rows);
        expect(chunk.tiles[tileIndex(0, 0)]).toBe(TileType.WALL);
        expect(chunk.tiles[tileIndex(1, 1)]).toBe(TileType.FLOOR);
        expect(chunk.tiles[tileIndex(9, 9)]).toBe(TileType.ROCK);
        expect(chunk.doors).toEqual([
            { x: 4, y: 2, width: 1, isHorizontal: false, gate: NO_GATE, secretRoom: NO_SECRET_ROOM, switchAt: null },
            { x: 2, y: 4, width: 2, isHorizontal: true, gate: NO_GATE, secretRoom: NO_SECRET_ROOM, switchAt: null },
        ]);
    });

    it('lists open floor and wall corners as world points, leaving doors out of the light', () => {
        const [chunk] = asciiChunks(rows);
        // Only the middle of the 3x3 floor has floor all round it.
        expect([...chunk.openFloor]).toEqual([2.5 * TILE_SIZE, 2.5 * TILE_SIZE]);
        expect([...chunk.corners]).toEqual([TILE_SIZE, TILE_SIZE, 4 * TILE_SIZE, TILE_SIZE, TILE_SIZE, 4 * TILE_SIZE, 4 * TILE_SIZE, 4 * TILE_SIZE]);
    });

    it('splits a room across the chunks it spans, and gives each chunk its zone', () => {
        const wide = ['.'.repeat(CHUNK_TILES + 4)];
        const chunks = asciiChunks(wide, { rooms: [{ x: CHUNK_TILES - 2, y: 0, width: 4, height: 1, type: 7, zone: 3 }], zone: 0, chunkZone: (cx : number) => cx + 1 });
        expect(chunks.map((chunk) => [chunk.cx, chunk.zone])).toEqual([[0, 1], [1, 2]]);
        expect([...chunks[0].rooms]).toEqual([CHUNK_TILES - 2, 0, 2, 1, 7, 3]);
        expect([...chunks[1].rooms]).toEqual([0, 0, 2, 1, 7, 3]);
        expect(chunks[1].rooms.length).toBe(ROOM_STRIDE);
    });

    it('loads into a static chunk source, numbered in the order they came', () => {
        const source = new StaticChunkSource();
        for (const chunk of asciiChunks(['.'.repeat(CHUNK_TILES + 1)])) source.load(chunk);
        expect(source.chunks().map((chunk) => [chunk.key, chunk.listIndex])).toEqual([['0,0', 0], ['1,0', 1]]);
        source.unload(0, 0);
        expect(source.chunkAt(0, 0)).toBeNull();
    });
});
