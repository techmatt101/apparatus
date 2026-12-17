import { ChunkData } from '../../../contract/world/chunk';
import { StaticChunkSource } from '../../../sim/world/StaticChunkSource';

/** How many pixels of a mask have been marked at all. */
export function seenPixels(mask : Uint8Array) : number {
    let seen = 0;
    for (let i = 0; i < mask.length; i++) {
        if (mask[i] > 0) seen++;
    }
    return seen;
}

/** Every chunk from (-radius, -radius) to (radius, radius) loaded, row by row, with nothing in them. */
export function chunksAround(radius : number) : StaticChunkSource<ChunkData> {
    const source = new StaticChunkSource<ChunkData>();
    for (let cy = -radius; cy <= radius; cy++) {
        for (let cx = -radius; cx <= radius; cx++) {
            const chunk = new ChunkData();
            chunk.cx = cx;
            chunk.cy = cy;
            source.load(chunk);
        }
    }
    return source;
}

/** A polygon's points as a typed array, as they are kept: x then y for each. */
export function pointsOf(values : number[]) : Float32Array {
    return Float32Array.from(values);
}
