export const TILE_SIZE : i32 = 42;
export const CHUNK_SHIFT : i32 = 4;
export const CHUNK_TILES : i32 = 1 << CHUNK_SHIFT;
export const CHUNK_SIZE : i32 = TILE_SIZE * CHUNK_TILES;
export const LAST_TILE : i32 = CHUNK_TILES - 1;

/** A chunk's key as text: its coordinates are whole, and printed as whole numbers (an f64 would print `3.0` under asc). */
export function chunkKey(cx : number, cy : number) : string {
    return `${i32(cx)},${i32(cy)}`;
}

/**
 * A chunk's key as a number, for the engine's own lookups (no text made): cx in the high 16 bits, cy in the low,
 * exact in both builds for chunks within 32767 of the origin each way. What a save or a hash keeps is `chunkKey`'s text.
 */
export function chunkId(cx : number, cy : number) : i32 {
    return (i32(cx) << 16) | (i32(cy) & 0xffff);
}

export function tileIndex(x : number, y : number) : i32 {
    return i32(x + y * CHUNK_TILES);
}
