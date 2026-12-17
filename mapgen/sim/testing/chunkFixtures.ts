import { asciiChunks } from '../asciiChunks';
import type { ChunkData } from '../../../contract/world/chunk';
import { StaticChunkSource } from '../../../sim/world/StaticChunkSource';

export { StaticChunkSource as FakeChunkSource };

/** A chunk built from rows, with no room spots, for anything that picks from them (see ReachableSpotFinder). */
export type RowsChunk = ChunkData & { roomSpots : Float32Array };

/** A world from rows of tiles ('#' wall, '.' floor, 'D' door, ' ' rock), with no pictures. */
export function chunksFromRows(rows : string[]) : StaticChunkSource<RowsChunk> {
    const source = new StaticChunkSource<RowsChunk>();
    for (const chunk of asciiChunks(rows)) source.load({ ...chunk, roomSpots: new Float32Array() });
    return source;
}
