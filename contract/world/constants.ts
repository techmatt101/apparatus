export const TILE_SIZE : i32 = 42;
export const CHUNK_SHIFT : i32 = 4;
export const CHUNK_TILES : i32 = 1 << CHUNK_SHIFT;
export const CHUNK_SIZE : i32 = TILE_SIZE * CHUNK_TILES;
export const LAST_TILE : i32 = CHUNK_TILES - 1;

/** A chunk's key as text: its coordinates are whole, and printed as whole numbers (an f64 would print `3.0` under asc). */
export function chunkKey(cx : number, cy : number) : string {
    return `${i32(cx)},${i32(cy)}`;
}

export function tileIndex(x : number, y : number) : i32 {
    return i32(x + y * CHUNK_TILES);
}
