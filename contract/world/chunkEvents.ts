/** What happened to a chunk of the world. */
export enum ChunkEvent {
    LOADED,
    UNLOADED,
    /** It looks different now (a secret room in it opened): its picture wants painting afresh. */
    CHANGED,
}

/** How many numbers each event takes in a ChunkEventLog: the ChunkEvent, then the chunk's cx and cy. */
export const CHUNK_EVENT_STRIDE : number = 3;

/**
 * What happened to the chunks, in order, since whoever paints them last read it: written by the simulation's
 * chunks as they load, unload and change, and read (then cleared) by the client after each step, to paint
 * and let go of the chunks' pictures (`client/render/ChunkBitmaps.ts`).
 */
export class ChunkEventLog {
    /** Each event as CHUNK_EVENT_STRIDE numbers: the ChunkEvent, then the chunk's cx and cy. */
    readonly entries : number[] = [];

    record(event : ChunkEvent, cx : number, cy : number) : void {
        this.entries.push(event);
        this.entries.push(cx);
        this.entries.push(cy);
    }

    clear() : void {
        this.entries.length = 0;
    }
}
